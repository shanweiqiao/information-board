import { setReadingPoints } from './article-details.mjs?v=7';
import { favoriteButton } from './favorites.mjs?v=1';
import { t } from './language.mjs';

const WEEK = 7 * 24 * 60 * 60 * 1000;
const STORAGE_KEY = 'information-board:paper-filters:v1';
const PAGE_SIZE = 20;
const LOOKUP_LIMIT = 100;
const normalize = (text) => text.normalize('NFKC').trim().replace(/\s+/g, ' ');
const fold = (text) => normalize(text.toLowerCase().replace(/[‐‑‒–—−_-]+/g, ' '));
const termKey = (text) => `custom:${fold(text)}`;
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

function readPreferences() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
  } catch {
    return {};
  }
}

function paperTopics(title, abstract, patterns) {
  const matches = (text) => Object.keys(patterns).filter((key) => patterns[key].test(text));
  const titleTags = matches(title);
  const abstractTags = matches(abstract);
  const tags = new Set([...titleTags, ...abstractTags.filter((tag) => !['llm', 'learning'].includes(tag))]);
  if (tags.has('audio') && !titleTags.includes('llm') && !abstractTags.includes('llm')
    && !/large[-\s](?:scale )?(?:speech|audio)|audio[\s-]language|spoken[\s-]language model/i.test(title)) {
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
    'fields[dois]': 'doi,titles,descriptions,created,published,dates',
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
      url: `https://arxiv.org/abs/${id}`, title, abstract, date, publicDay, expires: date + WEEK,
      text: fold(`${title} ${abstract}`), topics: paperTopics(title, abstract, patterns),
    });
  }
  return { papers, limited: result.meta?.total > LOOKUP_LIMIT };
}

function applyAbstract(details, abstract) {
  if (!abstract || !details.querySelector('[data-reading-points]').hidden) return;
  const sentences = abstract.trim().replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z0-9])/).slice(0, 3);
  setReadingPoints(details, sentences.map((text) => text.length > 210 ? `${text.slice(0, 209)}…` : text), t('论文摘要摘编 · arXiv DOI', 'Highlights from the abstract · arXiv DOI'));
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
  source.textContent = t('arXiv · DOI 检索', 'arXiv · DOI search');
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
  row.append(metadata, title, favoriteButton({
    url: paper.url, title: paper.title, source: 'arXiv', date: time.dateTime, summary: paper.abstract,
  }), details, tags);
  return row;
}

export function initPaperSearch(section) {
  const list = section.querySelector('[data-paper-results]');
  const summaryTemplate = section.querySelector('[data-paper-summary-template]');
  const filters = section.querySelector('[data-topic-filters]');
  const chips = section.querySelector('[data-custom-topics]');
  const form = section.querySelector('[data-paper-search]');
  const input = form.elements.namedItem('keyword');
  const empty = section.querySelector('[data-no-updates]');
  const more = section.querySelector('[data-more]');
  const status = section.querySelector('[data-paper-status]');
  const labels = new Map([...filters.querySelectorAll('[data-value]:not([data-value="all"])')]
    .map((button) => [button.dataset.value, button.textContent]));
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
  const preferences = readPreferences();
  const savedTerms = Array.isArray(preferences.terms) ? preferences.terms : [];
  const terms = new Map(savedTerms.filter((text) => typeof text === 'string' && normalize(text))
    .map((text) => [termKey(text), normalize(text)]));
  const selected = new Set((Array.isArray(preferences.selected) ? preferences.selected : [])
    .filter((key) => labels.has(key) || terms.has(key)));
  let limit = PAGE_SIZE;
  let request;
  let query = '';
  let fetching = false;
  let failed = false;
  let limited = false;
  let live = new Map();

  filters.hidden = false;
  form.hidden = false;

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ terms: [...terms.values()], selected: [...selected] }));
    } catch {
      // Keep the current selection usable when storage is unavailable.
    }
  }

  function renderChips() {
    chips.replaceChildren();
    for (const [key, label] of terms) {
      const chip = document.createElement('span');
      chip.className = 'keyword-chip';
      const choose = document.createElement('button');
      choose.type = 'button';
      choose.dataset.value = key;
      choose.textContent = label;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'delete-keyword';
      remove.dataset.delete = key;
      remove.textContent = '×';
      remove.setAttribute('aria-label', t(`删除词条 ${label}`, `Remove term ${label}`));
      chip.append(choose, remove);
      chips.append(chip);
    }
  }

  function render() {
    const now = Date.now();
    for (const button of filters.querySelectorAll('[data-value]')) {
      const key = button.dataset.value;
      button.setAttribute('aria-pressed', String(key === 'all' ? !selected.size : selected.has(key)));
    }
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
    save();
    limit = PAGE_SIZE;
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

  filters.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const key = button.dataset.value;
    if (button.dataset.delete) {
      terms.delete(button.dataset.delete);
      selected.delete(button.dataset.delete);
      renderChips();
      input.focus();
    } else if (key === 'all') {
      selected.clear();
    } else if (selected.has(key)) {
      selected.delete(key);
    } else {
      selected.add(key);
    }
    refresh();
  });

  input.addEventListener('input', () => input.setCustomValidity(''));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const label = normalize(input.value);
    if (!label || !fold(label)) {
      input.setCustomValidity(t('请输入关键词。', 'Enter a search term.'));
      input.reportValidity();
      return;
    }
    const builtIn = [...labels].find(([key, name]) => fold(name) === fold(label) || key === fold(label));
    const key = builtIn?.[0] ?? termKey(label);
    if (!builtIn && !terms.has(key)) {
      terms.set(key, label);
      renderChips();
    }
    selected.add(key);
    input.value = '';
    refresh(!builtIn);
  });

  more.addEventListener('click', () => {
    limit += PAGE_SIZE;
    render();
  });
  renderChips();
  refresh();
  return { render, dispose: () => request?.abort() };
}
