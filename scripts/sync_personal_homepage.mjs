#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { videoCreditTitle } from '../site/src/utils/video-credit-title.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const source = join(repo, 'site');
const siteUrl = 'https://shanweiqiao.github.io/';
const homepageRepo = 'shanweiqiao/shanweiqiao.github.io';
const homepageRemote = `https://github.com/${homepageRepo}.git`;
const configPath = 'src/config/site.toml';
const groups = ['home', 'projects', 'interests'];
const navigation = ['/', '/projects', '/bookshelf'];

const usage = `Usage: node scripts/sync_personal_homepage.mjs [options]

  --homepage <dir>  Checkout of the homepage-source branch
  --sections <list> Comma-separated sections (default: ${groups.join(',')})
  --apply           Write the planned changes to that checkout
  --publish         Sync, build, verify, and publish the personal homepage
  --verify <dist>   Check the generated homepage before publishing
  --help            Show this message

By default the command previews changes. It does not commit or deploy.`;

function git(directory, ...args) {
  return execFileSync('git', ['-C', directory, ...args], { encoding: 'utf8' }).trim();
}

function regularFile(path) {
  const file = lstatSync(path, { throwIfNoEntry: false });
  if (file && !file.isFile()) throw new Error(`Expected a regular file at ${path}`);
  return file ? readFileSync(path) : undefined;
}

// Refuse paths that traverse a symlink in the destination checkout.
function destination(root, name) {
  let folder = root;
  const path = join(root, name);
  for (const part of relative(root, dirname(path)).split('/').filter(Boolean)) {
    folder = join(folder, part);
    const entry = lstatSync(folder, { throwIfNoEntry: false });
    if (entry && !entry.isDirectory()) throw new Error(`Expected a directory at ${folder}`);
  }
  return path;
}

function filesIn(folder, accept) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return filesIn(path, accept);
    return entry.isFile() && accept(entry.name) ? [path] : [];
  }).sort();
}

function jsonAt(root, name) {
  return JSON.parse(readFileSync(join(root, name), 'utf8'));
}

function verifyBuild(dist) {
  const pages = filesIn(dist, (name) => name.endsWith('.html'));
  const routes = pages.map((file) => relative(dist, file));
  const unsupported = routes.filter((path) => !/^(?:404\.html|(?:en\/)?(?:(?:projects(?:\/[^/]+)?|bookshelf)\/)?index\.html)$/.test(path));
  if (unsupported.length) throw new Error(`Unexpected homepage routes: ${unsupported.join(', ')}`);
  for (const prefix of ['', 'en/']) {
    for (const route of ['', 'projects/', 'bookshelf/']) {
      if (!routes.includes(`${prefix}${route}index.html`)) throw new Error(`Missing homepage route: /${prefix}${route}`);
    }
  }
  if (!regularFile(join(dist, '.nojekyll'))) throw new Error('The build must contain .nojekyll');
  if (jsonAt(dist, 'manifest.json').scope !== './') throw new Error('The homepage manifest must use a relative scope');

  for (const file of pages) {
    const html = readFileSync(file, 'utf8');
    const route = relative(dist, file);
    const prefix = route.startsWith('en/') ? '/en' : '';
    for (const name of ['nav-links', 'mobile-menu-panel']) {
      const nav = html.match(new RegExp(`<nav[^>]*class="${name}"[^>]*>([\\s\\S]*?)</nav>`))?.[1] ?? '';
      const links = [...nav.matchAll(/href="([^"]+)"/g)].map(([, href]) => href.replace(/\/$/, '') || '/');
      const expected = navigation.map((path) => (`${prefix}${path}`).replace(/\/$/, '') || '/');
      if (!isDeepStrictEqual(links, expected)) throw new Error(`Unexpected ${name} on ${route}`);
    }
    const weather = html.match(/<aside[^>]*class="weather-rail"[^>]*>([\s\S]*?)<\/aside>/)?.[1] ?? '';
    const cities = prefix ? ['Shenyang', 'Hangzhou'] : ['沈阳', '杭州'];
    if (!weather.includes('data-fixed-weather') || /<(?:form|input|select|button)\b/.test(weather)
        || [...weather.matchAll(/data-weather-city=/g)].length !== cities.length
        || !cities.every((city) => weather.includes(city))) {
      throw new Error(`Expected the fixed Shenyang and Hangzhou weather sidebar on ${route}`);
    }
    if (/data-(?:memo-panel|favorite-button|favorite-dialog|share-weather-places|weather-import|add-place)\b/.test(html)) {
      throw new Error(`An excluded feature was found on ${route}`);
    }
  }
  console.log(`Verified ${routes.length} pages with the homepage navigation and fixed weather sidebar.`);
}

function sync(homepage, sections, apply, dependencyRoot = source) {
  const remote = git(homepage, 'config', '--get', 'remote.origin.url');
  const expectedRemotes = [
    `https://github.com/${homepageRepo}`, `git@github.com:${homepageRepo}`,
    `ssh://git@github.com/${homepageRepo}`,
  ];
  if (!expectedRemotes.includes(remote.replace(/\.git\/?$/, '').replace(/\/$/, ''))
      || git(homepage, 'rev-parse', '--abbrev-ref', 'HEAD') !== 'homepage-source'
      || realpathSync(git(homepage, 'rev-parse', '--show-toplevel')) !== homepage) {
    throw new Error('Choose the root of the homepage-source checkout of shanweiqiao.github.io.');
  }

  const plan = new Map();
  const put = (path, data) => plan.set(path, Buffer.isBuffer(data) ? data : Buffer.from(data));
  const copy = (path) => put(path, readFileSync(join(source, path)));
  const writeJson = (path, data) => put(path, `${JSON.stringify(data, null, 2)}\n`);
  const { parse, stringify } = createRequire(join(dependencyRoot, 'package.json'))('smol-toml');
  const originalConfig = readFileSync(destination(homepage, configPath), 'utf8');
  const config = parse(originalConfig);
  const upstream = parse(readFileSync(join(source, configPath), 'utf8')).config;
  const target = config.config;
  const targetNav = target.topNav.links.map(({ href, module }) => module === 'projects' ? '/projects' : href.replace(/\/$/, '') || '/');
  if (target.site.url !== siteUrl || target.profile.website !== siteUrl || !isDeepStrictEqual(targetNav, navigation)) {
    throw new Error('The destination must have its own URL and the Home, Projects, and Interests navigation.');
  }

  if (sections.includes('home')) {
    copy('src/pages/index.astro');
    for (const name of ['about.md', 'about.en.md']) {
      const path = `src/content/${name}`;
      const text = readFileSync(join(source, path), 'utf8');
      put(path, text.replace(/^- \[[^\]]+\]\(https:\/\/shanweiqiao\.github\.io\/?\)[ \t]*\r?\n/gm, ''));
    }
    // Sync the bilingual profile copy while keeping the homepage's navigation helpers.
    const sitePath = 'src/data/site.ts';
    const upstreamSite = readFileSync(join(source, sitePath), 'utf8');
    const localSite = readFileSync(destination(homepage, sitePath), 'utf8');
    const profileCopy = /export async function getSiteConfig\([\s\S]+?(?=export async function getThemePalette\()/;
    const block = upstreamSite.match(profileCopy)?.[0];
    if (!block || !profileCopy.test(localSite)) throw new Error('Review the changed profile layout in src/data/site.ts.');
    put(sitePath, localSite.replace(profileCopy, () => block));
    const { title, description, pageTitle, pageDescription } = upstream.site;
    Object.assign(target.site, { title, description, pageTitle, pageDescription });
    target.profile = { ...upstream.profile, website: siteUrl };
    Object.assign(target.home, { intro: upstream.home.intro, quote: upstream.home.quote });
    const avatar = upstream.profile.avatar;
    if (typeof avatar === 'string' && /^\/images\/[a-z0-9_-]+\.(?:webp|png|jpe?g|svg)$/i.test(avatar)) copy(`public${avatar}`);
  }

  if (sections.includes('projects')) {
    target.pages.projects = upstream.pages.projects;
    for (const path of [
      'src/data/project-dossiers.ts',
      'src/data/project-text.ts',
      'src/components/ProjectDossier.astro',
      'src/modules/routes/projects-index.astro',
      'src/modules/routes/project-detail.astro',
    ]) copy(path);
    for (const folder of ['src/content/projects', 'src/content/projects-en', 'public/images/projects']) {
      const accept = folder.startsWith('public/') ? /\.(?:webp|png|jpe?g|svg|gif|avif)$/i : /\.mdx?$/i;
      for (const file of filesIn(join(source, folder), (name) => accept.test(name) && !/^information-board\.mdx?$/i.test(name))) {
        copy(relative(source, file));
      }
    }
  }

  if (sections.includes('interests')) {
    const { library } = jsonAt(repo, 'data/reader-sources.json');
    const { catalog } = jsonAt(repo, 'data/reader.json');
    const sources = library.map(({ id, name, url, category, description, links }) => ({ id, name, url, category, description, links }));
    writeJson('src/data/interests.json', {
      sources,
      catalog: Object.fromEntries(sources.filter(({ id }) => Object.hasOwn(catalog, id)).map(({ id }) => [id, catalog[id]])),
    });
    writeJson('src/data/library-english.json', jsonAt(repo, 'data/library-english.json'));
    const social = jsonAt(repo, 'data/hobby-social.json');
    const videoCredits = jsonAt(source, 'src/data/hobby-video-credits.json');
    social.videos = social.videos.map((video) => {
      const credited = { ...video, ...videoCredits[video.id] };
      const { description } = credited;
      return {
        ...credited,
        title: videoCreditTitle(credited, false) || video.title,
        description: description ? { ...description, en: description.en || description.zh } : undefined,
      };
    });
    writeJson('src/data/hobby-social.json', social);
    for (const { cover } of social.videos) {
      if (!cover) continue;
      if (!/^[a-z0-9_-]+\.(?:webp|png|jpe?g|avif)$/i.test(cover)) {
        throw new Error(`Invalid video cover filename: ${cover}`);
      }
      copy(`public/images/douyin-covers/${cover}`);
    }
  }

  if (!isDeepStrictEqual(parse(originalConfig), config)) put(configPath, stringify(config));
  const changes = [...plan].flatMap(([name, data]) => {
    const path = destination(homepage, name);
    const before = regularFile(path);
    return before?.equals(data) ? [] : [{ path, name, data, before }];
  });
  if (!changes.length) {
    console.log('The selected sections already match.');
    return false;
  }
  for (const { name, before } of changes) console.log(`${before ? 'update' : 'add   '} ${name}`);
  if (!apply) {
    console.log('Preview only. Use --apply to write the changes.');
    return false;
  }
  if (git(homepage, 'status', '--porcelain')) throw new Error('Review or commit existing homepage edits before applying the sync.');
  const written = [];
  try {
    for (const change of changes) {
      mkdirSync(dirname(change.path), { recursive: true });
      written.push(change);
      writeFileSync(change.path, change.data);
    }
  } catch (error) {
    for (const { path, before } of written.reverse()) {
      if (before) writeFileSync(path, before);
      else rmSync(path, { force: true });
    }
    throw error;
  }
  console.log(`Updated ${changes.length} homepage source files.`);
  return true;
}

function publish(sections) {
  const temporary = realpathSync(mkdtempSync(join(tmpdir(), 'personal-homepage-publish-')));
  const homepage = join(temporary, 'source');
  const release = join(temporary, 'release');
  const run = (cwd, command, args, env = process.env) =>
    execFileSync(command, args, { cwd, env, stdio: 'inherit' });

  try {
    run(temporary, 'git', [
      'clone', '--quiet', '--no-tags', '--depth=1', '--no-single-branch',
      '--branch', 'homepage-source', homepageRemote, homepage,
    ]);
    run(homepage, 'bun', ['install', '--frozen-lockfile', '--ignore-scripts']);
    const sourceChanged = sync(homepage, sections, true, homepage);
    if (sourceChanged) {
      git(homepage, 'add', '--all');
      git(homepage, 'commit', '--quiet', '-m', `Sync personal homepage: ${sections.join(', ')}`);
    }
    const revision = git(homepage, 'rev-parse', 'HEAD');
    const provenance = `Built from homepage-source at ${revision}.`;
    const releaseMessage = git(homepage, 'log', '-1', '--format=%B', 'origin/master');
    if (!sourceChanged && releaseMessage.split('\n').includes(provenance)) {
      console.log('The selected changes are already published.');
      return;
    }

    run(homepage, process.execPath, ['node_modules/.bin/astro', 'build'], {
      ...process.env, SITE_URL: siteUrl, SITE_BASE: '/', ASTRO_TELEMETRY_DISABLED: '1',
    });
    const dist = join(homepage, 'dist');
    verifyBuild(dist);

    git(homepage, 'worktree', 'add', '--quiet', '--detach', release, 'origin/master');
    if (!regularFile(join(release, '.nojekyll')) || !regularFile(join(release, 'index.html'))) {
      throw new Error('Expected an existing static Pages deployment on master.');
    }
    git(release, 'rm', '-qr', '--', '.');
    for (const name of readdirSync(dist)) {
      if (name === '.git') throw new Error('The build must not contain .git.');
      cpSync(join(dist, name), join(release, name), { recursive: true });
    }
    git(release, 'add', '--all');
    const releaseChanged = Boolean(git(release, 'status', '--porcelain'));
    if (releaseChanged) {
      git(release, 'commit', '--quiet', '-m', 'Publish the synced personal homepage', '-m', provenance);
    }
    if (sourceChanged || releaseChanged) {
      const releaseRevision = git(release, 'rev-parse', 'HEAD');
      run(homepage, 'git', ['push', '--atomic', 'origin', 'HEAD:refs/heads/homepage-source', `${releaseRevision}:refs/heads/master`]);
      console.log(`Pushed the homepage update. GitHub Pages will deploy it to ${siteUrl}`);
    } else {
      console.log('The personal homepage already matches this build.');
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

try {
  const { values } = parseArgs({
    options: {
      homepage: { type: 'string' },
      sections: { type: 'string' },
      apply: { type: 'boolean' },
      publish: { type: 'boolean' },
      verify: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) console.log(usage);
  else if (values.verify) {
    if (values.homepage || values.sections || values.apply || values.publish) throw new Error('--verify takes only the build directory.');
    verifyBuild(resolve(values.verify));
  } else {
    const sections = values.sections?.split(',').map((item) => item.trim()) ?? groups;
    if (sections.some((item) => !groups.includes(item))) throw new Error(`Choose sections from ${groups.join(', ')}.`);
    if (values.publish) {
      if (values.homepage || values.apply) throw new Error('--publish uses its own temporary checkout.');
      publish(sections);
    } else {
      if (!values.homepage) throw new Error('Supply --homepage <dir>, --publish, or --verify <dist>. Run --help for usage.');
      sync(realpathSync(values.homepage), sections, values.apply);
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
