import { getPublic, isQuotaNotice, ordered, quotaCountdown, quotaTimingLabel, refreshQuota } from './quota-sources.mjs';
import { quotaView } from './quota-view.mjs';
import { favoriteButton } from './favorites.mjs';
import { newsTitle, officialNews } from './official-news.mjs';
import { t } from './language.mjs';

const remote = 'https://raw.githubusercontent.com/shanweiqiao/information-board/main/data';

function watch(root) {
  const filters = root.querySelector('[data-filter-group]');
  const { quota, tags, translations, kindLabel, english } = JSON.parse(document.querySelector('#quota-seed').textContent);
  const timeFormat = new Intl.DateTimeFormat(t('zh-CN', 'en'), {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const formatTime = (date) => timeFormat.format(new Date(date));
  const checkTime = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const requested = new URLSearchParams(location.search).get('news');
  let selected = [...filters.querySelectorAll('[data-filter]')].some((b) => b.dataset.filter === requested)
    ? requested : 'all';
  let lastNews = 0;
  let lastQuota = 0;
  let lastJobCheck = 0;
  let updatingQuota = false;
  let updatingNews = false;

  function node(name, text, className) {
    const item = document.createElement(name);
    item.textContent = text;
    if (className) item.className = className;
    return item;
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
    const url = new URL(location.href);
    if (selected === 'all') url.searchParams.delete('news');
    else url.searchParams.set('news', selected);
    history.replaceState(history.state, '', url);
    applyFilter();
  });
  applyFilter();

  const productNames = { codex: ['Codex', 'OpenAI'], claude: ['Claude Code', 'Anthropic'], antigravity: ['Antigravity', 'Google'] };
  const changes = new Map();
  const tag = label => tags[label] ?? label;
  const link = (url, label) => {
    const a = node('a', label);
    a.href = url;
    return a;
  };
  const dateNode = (at, prefix = '') => {
    const time = node('time', prefix + formatTime(at));
    time.dateTime = at;
    return time;
  };

  function renderQuota(provider, now) {
    const notice = quotaView(quota[provider], now, t, translations, provider);
    if (!notice) return;
    changes.set(provider, notice.nextChange);
    const card = root.querySelector('[data-quota="' + provider + '"]');
    const body = card.querySelector('[data-quota-content]');
    const wrapper = node('div', '', 'notice');
    wrapper.dataset.id = notice.id;
    const meta = node('div', '', 'quota-meta');
    meta.append(...notice.labels.map(label => node('span', tag(label), 'pill')), dateNode(notice.at, notice.prefix + ' '));
    wrapper.append(meta);
    for (const target of notice.timings) {
      const timing = node('div', '', 'quota-timing');
      timing.dataset.quotaTarget = target.at;
      timing.dataset.quotaKind = target.kind;
      timing.dataset.ended = String(target.ended);
      const countdown = node('b', quotaCountdown(target, now, t));
      countdown.dataset.quotaCountdown = '';
      const label = quotaTimingLabel(target.kind, t);
      timing.append(target.kind === 'forecast' ? node('span', label) : link(target.url, label), dateNode(target.at), countdown);
      if (target.basis) timing.append(node('small', target.basis));
      wrapper.append(timing);
    }
    if (!notice.timings.some(row => !row.ended || row.kind === 'forecast')) {
      wrapper.append(node('div', t('暂无下一次统一重置时间', 'No upcoming reset time announced'), 'quota-unannounced'));
    }
    wrapper.append(node('p', notice.text));
    if (notice.report) {
      const { url, label, at, feedback, source } = notice.report;
      const report = node('div', '', 'quota-report');
      report.append(link(url, label), dateNode(at));
      if (feedback) report.append(link(source, feedback));
      wrapper.append(report);
    }
    if (notice.original && notice.original !== notice.text) {
      const original = node('details', '', 'quota-original');
      original.open = Boolean(body.querySelector('.quota-original[open]'));
      const copy = node('p', notice.original);
      copy.lang = 'en';
      original.append(node('summary', t('英文原文', 'Original wording')), copy);
      wrapper.append(original);
    }
    const [name, publisher] = productNames[provider];
    wrapper.append(link(notice.url, notice.source), favoriteButton({
      url: notice.url, title: name + ' · ' + tag(notice.labels[0]), source: publisher, date: notice.at, summary: notice.text,
    }));
    body.replaceChildren(wrapper);
    const details = card.querySelector('[data-quota-history]');
    details.hidden = !notice.history.length;
    details.querySelector('[data-quota-history-list]').replaceChildren(...notice.history.map(item => {
      const row = node('li', '');
      row.append(dateNode(item.at), link(item.url, item.labels.map(tag).join(' · ')), node('p', item.text));
      return row;
    }));
  }

  async function checkBackgroundJob() {
    if (Date.now() - lastJobCheck < 5 * 60_000) return;
    lastJobCheck = Date.now();
    const status = root.querySelector('[data-quota-backend]');
    const history = 'https://api.github.com/repos/shanweiqiao/information-board/actions/workflows/refresh-ai-quota.yml/runs?branch=main&per_page=5';
    try {
      const { workflow_runs: jobs } = await getPublic(history);
      const active = jobs.some(job => job.status === 'in_progress');
      const last = jobs.find(job => job.conclusion === 'success');
      const completed = Date.parse(last?.updated_at);
      if (!Number.isFinite(completed) && !active) throw new Error('No completed jobs');
      const delayed = !active && Date.now() - completed > 15 * 60_000;
      const message = active ? t('后台采集任务运行中', 'Background job running')
        : t('后台任务上次成功时间 ', 'Last successful job ') + formatTime(completed);
      status.dataset.delayed = String(delayed);
      status.textContent = message + (delayed ? t(' · 调度可能延迟', ' · Schedule may be delayed') : '');
    } catch {
      status.dataset.delayed = 'false';
      status.textContent = t('暂时无法读取后台状态，查看记录', 'Job status unavailable. View history');
    }
  }

  async function checkQuota() {
    if (updatingQuota || Date.now() - lastQuota < 45_000) return;
    updatingQuota = true;
    lastQuota = Date.now();
    try {
      const cached = getPublic(remote + '/ai-quota.json?minute=' + Math.floor(lastQuota / 60_000), 'json',
        (url, options) => fetch(url, { ...options, cache: 'no-cache' })).catch(() => ({}));
      await Promise.allSettled(Object.keys(quota).map(async provider => {
        const status = root.querySelector('[data-quota="' + provider + '"] [data-quota-check]');
        const initial = quota[provider][0]?.id;
        const latest = provider === 'antigravity' ? [] : refreshQuota(provider, quota[provider]);
        const saved = (await cached)?.[provider];
        const merge = items => {
          if (!Array.isArray(items)) return;
          const next = ordered([...quota[provider], ...items.filter(item => isQuotaNotice(provider, item))]);
          if (JSON.stringify(next) === JSON.stringify(quota[provider])) return;
          quota[provider] = next;
          renderQuota(provider, Date.now());
        };
        merge(saved);
        // This timestamp describes the browser's read of the site snapshot.
        // It says nothing about when the upstream publisher was last checked.
        const valid = Array.isArray(saved) && saved.some(item => isQuotaNotice(provider, item));
        const showStatus = () => {
          const message = initial !== quota[provider][0]?.id
            ? t('已载入新公告', 'New notice loaded')
            : valid ? t('已检查本站数据，公告未变', 'Site data checked, no new notice')
              : t('本站数据读取失败，保留已载入的公告', 'Site data unavailable, showing saved notices');
          const checked = Date.now();
          const time = dateNode(checked);
          time.title = time.textContent;
          time.textContent = checkTime.format(checked);
          status.replaceChildren(time, ' · ' + message);
          status.hidden = false;
        };
        showStatus();
        const snapshotId = quota[provider][0]?.id;
        // Never replace newly verified information with a stale copy from the local cache.
        const ids = new Set(quota[provider].map(item => item.id));
        merge((await latest).filter(item => !ids.has(item.id) || (item.communityObserved &&
          !quota[provider].find(old => old.id === item.id)?.communityObserved)));
        if (snapshotId !== quota[provider][0]?.id) showStatus();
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
        const items = officialNews(feeds, provider);
        if (!items.length) continue;
        const rows = items.map((item) => {
          const row = node('li', '');
          row.dataset.kind = item.kind;
          const meta = node('div', '', 'row-meta');
          const date = node('time', item.date);
          date.dateTime = item.date;
          const link = node('a', newsTitle(item, english));
          link.title = item.title;
          link.href = item.url;
          meta.append(date, node('span', kindLabel[item.kind]));
          row.append(meta, link, favoriteButton({
            url: item.url, title: link.textContent, source: provider === 'openai' ? 'OpenAI' : 'Anthropic', date: item.date,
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
    for (const provider of Object.keys(quota)) {
      if (!changes.has(provider) || changes.get(provider) <= now) renderQuota(provider, now);
    }
    for (const target of root.querySelectorAll('[data-quota-target]')) {
      const { quotaTarget: at, quotaKind: kind } = target.dataset;
      const countdown = target.querySelector('[data-quota-countdown]');
      const label = quotaCountdown({ at, kind }, now, t);
      if (countdown.textContent !== label) countdown.textContent = label;
    }
  }

  function refreshVisible() {
    if (!root.isConnected || document.visibilityState !== 'visible') return;
    updateTimers();
    void checkBackgroundJob();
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
