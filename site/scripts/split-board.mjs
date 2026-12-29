import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'parse5';

const attr = (node, name) => node.attrs?.find(a => a.name === name)?.value;

async function splitPage(dir, page, base) {
  const file = join(dir, page, 'index.html');
  const source = await readFile(file, 'utf8');
  const doc = parse(source, { sourceCodeLocationInfo: true });
  const assets = [];
  const patches = [];

  function save(name, html) {
    const data = JSON.stringify({ html });
    const hash = createHash('sha256').update(data).digest('hex').slice(0, 16);
    const path = 'data/parts/' + name + '-' + hash + '.json';
    assets.push(writeFile(join(dir, path), data));
    return base + path;
  }

  // Use source offsets so Astro scopes, templates, inline scripts and existing
  // element IDs survive the split without serializing the rest of the page.
  function visit(node) {
    const pos = node.sourceCodeLocation;
    const mode = attr(node, 'data-defer');
    if (mode) {
      const children = node.childNodes.filter(child => child.tagName);
      const first = mode === 'brief' ? children.find(child => child.tagName === 'dl')
        : ['past', 'awards'].includes(mode) ? children[0]
        : children.find(child => attr(child, 'hidden') !== undefined);
      if (first) {
        const start = first.sourceCodeLocation.startOffset;
        const end = pos.endTag.startOffset;
        // Classic summaries inside deferred rows are independently loadable.
        const inner = [];
        for (const child of children) {
          const offset = patches.length;
          visit(child);
          if (child.sourceCodeLocation.startOffset >= start) inner.push(...patches.splice(offset));
        }
        const url = save(mode, patch(start, end, inner));
        patches.push([start, end, ''], [pos.startTag.endOffset - 1, pos.startTag.endOffset - 1, ' data-part="' + url + '"']);
        return;
      }
    }
    const href = attr(node, 'href');
    if (node.tagName === 'link' && attr(node, 'rel') === 'stylesheet'
        && /\/_astro\/(reading|conference-deadlines)\.[\w-]+\.css$/.test(href)) {
      assets.push(readFile(join(dir, '_astro', href.split('/').pop()), 'utf8').then(css => {
        patches.push([pos.startOffset, pos.endOffset, '<style>' + css + '</style>']);
      }));
    }
    for (const child of node.childNodes ?? []) visit(child);
  }

  function patch(start, end, replacements) {
    let html = '';
    for (const [from, to, value] of replacements.sort(([a], [b]) => a - b)) {
      html += source.slice(start, from) + value;
      start = to;
    }
    return html + source.slice(start, end);
  }
  visit(doc);
  await Promise.all(assets);
  await writeFile(file, patch(0, source.length, patches));
}

export function splitBoard(base) {
  return {
    name: 'split-board-lists',
    hooks: {
      async 'astro:build:done'({ dir }) {
        const root = fileURLToPath(dir);
        await mkdir(join(root, 'data/parts'), { recursive: true });
        for (const lang of ['', 'en/']) {
          for (const page of ['reading', 'conference-deadlines']) {
            await splitPage(root, lang + page, base.replace(/\/$/, '') + '/');
          }
        }
      },
    },
  };
}
