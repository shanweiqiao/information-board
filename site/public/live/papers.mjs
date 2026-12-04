import { setReadingPoints } from './article-details.mjs?v=8';
import { favoriteButton } from './favorites.mjs?v=1';
import { articleChatButton } from './article-chat.mjs';
import { t } from './language.mjs';
import { fold, initPaperTopics } from './paper-topic-settings.mjs';
import { initPaperImpact } from './paper-impact.mjs?v=2';

const WEEK = 7 * 24 * 60 * 60 * 1000;
const PAGE_SIZE = 20;
const LOOKUP_LIMIT = 100;
const textOnly = (text = '') => text.replace(/<[^>]+>/g, ' ');
const isoDate = (date) => new Date(date).toISOString().slice(0, 10);
const recordTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'shortOffset',
});

function formatPaperDate(paper) {
  const locale = t('zh-CN', 'en');
  const date = new Intl.DateTimeFormat(locale, {
    timeZone: paper.publicDay ? 'UTC' : 'Asia/Shanghai', dateStyle: 'long',
  }).format(paper.publicDay ? new Date(paper.publicDay) : paper.date);
  return paper.publicDay ? date : `${date} ${recordTimeFormatter.format(paper.date)}`;
}

function paperTopics(title, abstract, patterns) {
  const matches = (text) => Object.keys(patterns).filter((key) => patterns[key].test(text));
  const titleTags = matches(title);
  const abstractTags = matches(abstract);
  const tags = new Set([...titleTags, ...abstractTags.filter((tag) => !['llm', 'learning'].includes(tag))]);
  if (tags.has('audio') && !titleTags.includes('llm') && !abstractTags.includes('llm')
    && !tags.has('voice-agent') && !/large[-\s](?:scale )?(?:speech|audio)|audio[\s-]language|spoken[\s-]language model/i.test(title)) {
    tags.delete('audio');
  }
  if (tags.has('early-exit')) tags.add('conditional');
  return tags;
}

async function findPapers(terms, patterns, signal) {
  const now = Date.now();
  const earliest = isoDate(now - WEEK);
  const quote = (value) => `"${value.replace(/[\\"]/g, '\\$&')}"`;
  const clauses = terms.map((term) => {
    const phrase = quote(term);
    return `(titles.title:${phrase} OR descriptions.description:${phrase})`;
  });
  const url = new URL('https://api.datacite.org/dois');
  url.search = new URLSearchParams({
    query: ['prefix:10.48550', `created:[${earliest} TO ${isoDate(now)}]`, ...clauses].join(' AND '),
    sort: '-created',
    'page[size]': LOOKUP_LIMIT,
    'fields[dois]': 'doi,titles,descriptions,created,published,dates,creators,subjects',
  });
  const response = await fetch(url, {
    cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  });
  if (!response.ok) throw new Error(`DOI lookup failed: ${response.status}`);
  const result = await response.json();
  const papers = [];
  for (const entry of result.data) {
    const attributes = entry.attributes;
    const id = /^10\.48550\/arxiv\.(\d{4}\.\d{4,5})$/i.exec(entry.id)?.[1];
    const title = attributes.titles?.[0]?.title;
    const date = Date.parse(attributes.created);
    if (!id || !title || !(date > now - WEEK && date <= now)) continue;
    const abstract = (attributes.descriptions ?? []).filter((d) => d.descriptionType === 'Abstract')
      .map((d) => textOnly(d.description)).join(' ');
    const publicDay = [attributes.published, ...(attributes.dates ?? [])
      .filter(({ dateType }) => dateType === 'Issued' || dateType === 'Available')
      .map(({ date }) => date)]
      .find((value) => /^\d{4}-\d{2}-\d{2}(?:$|T)/.test(value) && Number.isFinite(Date.parse(value)))
      ?.slice(0, 10);
    papers.push({
      id, url: `https://arxiv.org/abs/${id}`, title, abstract, date, publicDay, expires: date + WEEK,
      text: fold(`${title} ${abstract}`), topics: paperTopics(title, abstract, patterns),
      subject: (attributes.subjects ?? []).find(({ subjectScheme }) => subjectScheme === 'arXiv')
        ?.subject?.match(/\(([\w.-]+)\)$/)?.[1],
      authors: (attributes.creators ?? []).map((person) => ({
        name: [person.givenName, person.familyName].filter(Boolean).join(' ') || person.name,
        institutions: affiliations(person.affiliation ?? []),
      })).filter(({ name }) => name),
    });
  }
  return { papers, limited: result.meta?.total > LOOKUP_LIMIT };
}

function applyAbstract(details, abstract) {
  if (!abstract || !details.querySelector('[data-reading-points]').hidden) return;
  const paragraph = abstract.trim().replace(/\s+/g, ' ');
  setReadingPoints(details, [paragraph], t('论文摘要 · 英文原文', 'Abstract · arXiv DOI'));
}

const nameKey = (name) => name.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');

function affiliations(values) {
  return [...new Set(values.map((value) => (typeof value === 'string' ? value : value?.name)
    ?.trim().replace(/[,;]+$/, '')).filter((value) => value && !value.includes('@') && /\p{L}/u.test(value)))];
}

function showAuthorship(list, authors) {
  const named = (author) => author ? [author] : [];
  const rows = [
    [t('第一作者', 'First author'), named(authors[0])],
    [t('通讯作者', 'Corresponding author'), authors.filter((author) => author.corresponding)],
    [t('末位作者', 'Last-listed author'), named(authors.at(-1))],
  ];
  list.replaceChildren(...rows.map(([role, credits]) => {
    const row = document.createElement('div');
    const label = document.createElement('dt');
    label.textContent = role;
    const value = document.createElement('dd');
    if (!credits.length) value.textContent = t('未核实', 'Unverified');
    for (const { name, institutions } of credits) {
      const author = document.createElement('span');
      const affiliation = document.createElement('small');
      author.textContent = name;
      affiliation.textContent = institutions.length ? institutions.join(t('；', '; '))
        : t('机构未核实', 'Affiliation unverified');
      author.append(affiliation);
      value.append(author);
    }
    row.append(label, value);
    return row;
  }));
}

async function arxivAuthorship(paper) {
  const url = `https://arxiv.org/html/${paper.id}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok || !response.url.startsWith(url)) return [];
  const template = document.createElement('template');
  template.innerHTML = await response.text();
  const authors = [...template.content.querySelectorAll('.ltx_authors .ltx_creator.ltx_role_author')].map((node) => {
    const person = node.querySelector('.ltx_personname')?.cloneNode(true);
    person?.querySelectorAll('sup, .ltx_note, .ltx_tag').forEach((marker) => marker.remove());
    const name = person?.textContent.replace(/\s+/g, ' ').trim();
    const institutions = [];
    let corresponding = false;
    for (const note of node.querySelectorAll('.ltx_contact.ltx_role_affiliation, .ltx_contact.ltx_role_note, .ltx_note_content')) {
      note.querySelectorAll('.ltx_contact_name, .ltx_tag').forEach((label) => label.remove());
      const value = note.textContent.trim().replace(/\s+/g, ' ').replace(/^[\s*†‡]*(?:thanks\s*:\s*)?/i, '');
      const match = /^(?:corresponding authors?\b|correspondence(?:\s+to\b|\s*:))/i.exec(value);
      if (match) {
        const remainder = value.slice(match[0].length).replace(/^[ :.*†‡]+|[ :.*†‡]+$/g, '');
        corresponding ||= !remainder || !!name && nameKey(remainder).includes(nameKey(name))
          || /^[^\s@]+@[^\s@]+$/.test(remainder);
      } else if (note.classList.contains('ltx_role_affiliation')) institutions.push(value);
    }
    return { name, institutions: affiliations(institutions), corresponding };
  }).filter(({ name }) => name);
  if (paper.authors.length && (authors.length !== paper.authors.length
    || authors.some(({ name }, index) => nameKey(name) !== nameKey(paper.authors[index].name)))) return [];
  return authors.map((author, index) => ({ ...author,
    institutions: author.institutions.length ? author.institutions : paper.authors[index]?.institutions ?? [],
  }));
}

function createPaperElement(paper, labels, template) {
  const row = document.createElement('li');
  row.dataset.update = '';
  row.dataset.topics = [...paper.topics].join(' ');
  const metadata = document.createElement('div');
  metadata.className = 'update-meta';
  const publication = document.createElement('span');
  publication.className = 'publication-time';
  const time = document.createElement('time');
  time.dateTime = paper.publicDay ?? new Date(paper.date).toISOString();
  time.textContent = formatPaperDate(paper);
  publication.append(paper.publicDay ? t('公开日期 ', 'Public date ') : t('DOI 记录创建于 ', 'DOI record created '), time);
  const source = document.createElement('span');
  source.textContent = paper.subject ? `arXiv · ${paper.subject}` : t('arXiv · DOI 检索', 'arXiv · DOI search');
  metadata.append(publication, source);
  const title = document.createElement('a');
  title.className = 'update-title';
  title.href = paper.url;
  title.textContent = paper.title;
  const tags = document.createElement('div');
  tags.className = 'update-tags';
  tags.setAttribute('aria-label', t('主题', 'Topics'));
  for (const key of paper.topics) {
    const label = document.createElement('span');
    label.textContent = labels.get(key);
    tags.append(label);
  }
  const details = template.content.firstElementChild.cloneNode(true);
  details.dataset.articleUrl = paper.url;
  details.dataset.articleTitle = paper.title;
  applyAbstract(details, paper.abstract);
  const authorship = document.createElement('dl');
  authorship.className = 'paper-authorship';
  showAuthorship(authorship, paper.authors);
  function checkAuthors() {
    if (!details.open) return;
    details.removeEventListener('toggle', checkAuthors);
    arxivAuthorship(paper).then((authors) => {
      if (authors.length) showAuthorship(authorship, authors);
    }).catch(() => {});
  }
  details.addEventListener('toggle', checkAuthors);
  row.append(metadata, title, articleChatButton(paper.url, paper.title), favoriteButton({
    url: paper.url, title: paper.title, source: 'arXiv', date: time.dateTime, summary: paper.abstract,
  }), authorship, details, tags);
  return row;
}

export function initPaperSearch(section) {
  const list = section.querySelector('[data-paper-results]');
  const summaryTemplate = section.querySelector('[data-paper-summary-template]');
  const empty = section.querySelector('[data-no-updates]');
  const more = section.querySelector('[data-more]');
  const status = section.querySelector('[data-paper-status]');
  const { labels, terms, selected } = initPaperTopics(section, refresh);
  const impact = initPaperImpact(section, { terms, selected }, refresh);
  const patterns = Object.fromEntries(Object.entries(JSON.parse(section.dataset.topicPatterns))
    .map(([key, pattern]) => [key, new RegExp(pattern, 'iu')]));
  const baseline = new Map([...list.querySelectorAll('[data-update]')].map((row) => {
    const title = row.querySelector('.update-title');
    const date = Date.parse(row.dataset.published);
    return [title.href, {
      url: title.href, date, row,
      expires: Math.min(date, Date.parse(row.dataset.firstSeen)) + WEEK,
      text: fold(title.textContent), topics: new Set(row.dataset.topics.split(' ')),
    }];
  }));
  let limit = PAGE_SIZE;
  let request;
  let query = '';
  let fetching = false;
  let failed = false;
  let limited = false;
  let live = new Map();

  function render() {
    if (impact.isActive()) {
      list.hidden = true;
      empty.hidden = true;
      more.hidden = true;
      status.hidden = true;
      return;
    }
    list.hidden = false;
    const now = Date.now();
    const papers = [...baseline.values(), ...[...live.values()].filter((paper) => !baseline.has(paper.url))];
    const ordered = papers.sort((a, b) => b.date - a.date);
    let matches = 0;
    const rows = [];
    for (const paper of ordered) {
      const lookedUp = live.get(paper.url);
      const includesAll = [...selected].every((key) => terms.has(key)
        ? (lookedUp ?? paper).text.includes(key.slice('custom:'.length))
        : paper.topics.has(key));
      paper.row ??= createPaperElement(paper, labels, summaryTemplate);
      if (lookedUp) applyAbstract(paper.row.querySelector('[data-article-details]'), lookedUp.abstract);
      paper.row.hidden = !(paper.expires > now && includesAll && matches++ < limit);
      rows.push(paper.row);
    }
    if (rows.length !== list.children.length || rows.some((row, i) => row !== list.children[i])) {
      list.replaceChildren(...rows);
    }
    empty.hidden = matches > 0 || fetching || failed;
    more.hidden = matches <= limit;
    status.hidden = !(fetching || failed || limited);
    status.textContent = fetching ? t('正在检索 arXiv 论文…', 'Searching arXiv papers…')
      : failed ? t('即时检索暂时失败。再次提交词条可重试，当前显示站内匹配结果。', 'Search is temporarily unavailable. Resubmit the term to retry. Showing matches already collected by the site.')
      : limited ? t('即时检索显示最近 100 条候选。', 'Online search shows the 100 most recent candidates.') : '';
    list.setAttribute('aria-busy', String(fetching));
  }

  function refresh(force = false) {
    limit = PAGE_SIZE;
    impact.refresh();
    if (impact.isActive()) {
      render();
      return;
    }
    const activeTerms = [...selected].filter((key) => terms.has(key)).sort().map((key) => terms.get(key));
    const nextQuery = JSON.stringify(activeTerms);
    if (nextQuery === query && !force) {
      render();
      return;
    }
    query = nextQuery;
    request?.abort();
    live = new Map();
    fetching = activeTerms.length > 0;
    failed = false;
    limited = false;
    render();
    if (!fetching) return;

    const current = new AbortController();
    request = current;
    findPapers(activeTerms, patterns, current.signal).then((result) => {
      if (current.signal.aborted) return;
      live = new Map(result.papers.map((paper) => [paper.url, paper]));
      limited = result.limited;
    }).catch(() => {
      if (!current.signal.aborted) failed = true;
    }).finally(() => {
      if (current.signal.aborted) return;
      fetching = false;
      render();
    });
  }

  more.addEventListener('click', () => {
    limit += PAGE_SIZE;
    render();
  });
  refresh();
  return { render, dispose: () => { request?.abort(); impact.dispose(); } };
}
