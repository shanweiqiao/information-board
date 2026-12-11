import { getPublic, isQuotaNotice, ordered, quotaCountdown, quotaTiming, quotaTimingLabel, refreshQuota } from './quota-sources.mjs?v=3';
import { favoriteButton } from './favorites.mjs?v=1';
import { t } from './language.mjs';

const remote = 'https://raw.githubusercontent.com/shanweiqiao/information-board/main/data';
const authorities = { openai: 'openai.com', anthropic: 'www.anthropic.com' };

function watch(root) {
  const filters = root.querySelector('[data-filter-group]');
  const { quota, tags, summaries, kindLabel, english } = JSON.parse(document.querySelector('#quota-seed').textContent);
  const timeFormat = new Intl.DateTimeFormat(t('zh-CN', 'en'), {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const formatTime = (date) => timeFormat.format(new Date(date));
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

  const summaryOf = (notice) => (english ? summaries[notice.id] ?? notice.summaryEnglish : undefined) ?? notice.summary;
  const productNames = { codex: ['Codex', 'OpenAI'], claude: ['Claude Code', 'Anthropic'], antigravity: ['Antigravity', 'Google'] };

  function renderHistory(provider, notices) {
    const details = root.querySelector(`[data-quota="${provider}"] [data-quota-history]`);
    if (!details) return;
    const recent = notices.slice(1);
    const key = recent.map((notice) => notice.id).join(',');
    if (details.dataset.noticeIds === key) return;
    details.dataset.noticeIds = key;
    details.hidden = !recent.length;
    details.querySelector('[data-quota-history-list]').replaceChildren(...recent.map((notice) => {
      const row = node('li', '');
      const time = node('time', formatTime(notice.at));
      time.dateTime = notice.at;
      const link = node('a', tags[notice.tags[0]] ?? notice.tags[0]);
      link.href = notice.url;
      row.append(time, link, node('p', summaryOf(notice)));
      return row;
    }));
  }

  function renderQuota(provider, notices) {
    renderHistory(provider, notices);
    const notice = notices[0];
    if (!isQuotaNotice(provider, notice)) return;
    const body = root.querySelector(`[data-quota="${provider}"] [data-quota-content]`);
    const expired = notice.tags[0] === '赠送重置次数' && notice.expiresAt && Date.parse(notice.expiresAt) <= Date.now();
    const label = expired ? '赠送重置已过期' : notice.tags[0];
    const status = tags[label] ?? label;
    const target = quotaTiming(notice);
    if (body.firstElementChild?.dataset.id === notice.id && body.querySelector('.pill')?.textContent === status
      && body.querySelector('[data-quota-target]')?.dataset.quotaTarget === target?.at) return;
    const wrapper = node('div', '', 'notice');
    wrapper.dataset.id = notice.id;
    const meta = node('div', '', 'quota-meta');
    meta.append(node('span', status, 'pill'), ...notice.tags.slice(1).map((tag) => node('span', tags[tag] ?? tag, 'pill')));
    const time = node('time', formatTime(notice.at));
    time.dateTime = notice.at;
    const source = node('a', t('查看官方 X 原帖', 'Official post on X'));
    source.href = notice.url;
    meta.append(time);
    const summary = summaryOf(notice);
    const [name, publisher] = productNames[provider];
    wrapper.append(meta);
    if (target) {
      const timing = node('div', '', 'quota-timing');
      timing.dataset.quotaTarget = target.at;
      timing.dataset.quotaKind = target.kind;
      const date = node('time', formatTime(target.at));
      date.dateTime = target.at;
      const countdown = node('b', '');
      countdown.dataset.quotaCountdown = '';
      timing.append(node('span', quotaTimingLabel(target.kind, t)), date, countdown);
      wrapper.append(timing);
    }
    wrapper.append(node('p', summary), source, favoriteButton({
      url: notice.url, title: `${name} · ${status}`, source: publisher, date: notice.at, summary,
    }));
    body.replaceChildren(wrapper);
    updateTimers();
  }

  async function checkQuota() {
    if (updatingQuota || Date.now() - lastQuota < 45_000) return;
    updatingQuota = true;
    lastQuota = Date.now();
    try {
      const cached = getPublic(`${remote}/ai-quota.json`).catch(() => ({}));
      await Promise.allSettled(Object.keys(quota).map(async (provider) => {
        // Antigravity's discovery indexes do not provide cross-origin browser
        // access. Its next verified snapshot is fetched from the same public
        // repository as the other tools and is refreshed by GitHub Actions.
        const latest = provider === 'antigravity' ? Promise.resolve([]) : refreshQuota(provider, quota[provider]);
        const saved = await cached;
        if (Array.isArray(saved[provider])) {
          quota[provider] = ordered([...quota[provider], ...saved[provider].filter((notice) => isQuotaNotice(provider, notice))]);
          renderQuota(provider, quota[provider]);
        }
        quota[provider] = ordered([...quota[provider], ...await latest]);
        renderQuota(provider, quota[provider]);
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
          .flatMap((feed) => feed.items).filter((item) => officialLink(item.url, authorities[provider]) && Object.hasOwn(kindLabel, item.kind) && /^\d{4}-\d{2}-\d{2}$/.test(item.date))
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
          meta.append(date, node('span', kindLabel[item.kind]));
          row.append(meta, link, favoriteButton({
            url: item.url, title: item.title, source: provider === 'openai' ? 'OpenAI' : 'Anthropic', date: item.date,
          }));
          return row;
        });
        panel.querySelector('[data-news-list]').replaceChildren(...rows);
      }
      if (displayed) {
        displayed.dateTime = checked;
        displayed.textContent = `${t('最近核验', 'Last verified')} ${formatTime(checked)} ${t('（北京时间）', '(China Standard Time)')}`;
      }
      applyFilter();
    } catch {
      // The last verified snapshot remains rendered.
    } finally {
      updatingNews = false;
    }
  }

  function updateTimers() {
    const now = Date.now();
    for (const target of root.querySelectorAll('[data-quota-target]')) {
      const { quotaTarget: at, quotaKind: kind } = target.dataset;
      const countdown = target.querySelector('[data-quota-countdown]');
      const label = quotaCountdown({ at, kind }, now, t);
      if (countdown.textContent !== label) countdown.textContent = label;
      countdown.hidden = false;
      if (kind === 'deadline' && Date.parse(at) <= now) {
        const pill = target.closest('.notice').querySelector('.pill');
        const expired = tags['赠送重置已过期'] ?? '赠送重置已过期';
        if (pill.textContent !== expired) pill.textContent = expired;
      }
    }
  }

  function refreshVisible() {
    if (!root.isConnected || document.visibilityState !== 'visible') return;
    updateTimers();
    void checkQuota();
    void checkNews();
  }

  requestAnimationFrame(() => setTimeout(refreshVisible, 0));
  updateTimers();
  const timer = setInterval(() => {
    if (document.visibilityState === 'visible') updateTimers();
  }, 1000);
  const interval = setInterval(refreshVisible, 60_000);
  document.addEventListener('visibilitychange', refreshVisible);
  return () => {
    clearInterval(interval);
    clearInterval(timer);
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
