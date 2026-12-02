const week = 7 * 24 * 60 * 60 * 1000;
const pageSize = 20;
const initialized = new WeakSet();

function initReader() {
  const root = document.querySelector('[data-reader]');
  if (!root || initialized.has(root)) return;
  initialized.add(root);

  const library = root.querySelector('[data-bookshelf]');
  const groups = [...library.querySelectorAll('[data-category]')];
  const updates = [...root.querySelectorAll('[data-update]')];
  const empty = root.querySelector('[data-no-updates]');
  const more = root.querySelector('[data-more]');
  let topic = 'all';
  let limit = pageSize;

  function renderUpdates() {
    const now = Date.now();
    let count = 0;
    for (const item of updates) {
      const active = Math.min(Date.parse(item.dataset.firstSeen), Date.parse(item.dataset.published)) + week > now;
      const match = topic === 'all' || item.dataset.topics.split(' ').includes(topic);
      item.hidden = !(active && match && count++ < limit);
    }
    empty.hidden = count > 0;
    more.hidden = count <= limit;
  }

  function bindFilters(selector, onChange) {
    const filters = root.querySelector(selector);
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

  bindFilters('[data-catalog-filters]', (category) => {
    for (const group of groups) group.hidden = category !== 'all' && category !== group.dataset.category;
    library.scrollTop = 0;
  });
  bindFilters('[data-topic-filters]', (selection) => {
    topic = selection;
    limit = pageSize;
    renderUpdates();
  });
  more.addEventListener('click', () => {
    limit += pageSize;
    renderUpdates();
  });
  renderUpdates();

  const timer = setInterval(renderUpdates, 60_000);
  document.addEventListener('astro:before-swap', () => clearInterval(timer), { once: true });
}

initReader();
document.addEventListener('astro:page-load', initReader);
