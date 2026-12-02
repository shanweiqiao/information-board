import { getPublic, ordered, refreshQuota } from './quota-sources.mjs';

const remote = 'https://raw.githubusercontent.com/shanweiqiao/information-board/main/data';
const timeFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const kindLabels = { research: '科研', model: '模型', preview: '模型预告' };
const authorities = { openai: 'openai.com', anthropic: 'www.anthropic.com' };
const formatTime = (date) => timeFormat.format(new Date(date));

function watch(root) {
  const filters = root.querySelector('[data-filter-group]');
  const quota = JSON.parse(document.querySelector('#quota-seed').textContent);
  let selected = 'all';
  let lastNews = 0;
  let lastQuota = 0;
  let updatingQuota = false;
  let updatingNews = false;

  function node(name, text, className) {
    const item = document.createElement(name);
    item.textContent = text;
    if (className) item.className = className;
    return item;
  }

  function officialLink(value, host) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && url.hostname === host && !url.username;
    } catch {
      return false;
    }
  }

  function applyFilter() {
    for (const button of filters.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.filter === selected));
    }
    for (const panel of root.querySelectorAll('[data-provider]')) {
      let count = 0;
      for (const row of panel.querySelectorAll('li[data-kind]')) {
        const kind = row.dataset.kind;
        const show = selected === 'all' || kind === selected || (selected === 'model' && kind === 'preview');
        row.hidden = !show;
        if (show) count += 1;
      }
      panel.querySelector('[data-empty]').hidden = count !== 0;
    }
  }

  filters.hidden = false;
  filters.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-filter]');
    if (!button) return;
    selected = button.dataset.filter;
    applyFilter();
  });
  applyFilter();

  function renderQuota(provider, notice) {
    if (!notice || !officialLink(notice.url, 'x.com') || !Array.isArray(notice.tags) || !notice.tags.length || !Number.isFinite(Date.parse(notice.at))) return;
    const body = root.querySelector(`[data-quota="${provider}"] [data-quota-content]`);
    const expired = notice.expiresAt && Date.parse(notice.expiresAt) <= Date.now();
    const status = expired ? '赠送重置已过期' : notice.tags[0];
    if (body.firstElementChild?.dataset.id === notice.id && body.querySelector('.pill')?.textContent === status) return;
    const wrapper = node('div', '', 'notice');
    wrapper.dataset.id = notice.id;
    const meta = node('div', '', 'quota-meta');
    meta.append(node('span', status, 'pill'), ...notice.tags.slice(1).map((tag) => node('span', tag, 'pill')));
    const time = node('time', formatTime(notice.at));
    time.dateTime = notice.at;
    const source = node('a', '查看官方 X 原帖');
    source.href = notice.url;
    meta.append(time);
    wrapper.append(meta, node('p', notice.summary), source);
    body.replaceChildren(wrapper);
  }

  async function checkQuota() {
    if (updatingQuota || Date.now() - lastQuota < 45_000) return;
    updatingQuota = true;
    lastQuota = Date.now();
    try {
      const cached = getPublic(`${remote}/ai-quota.json`).catch(() => ({}));
      await Promise.allSettled(Object.keys(quota).map(async (provider) => {
        const latest = refreshQuota(provider, quota[provider]);
        const saved = await cached;
        if (Array.isArray(saved[provider])) {
          quota[provider] = ordered([...quota[provider], ...saved[provider]]);
          renderQuota(provider, quota[provider][0]);
        }
        quota[provider] = ordered([...quota[provider], ...await latest]);
        renderQuota(provider, quota[provider][0]);
      }));
    } finally {
      updatingQuota = false;
    }
  }

  async function checkNews() {
    if (updatingNews || Date.now() - lastNews < 5 * 60_000) return;
    updatingNews = true;
    lastNews = Date.now();
    try {
      const snapshot = await getPublic(`${remote}/ai-news.json`);
      if (snapshot.schema !== 1 || !snapshot.sources) return;
      const feeds = Object.values(snapshot.sources);
      const checked = feeds.map((feed) => feed.checkedAt).filter((value) => Number.isFinite(Date.parse(value))).sort().at(-1);
      const displayed = root.querySelector('[data-news-checked]');
      if (!checked || (displayed?.dateTime && Date.parse(displayed.dateTime) >= Date.parse(checked))) return;
      for (const panel of root.querySelectorAll('[data-provider]')) {
        const provider = panel.dataset.provider;
        const items = feeds.filter((feed) => feed.provider === provider && Array.isArray(feed.items))
          .flatMap((feed) => feed.items).filter((item) => officialLink(item.url, authorities[provider]) && Object.hasOwn(kindLabels, item.kind) && /^\d{4}-\d{2}-\d{2}$/.test(item.date))
          .sort((a,b) => b.date.localeCompare(a.date));
        if (!items.length) continue;
        const rows = items.map((item) => {
          const row = node('li', '');
          row.dataset.kind = item.kind;
          const meta = node('div', '', 'row-meta');
          const date = node('time', item.date);
          date.dateTime = item.date;
          const link = node('a', item.title);
          link.href = item.url;
          meta.append(date, node('span', kindLabels[item.kind]));
          row.append(meta, link);
          return row;
        });
        panel.querySelector('[data-news-list]').replaceChildren(...rows);
      }
      if (displayed) {
        displayed.dateTime = checked;
        displayed.textContent = `最近核验 ${formatTime(checked)}（北京时间）`;
      }
      applyFilter();
    } catch {
      // The last verified snapshot remains rendered.
    } finally {
      updatingNews = false;
    }
  }

  function refreshVisible() {
    if (!root.isConnected || document.visibilityState !== 'visible') return;
    void checkQuota();
    void checkNews();
  }

  requestAnimationFrame(() => setTimeout(refreshVisible, 0));
  const interval = setInterval(refreshVisible, 60_000);
  document.addEventListener('visibilitychange', refreshVisible);
  return () => {
    clearInterval(interval);
    document.removeEventListener('visibilitychange', refreshVisible);
  };
}

let mounted = null;
let cleanup = null;
function mount() {
  const root = document.querySelector('[data-ai-watch]');
  if (root === mounted) return;
  cleanup?.();
  mounted = root;
  cleanup = root ? watch(root) : null;
}

document.addEventListener('astro:page-load', mount);
mount();
