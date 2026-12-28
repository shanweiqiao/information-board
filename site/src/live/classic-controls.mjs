import { transformer, pageSize, selectClassics } from './classic-papers.mjs';
import { t } from './language.mjs';

export function initClassics(section) {
  if (!section) return;
  const find = name => section.querySelector('[data-classic-' + name + ']');
  const list = find('list');
  const query = find('query');
  const period = find('period');
  const topic = find('topic');
  const sort = find('sort');
  const more = find('more');
  const status = find('status');
  const heading = section.querySelector('h2');
  const paperMap = new Map([...list.children].map(row => {
    const { id, year, topic, citations, addedAt } = row.dataset;
    const title = row.querySelector('h3').textContent;
    const alias = row.querySelector('strong').textContent;
    const search = [alias, title, row.querySelector('p').textContent, row.querySelector('[data-author]').textContent, year].join(' ');
    return [id, { id, addedAt, year: Number(year), topic, citations: Number(citations), title, alias, search, row }];
  }));
  const papers = [...paperMap.values()];
  const tabs = [...section.querySelectorAll('[data-classic-range]')];
  const params = new URLSearchParams(location.search);
  let center = paperMap.get(params.get('classic')) || paperMap.get(transformer);
  let range = 'near';
  let limit = pageSize;
  let priorSearch = false;
  period.value = '';

  function render() {
    const matches = selectClassics(papers, { center, range, topic: topic.value, query: query.value, sort: sort.value });
    const around = range === 'near' || range === 'same';
    const years = (center.year - 1) + '–' + (center.year + 1);
    for (const button of tabs) button.setAttribute('aria-pressed', String(range === button.dataset.classicRange));
    find('near').textContent = center.alias + t(' 同期 · ', ' era · ') + years;
    find('same').textContent = t('只看 ', 'Only ') + center.year;
    find('reset').hidden = center.id === transformer && range === 'near' && !query.value && topic.value === 'all' && sort.value === 'recommended';
    find('clear').hidden = matches.length > 0;
    const count = matches.length;
    const first = Math.min(limit, count);
    status.textContent = count ? t('显示 ' + first + ' / ' + count + ' 篇', 'Showing ' + first + ' of ' + count)
      : t('当前条件下没有论文。', 'No papers match these filters.');
    if (count && around && sort.value === 'recommended') {
      status.textContent += t(' · 同年、同方向优先，再按引用量', ' · Same year and related topics first, then citations');
    }
    if (count && range === 'new' && sort.value === 'recommended') {
      status.textContent += t(' · 新收录优先，同日按引用量排序', ' · Latest additions first, then citations');
    }
    for (const paper of papers) paper.row.hidden = true;
    const visible = matches.slice(0, limit);
    for (const paper of visible) {
      const selected = around && paper.id === center.id;
      paper.row.hidden = false;
      paper.row.classList.toggle('is-center', selected);
      paper.row.querySelector('[data-center-label]').hidden = !selected;
      paper.row.querySelector('[data-explore]').hidden = selected;
    }
    list.prepend(...visible.map(paper => paper.row));
    more.hidden = limit >= count;
    more.textContent = t('再看 ' + Math.min(pageSize, count - first) + ' 篇', 'Show ' + Math.min(pageSize, count - first) + ' more');
  }

  function changeRange(next) {
    range = next;
    period.value = next.includes('-') ? next : '';
    limit = pageSize;
    render();
  }

  function explore(paper) {
    center = paper;
    query.value = '';
    priorSearch = false;
    topic.value = 'all';
    sort.value = 'recommended';
    changeRange('near');
    const url = new URL(location.href);
    if (paper.id === transformer) url.searchParams.delete('classic');
    else url.searchParams.set('classic', paper.id);
    url.hash = heading.id;
    history.replaceState(history.state, '', url);
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'start' });
  }

  for (const tab of tabs) tab.addEventListener('click', () => {
    if (tab.dataset.classicRange === 'new') {
      query.value = '';
      priorSearch = false;
      topic.value = 'all';
      sort.value = 'recommended';
    }
    changeRange(tab.dataset.classicRange);
  });
  period.addEventListener('change', () => changeRange(period.value || 'all'));
  topic.addEventListener('change', () => changeRange(range));
  sort.addEventListener('change', () => changeRange(range));
  query.addEventListener('input', () => {
    // Start a fresh search across years. The reader can narrow it again with the year controls.
    const hasText = Boolean(query.value.trim());
    changeRange(hasText && !priorSearch ? 'all' : range);
    priorSearch = hasText;
  });
  find('reset').addEventListener('click', () => explore(paperMap.get(transformer)));
  find('clear').addEventListener('click', () => {
    query.value = '';
    priorSearch = false;
    topic.value = 'all';
    changeRange('all');
  });
  more.addEventListener('click', () => {
    const start = limit;
    limit += pageSize;
    render();
    list.children[start]?.querySelector('h3 a').focus({ preventScroll: true });
  });
  list.addEventListener('click', event => {
    const button = event.target.closest('[data-explore]');
    if (button) explore(paperMap.get(button.closest('li').dataset.id));
  });
  find('controls').hidden = false;
  render();
}
