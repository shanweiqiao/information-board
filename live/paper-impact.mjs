import { favoriteButton } from './favorites.mjs?v=1';
import { t } from './language.mjs';
import { findCitationPapers, getRecentAuthorWorks } from './paper-index.mjs';
import { articleChatButton } from './article-chat.mjs';
import { paperTitle } from './paper-titles.mjs';

const number = new Intl.NumberFormat(t('zh-CN', 'en'));
const countries = new Intl.DisplayNames(t('zh-CN', 'en'), { type: 'region' });

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function link(text, href, className) {
  const element = node('a', text, className);
  element.href = href;
  return element;
}

function createPaper(paper, recentWorks) {
  const row = node('li');
  const indexUrl = `https://openalex.org/${paper.id}`;
  const metadata = node('div', '', 'update-meta');
  const date = node('time', paper.date);
  date.dateTime = paper.date;
  metadata.append(date, link(t(`引用 ${number.format(paper.citations)}`, `${number.format(paper.citations)} citations`), indexUrl),
    node('span', t(`近 30 天引用 ${number.format(paper.recentCitations)}`, `${number.format(paper.recentCitations)} citations · last 30 days`)));
  if (paper.checkedAt) metadata.append(node('span', t(`核验 ${paper.checkedAt}`, `Checked ${paper.checkedAt}`)));
  const byline = node('p', '', 'impact-byline');
  const staff = node('details', '', 'impact-author');
  staff.append(node('summary', t('第一作者近期工作', 'First author’s recent work')));
  for (const author of paper.authors) {
    const authorText = author.id ? link(author.name, `https://openalex.org/${author.id}`) : node('span', author.name);
    byline.append(`${t('第一作者', 'First author')} `, authorText, ' · ');
    if (!author.institutions.length) byline.append(t('索引暂无署名机构', 'Affiliation unavailable'));
    author.institutions.forEach((affiliation, index) => {
      const { name, url, country } = typeof affiliation === 'string' ? { name: affiliation } : affiliation;
      if (index) byline.append(t('、', ', '));
      const label = country ? `${name} (${countries.of(country)})` : name;
      byline.append(url ? link(label, url) : label);
    });
    const results = node('div', '', 'impact-recent-works');
    staff.append(results);
    if (!author.id) {
      results.textContent = t('缺少可核验的作者 ID。', 'A verified author ID is unavailable.');
      continue;
    }
    staff.addEventListener('toggle', async () => {
      if (!staff.open || results.dataset.loaded || results.dataset.loading) return;
      results.dataset.loading = 'true';
      results.textContent = t('正在查询近期工作…', 'Looking up recent papers…');
      let pending = recentWorks.get(author.id);
      if (!pending) {
        pending = getRecentAuthorWorks(author.id);
        recentWorks.set(author.id, pending);
      }
      try {
        const works = (await pending).filter((work) => work.id !== paper.id).slice(0, 3);
        if (works.length) {
          const list = node('ul');
          for (const work of works) {
            const item = node('li');
            item.append(node('time', work.date), ' · ', link(work.title, work.url));
            list.append(item);
          }
          results.replaceChildren(list);
        } else results.textContent = t('近一年无其他已索引论文。', 'No other indexed papers in the past year.');
        results.dataset.loaded = 'true';
      } catch {
        recentWorks.delete(author.id);
        results.textContent = t('查询暂不可用。重新展开可重试。', 'Lookup unavailable. Reopen to retry.');
      } finally {
        delete results.dataset.loading;
      }
    });
  }
  if (!paper.authors.length) byline.textContent = t('索引暂未标注第一作者。', 'First author unavailable in the index.');
  row.append(metadata, paperTitle(paper),
    articleChatButton(paper.url, paper.title),
    favoriteButton({ url: paper.url, title: paper.title, date: paper.date, source: 'OpenAlex' }), byline);
  if (paper.authors.length) row.append(staff);
  return row;
}

export function initPaperImpact(section, { selected, terms }, refreshRecent) {
  const select = section.querySelector('[data-paper-mode]');
  const panel = section.querySelector('[data-citation-results]');
  const list = panel.querySelector('ul');
  const status = panel.querySelector('[role="status"]');
  const topicConfig = JSON.parse(panel.dataset.citationTopics);
  const recentWorks = new Map();
  const searched = new Map();
  let controller;
  let cachedIndex;

  async function loadIndex() {
    cachedIndex ??= fetch(panel.dataset.citationIndex).then((response) => {
      if (!response.ok) throw new Error('Citation snapshot unavailable');
      return response.json();
    }).catch(() => {
      cachedIndex = undefined;
      return {};
    });
    return cachedIndex;
  }

  function savedPapers(index, keys) {
    const pools = Object.entries(index);
    const rows = new Map();
    for (const [topic, { papers, checkedAt }] of pools) {
      for (const paper of papers) {
        const prior = rows.get(paper.id);
        const matches = prior?.matches ?? new Set();
        matches.add(topic);
        if (!prior || prior.paper.checkedAt < checkedAt) rows.set(paper.id, { paper: { ...paper, checkedAt }, matches });
      }
    }
    return [...rows.values()].filter(({ paper, matches }) => keys.every((key) => terms.has(key)
      ? paper.title.toLowerCase().includes(terms.get(key).toLowerCase()) : matches.has(key))).map(({ paper }) => paper);
  }

  async function refresh() {
    controller?.abort();
    panel.hidden = select.value === 'latest';
    if (panel.hidden) return;
    const request = new AbortController();
    controller = request;
    const keys = [...selected].sort();
    status.textContent = t('正在加载引用数据…', 'Loading citation data…');
    list.replaceChildren();
    panel.setAttribute('aria-busy', 'true');
    const data = await loadIndex();
    const index = data.topics ?? data;
    if (request.signal.aborted) return;
    for (const [id, { works }] of Object.entries(data.authors ?? {})) {
      if (!recentWorks.has(id)) recentWorks.set(id, Promise.resolve(works));
    }
    let papers = savedPapers(index, keys);
    let failed = false;
    if (keys.length > 1 || keys.some((key) => terms.has(key) || !(key in index))) {
      const query = keys.flatMap((key) => terms.has(key) ? [[terms.get(key)]] : topicConfig[key]);
      const cacheKey = JSON.stringify(query);
      try {
        let results = searched.get(cacheKey);
        if (!results) {
          results = await findCitationPapers(query, { signal: request.signal });
          searched.set(cacheKey, results);
        }
        papers = results;
      } catch {
        failed = true;
      }
    }
    if (request.signal.aborted) return;
    const growth = select.value === 'growth';
    const sorted = papers.filter((paper) => !growth || paper.recentCitations > 0).sort((a, b) =>
      (growth ? b.recentCitations - a.recentCitations : b.citations - a.citations)
      || b.citations - a.citations || b.date.localeCompare(a.date));
    list.replaceChildren(...sorted.map((paper) => createPaper(paper, recentWorks)));
    const unavailable = failed || (!keys.length && !Object.keys(index).length);
    status.textContent = unavailable
      ? t('引用索引暂未响应。可查看已保存的匹配项，切换视图后重试。', 'Citation lookup unavailable. Saved matches are shown when available. Switch views to retry.')
      : sorted.length ? '' : t('所选主题暂无符合当前引用条件的论文。', 'No papers match the selected topics and citation criteria.');
    panel.setAttribute('aria-busy', 'false');
  }

  select.addEventListener('change', () => refreshRecent());
  return { refresh, isActive: () => select.value !== 'latest', dispose: () => controller?.abort() };
}
