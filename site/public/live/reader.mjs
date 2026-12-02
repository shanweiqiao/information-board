const week = 7 * 24 * 60 * 60 * 1000;
const pageSize = 20;
const initialized = new WeakSet();

function bindFilters(filters, onChange) {
  filters.hidden = false;
  filters.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-value]');
    if (!button) return;
    for (const option of filters.querySelectorAll('button')) {
      option.setAttribute('aria-pressed', String(option === button));
    }
    onChange(button.dataset.value);
  });
}

function initList(section, itemSelector, filterSelector) {
  const items = [...section.querySelectorAll(itemSelector)];
  const empty = section.querySelector('[data-no-updates]');
  const defaultEmpty = empty.textContent;
  const more = section.querySelector('[data-more]');
  let selection = 'all';
  let limit = pageSize;

  function render() {
    const now = Date.now();
    let count = 0;
    for (const item of items) {
      const firstSeen = Date.parse(item.dataset.firstSeen);
      const rangeStart = item.dataset.published
        ? Math.min(firstSeen, Date.parse(item.dataset.published))
        : firstSeen;
      const active = rangeStart + week > now;
      const match = selection === 'all' || item.dataset.topics.split(' ').includes(selection);
      item.hidden = !(active && match && count++ < limit);
    }
    empty.hidden = count > 0;
    if (!count) empty.textContent = selection === 'xiaohongshu' ? empty.dataset.xhsEmpty : defaultEmpty;
    more.hidden = count <= limit;
  }

  bindFilters(section.querySelector(filterSelector), (value) => {
    selection = value;
    limit = pageSize;
    render();
  });
  more.addEventListener('click', () => {
    limit += pageSize;
    render();
  });
  render();
  return render;
}

function initReader() {
  const root = document.querySelector('[data-reader]');
  if (!root || initialized.has(root)) return;
  initialized.add(root);
  const library = root.querySelector('[data-bookshelf]');
  const groups = [...library.querySelectorAll('[data-category]')];
  bindFilters(root.querySelector('[data-catalog-filters]'), (category) => {
    for (const group of groups) group.hidden = category !== 'all' && category !== group.dataset.category;
    library.scrollTop = 0;
  });

  const paperList = root.querySelector('[data-paper-list]') ?? root;
  const socialList = root.querySelector('[data-social-list]');
  const renderPapers = initList(paperList, '[data-update]', '[data-topic-filters]');
  const renderSocial = socialList && initList(socialList, '[data-social-item]', '[data-social-filters]');
  const timer = setInterval(() => {
    renderPapers();
    renderSocial?.();
  }, 60_000);
  document.addEventListener('astro:before-swap', () => clearInterval(timer), { once: true });
}

initReader();
document.addEventListener('astro:page-load', initReader);
