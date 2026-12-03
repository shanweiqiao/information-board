import { isEnglish, t } from './language.mjs';
import { sharedWeatherPlaces, weatherPlacesLink } from './weather-places.mjs?v=1';

const MEMO_KEY = 'information-board:memo:v2';
const LEGACY_MEMO_KEY = 'information-board:memo:v1';
const memoPriorities = ['high', 'normal', 'low'];
const WEATHER_KEY = 'information-board:weather-places:v1';
const weatherLifetime = 15 * 60 * 1000;
const desktop = matchMedia('(min-width: 72rem)');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const ready = new WeakSet();
const forecasts = new Map();
const defaultPlaces = [
  { id: '2034937', name: '沈阳', region: '辽宁', latitude: 41.79222, longitude: 123.43278, timezone: 'Asia/Shanghai' },
  { id: '1808926', name: '杭州', region: '浙江', latitude: 30.29365, longitude: 120.16142, timezone: 'Asia/Shanghai' },
];
const englishCities = {
  2034937: ['Shenyang', 'Liaoning'],
  1808926: ['Hangzhou', 'Zhejiang'],
};

function readLocal(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function saveLocal(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function node(tag, value, className) {
  const element = document.createElement(tag);
  if (value) element.textContent = value;
  if (className) element.className = className;
  return element;
}

function button(text, label, key, value) {
  const control = node('button', text);
  control.type = 'button';
  control.setAttribute('aria-label', label);
  control.dataset[key] = value;
  return control;
}

function savedMemos() {
  const value = readLocal(MEMO_KEY);
  if (value) {
    try {
      const entries = JSON.parse(value);
      if (Array.isArray(entries)) {
        return entries.filter((entry) => entry && typeof entry.id === 'string' && typeof entry.text === 'string'
          && typeof entry.deadline === 'string' && memoPriorities.includes(entry.priority));
      }
    } catch {
      // Fall back to the original note if the task list cannot be read.
    }
  }
  const text = readLocal(LEGACY_MEMO_KEY);
  return text?.trim() ? [{ id: 'previous-note', text, priority: 'normal', deadline: '' }] : [];
}

function calendarDay(now) {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((value) => String(value).padStart(2, '0')).join('-');
}

function mountMemo(panel) {
  const list = panel.querySelector('[data-memo-list]');
  const add = panel.querySelector('[data-add-memo]');
  const form = panel.querySelector('[data-memo-form]');
  const status = panel.querySelector('[data-memo-status]');
  const remove = form.querySelector('[data-remove-memo]');
  const { text, priority, deadline } = form.elements;
  const priorityName = { high: t('高优先级', 'High priority'), normal: t('普通', 'Normal'), low: t('低优先级', 'Low priority') };
  let editing = null;
  let notes = savedMemos();

  function render() {
    const today = calendarDay(new Date());
    const ordered = [...notes].sort((a, b) =>
      memoPriorities.indexOf(a.priority) - memoPriorities.indexOf(b.priority)
      || (a.deadline || '9999').localeCompare(b.deadline || '9999'));
    list.replaceChildren(...ordered.map((note) => {
      const row = node('li');
      const control = node('button', '', 'memo-entry');
      control.type = 'button';
      control.dataset.memoId = note.id;
      control.dataset.priority = note.priority;
      control.append(node('span', note.text, 'memo-entry-content'));
      const details = node('span', '', 'memo-meta');
      details.append(node('span', priorityName[note.priority], 'memo-priority'));
      if (note.deadline) {
        const due = node('time', note.deadline);
        due.dateTime = note.deadline;
        if (note.deadline < today) {
          due.dataset.overdue = '';
          details.append(node('span', t('已逾期', 'Overdue')));
        }
        details.append(due);
      }
      control.append(details);
      row.append(control);
      return row;
    }));
  }

  function open(note) {
    form.reset();
    editing = note?.id ?? null;
    if (note) {
      text.value = note.text;
      priority.value = note.priority;
      deadline.value = note.deadline;
    }
    remove.hidden = !editing;
    form.hidden = false;
    add.hidden = true;
    text.focus();
  }

  function close() {
    const prior = editing;
    form.hidden = true;
    add.hidden = false;
    editing = null;
    const previousNote = [...list.querySelectorAll('[data-memo-id]')].find((entry) => entry.dataset.memoId === prior);
    (previousNote ?? add).focus();
  }

  function store(next) {
    if (!saveLocal(MEMO_KEY, JSON.stringify(next))) {
      status.textContent = t('浏览器未能保存备忘录', 'The browser could not save your notes');
      return false;
    }
    notes = next;
    status.textContent = t('已保存在当前浏览器', 'Saved in this browser');
    render();
    close();
    return true;
  }

  add.disabled = false;
  add.addEventListener('click', () => open());
  form.querySelector('[data-cancel-memo]').addEventListener('click', close);
  list.addEventListener('click', (event) => {
    const control = event.target.closest('[data-memo-id]');
    if (control) open(notes.find((note) => note.id === control.dataset.memoId));
  });
  remove.addEventListener('click', () => {
    if (editing && confirm(t('删除这条备忘？', 'Delete this note?'))) {
      store(savedMemos().filter((note) => note.id !== editing));
    }
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!text.value.trim()) {
      text.focus();
      return;
    }
    const id = editing ?? crypto.randomUUID();
    const entry = { id, text: text.value, priority: priority.value, deadline: deadline.value };
    const current = savedMemos();
    store(current.some((note) => note.id === id) ? current.map((note) => note.id === id ? entry : note) : [...current, entry]);
  });
  render();
  return () => {
    notes = savedMemos();
    render();
  };
}

function savedPlaces() {
  try {
    const places = JSON.parse(readLocal(WEATHER_KEY));
    if (Array.isArray(places)) {
      return places.filter((place) => place && typeof place.id === 'string' && typeof place.name === 'string'
        && Number.isFinite(place.latitude) && Math.abs(place.latitude) <= 90
        && Number.isFinite(place.longitude) && Math.abs(place.longitude) <= 180);
    }
  } catch {
    // A fresh location can be selected if earlier browser data no longer loads.
  }
  return [...defaultPlaces];
}

function weatherText(code) {
  if (code === 0) return t('晴', 'Clear');
  if (code === 1 || code === 2) return t('局部多云', 'Partly cloudy');
  if (code === 3) return t('阴', 'Overcast');
  if (code === 45 || code === 48) return t('雾', 'Fog');
  if (code >= 51 && code <= 57) return t('毛毛雨', 'Drizzle');
  if (code >= 61 && code <= 67) return t('雨', 'Rain');
  if (code >= 71 && code <= 77) return t('雪', 'Snow');
  if (code >= 80 && code <= 82) return t('阵雨', 'Showers');
  if (code === 85 || code === 86) return t('阵雪', 'Snow showers');
  if (code >= 95 && code <= 99) return t('雷阵雨', 'Thunderstorms');
  return t('天气状况未知', 'Unknown weather');
}

function forecastKey(place) {
  return `${place.latitude},${place.longitude}`;
}

async function requestWeather(places) {
  const results = await Promise.all(Array.from({ length: Math.ceil(places.length / 10) }, async (_, group) => {
    const batch = places.slice(group * 10, group * 10 + 10);
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.search = new URLSearchParams({
      latitude: batch.map((place) => place.latitude).join(','),
      longitude: batch.map((place) => place.longitude).join(','),
      current: 'temperature_2m,apparent_temperature,weather_code',
      timezone: 'auto',
    });
    const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error(`Forecast status ${response.status}`);
    const result = await response.json();
    const data = Array.isArray(result) ? result : [result];
    if (data.length !== batch.length || data.some((value) => !Number.isFinite(value.current?.temperature_2m))) {
      throw new Error('Incomplete current weather response');
    }
    return batch.map((place, index) => [forecastKey(place), { data: data[index].current, timezone: data[index].timezone, at: Date.now() }]);
  }));
  for (const [key, forecast] of results.flat()) forecasts.set(key, forecast);
}

function mountWeather(panel) {
  const list = panel.querySelector('[data-weather-list]');
  const status = panel.querySelector('[data-weather-status]');
  const search = panel.querySelector('[data-place-search]');
  const label = panel.querySelector('[data-search-label]');
  const input = search.querySelector('input');
  const results = search.querySelector('[data-place-results]');
  const add = panel.querySelector('[data-add-place]');
  const locate = panel.querySelector('[data-use-position]');
  let places = savedPlaces();
  let replacing = null;
  let currentSearch;
  let version = 0;
  let fetching = false;
  let weatherFailed = false;

  function report(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  function render() {
    const rows = places.map((place) => {
      const cached = forecasts.get(forecastKey(place));
      const forecast = cached?.data;
      const placeRow = node('li');
      const header = node('div', '', 'weather-place');
      const localizedCity = isEnglish() && englishCities[place.id];
      const name = place.id === 'device' ? t('当前位置', 'My location') : localizedCity?.[0] || place.name;
      const region = localizedCity?.[1] || place.region;
      header.append(node('span', region ? `${name} · ${region}` : name), node('span', forecast ? `${Math.round(forecast.temperature_2m)}°C` : '—', 'weather-temperature'));
      const description = forecast
        ? `${weatherText(forecast.weather_code)}${t('，体感 ', ' · Feels like ')}${Math.round(forecast.apparent_temperature)}°C`
        : weatherFailed ? t('天气暂不可用', 'Weather unavailable') : t('等待更新', 'Waiting for weather');
      const detail = node('div', '', 'weather-line');
      detail.append(node('span', description));
      const timezone = cached?.timezone ?? place.timezone;
      if (timezone) {
        const time = node('time');
        time.dataset.cityClock = timezone;
        time.setAttribute('aria-label', t(`${name}当地时间`, `Local time in ${name}`));
        detail.append(time);
      }
      const actions = node('div', '', 'place-actions');
      actions.append(
        button(t('更换', 'Change'), t(`更换地点 ${name}`, `Change location ${name}`), 'editPlace', place.id),
        button(t('移除', 'Remove'), t(`移除地点 ${name}`, `Remove location ${name}`), 'removePlace', place.id),
      );
      placeRow.append(header, detail, actions);
      return placeRow;
    });
    list.replaceChildren(...rows);
    updateClock();
  }

  async function updateWeather() {
    if (!panel.open || !places.length || fetching) return;
    const now = Date.now();
    const due = places.filter((place) => now - (forecasts.get(forecastKey(place))?.at ?? 0) >= weatherLifetime);
    if (!due.length) return;
    const started = version;
    fetching = true;
    weatherFailed = false;
    try {
      await requestWeather(due);
    } catch {
      weatherFailed = true;
    } finally {
      fetching = false;
      render();
      if (started !== version) updateWeather();
    }
  }

  function commitPlaces() {
    version++;
    const saved = saveLocal(WEATHER_KEY, JSON.stringify(places));
    report(saved ? '' : t('地点修改仅保留在本页，浏览器未能保存。', 'The browser could not save locations. Changes apply to this page.'));
    render();
    updateWeather();
  }

  const share = panel.querySelector('[data-share-weather-places]');
  const shareInput = panel.querySelector('[data-weather-share-link]');
  const importBox = panel.querySelector('[data-weather-import]');
  let imported;

  share.disabled = false;
  share.addEventListener('click', async () => {
    const link = weatherPlacesLink(share.dataset.shareWeatherPlaces, places);
    shareInput.hidden = true;
    if (!link) {
      report(t('请先添加要复制的城市。', 'Add a city before sharing.'));
      return;
    }
    try {
      await navigator.clipboard.writeText(link);
      report(t('链接已复制。在另一台设备打开并确认导入。', 'Link copied. Open it on another device and confirm the import.'));
    } catch {
      shareInput.value = link;
      shareInput.hidden = false;
      shareInput.focus();
      shareInput.select();
      report(t('请复制下方链接，在另一台设备打开。', 'Copy the link below and open it on another device.'));
    }
  });

  function dismissImport() {
    importBox.hidden = true;
    imported = undefined;
    history.replaceState(history.state, '', location.pathname + location.search);
  }
  function offerImport() {
    try {
      imported = sharedWeatherPlaces(location.hash);
      importBox.hidden = !imported;
      if (!imported) return;
      panel.open = true;
      importBox.querySelector('[data-weather-import-names]').textContent = imported.map(({ name }) => name).join(t('、', ', '));
    } catch {
      imported = undefined;
      importBox.hidden = true;
      panel.open = true;
      report(t('这个地点链接无效。', 'This weather locations link is invalid.'));
    }
  }
  importBox.querySelector('[data-weather-import-submit]').addEventListener('click', () => {
    if (!imported) return;
    places = [...new Map([...places, ...imported].map((place) => [place.id, place])).values()];
    dismissImport();
    commitPlaces();
    share.focus();
  });
  importBox.querySelector('[data-weather-import-cancel]').addEventListener('click', dismissImport);

  function closeSearch() {
    currentSearch?.abort();
    search.hidden = true;
    results.replaceChildren();
    replacing = null;
  }

  function openSearch(replace = null) {
    currentSearch?.abort();
    replacing = replace;
    label.textContent = replace ? t('更换地点', 'Change location') : t('搜索城市', 'Search cities');
    search.hidden = false;
    input.value = '';
    results.replaceChildren();
    report('');
    input.focus();
  }

  add.disabled = false;
  locate.disabled = false;
  add.addEventListener('click', () => openSearch());
  panel.querySelector('[data-cancel-search]').addEventListener('click', closeSearch);
  list.addEventListener('click', (event) => {
    const control = event.target.closest('button');
    if (!control) return;
    if (control.dataset.editPlace) openSearch(control.dataset.editPlace);
    if (control.dataset.removePlace) {
      if (replacing === control.dataset.removePlace) closeSearch();
      places = places.filter((place) => place.id !== control.dataset.removePlace);
      commitPlaces();
      add.focus();
    }
  });

  search.addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = input.value.trim();
    if (!name) return;
    currentSearch?.abort();
    const request = new AbortController();
    currentSearch = request;
    const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
    url.search = new URLSearchParams({ name, count: '8', language: t('zh', 'en') });
    results.replaceChildren();
    report(t('正在查找城市…', 'Searching for cities…'));
    try {
      const response = await fetch(url, { signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]) });
      if (!response.ok) throw new Error(`Geocoding status ${response.status}`);
      const { results: matches = [] } = await response.json();
      if (request.signal.aborted) return;
      report(matches.length ? '' : t('没有找到这个地点。', 'Location not found.'));
      for (const city of matches) {
        const suggestion = node('li');
        const region = [...new Set([city.admin1, city.country].filter((part) => part && part !== city.name))].join(' · ');
        const place = { id: String(city.id), name: city.name, region, latitude: city.latitude, longitude: city.longitude, timezone: city.timezone };
        const control = node('button', [place.name, region].filter(Boolean).join(' · '));
        control.type = 'button';
        control.addEventListener('click', () => {
          if (places.some((entry) => entry.id === place.id && entry.id !== replacing)) {
            report(t('这个地点已经添加。', 'This location is already added.'));
            return;
          }
          places = replacing ? places.map((entry) => entry.id === replacing ? place : entry) : [...places, place];
          closeSearch();
          commitPlaces();
          add.focus();
        });
        suggestion.append(control);
        results.append(suggestion);
      }
    } catch {
      if (!request.signal.aborted) report(t('城市搜索暂时不可用。', 'City search is temporarily unavailable.'));
    }
  });

  locate.addEventListener('click', () => {
    if (!navigator.geolocation) {
      report(t('这个浏览器暂不提供设备定位，可以搜索城市。', 'Geolocation is unavailable. You can search for a city.'));
      return;
    }
    locate.disabled = true;
    report(t('正在定位…', 'Finding your location…'));
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (!panel.isConnected) return;
      locate.disabled = false;
      const place = {
        id: 'device', name: t('当前位置', 'My location'),
        latitude: Math.round(coords.latitude * 100) / 100,
        longitude: Math.round(coords.longitude * 100) / 100,
      };
      places = places.some((entry) => entry.id === place.id)
        ? places.map((entry) => entry.id === place.id ? place : entry) : [...places, place];
      commitPlaces();
    }, () => {
      locate.disabled = false;
      report(t('未获取到当前位置，可以搜索城市。', 'Could not find your location. You can search for a city.'));
    }, { timeout: 8000, maximumAge: 300000 });
  });

  const clock = panel.querySelector('[data-device-clock]');
  const calendar = panel.querySelector('[data-device-date]');
  const timeStyle = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
  const clockFormat = new Intl.DateTimeFormat(t('zh-CN', 'en'), timeStyle);
  const cityFormats = new Map();
  const dateFormat = new Intl.DateTimeFormat(t('zh-CN', 'en'), { month: 'long', day: 'numeric', weekday: 'long' });
  function updateClock() {
    const now = new Date();
    const value = clockFormat.format(now);
    if (clock.textContent !== value) {
      clock.textContent = value;
      clock.dateTime = now.toISOString();
      calendar.textContent = `${t('设备时间', 'Device time')} · ${dateFormat.format(now)}`;
    }
    for (const time of list.querySelectorAll('[data-city-clock]')) {
      const timeZone = time.dataset.cityClock;
      try {
        if (!cityFormats.has(timeZone)) cityFormats.set(timeZone, new Intl.DateTimeFormat(t('zh-CN', 'en'), { ...timeStyle, timeZone }));
        time.textContent = cityFormats.get(timeZone).format(now);
        time.dateTime = now.toISOString();
      } catch {
        time.textContent = '';
      }
    }
  }

  panel.addEventListener('toggle', updateWeather);
  render();
  updateClock();
  updateWeather();
  return { updateClock, updateWeather, offerImport };
}

let latestPaused;
function mountLatest(panel) {
  const viewport = panel.querySelector('[data-latest-scroll]');
  const toggle = panel.querySelector('[data-latest-toggle]');
  if (!viewport || viewport.querySelectorAll('[data-latest-entry]').length < 2) return null;

  const items = [...viewport.querySelectorAll('[data-latest-entry]')];
  const paused = () => latestPaused ?? reducedMotion.matches;
  let manualUntil = Date.now() + 6000;
  const allowReading = () => { manualUntil = Date.now() + 12_000; };

  function syncButton() {
    toggle.textContent = paused() ? toggle.dataset.resumeLabel : toggle.dataset.pauseLabel;
  }
  toggle.hidden = false;
  syncButton();
  toggle.addEventListener('click', () => {
    latestPaused = !paused();
    manualUntil = Date.now() + 6000;
    syncButton();
  });
  viewport.addEventListener('wheel', allowReading, { passive: true });
  viewport.addEventListener('pointerdown', allowReading, { passive: true });
  panel.addEventListener('toggle', () => { manualUntil = Date.now() + 6000; });

  function advance() {
    if (paused() || !panel.open || document.hidden || viewport.matches(':hover')
        || viewport.contains(document.activeElement) || Date.now() < manualUntil) return;
    const bounds = viewport.getBoundingClientRect();
    const rail = panel.closest('.workspace-rail').getBoundingClientRect();
    if (bounds.bottom <= Math.max(0, rail.top) || bounds.top >= Math.min(innerHeight, rail.bottom)) return;
    const max = viewport.scrollHeight - viewport.clientHeight;
    if (max <= 1) return;
    if (viewport.scrollTop >= max - 1) {
      viewport.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    const next = items.find((item) => item.offsetTop > viewport.scrollTop + 2);
    viewport.scrollTo({ top: Math.min(next?.offsetTop ?? max, max),
      behavior: reducedMotion.matches ? 'instant' : 'smooth' });
  }

  return { advance, syncButton };
}

let weather;
let weatherPanel;
let refreshMemo;
let memoPanel;
let latest;
let latestPanel;
function mountWorkspace() {
  const nextMemoPanel = document.querySelector('[data-memo-panel]');
  if (nextMemoPanel && !ready.has(nextMemoPanel)) {
    ready.add(nextMemoPanel);
    nextMemoPanel.open = desktop.matches;
    memoPanel = nextMemoPanel;
    refreshMemo = mountMemo(memoPanel);
  }
  const nextLatestPanel = document.querySelector('[data-latest-panel]');
  if (nextLatestPanel && !ready.has(nextLatestPanel)) {
    ready.add(nextLatestPanel);
    nextLatestPanel.open = latestPanel?.open ?? desktop.matches;
    latestPanel = nextLatestPanel;
    latest = mountLatest(latestPanel);
  }
  const panel = document.querySelector('[data-weather-panel]');
  if (panel && !ready.has(panel)) {
    ready.add(panel);
    weatherPanel = panel;
    panel.open = desktop.matches;
    weather = mountWeather(panel);
  }
  if (panel) weather?.offerImport();
}

mountWorkspace();
document.addEventListener('astro:page-load', mountWorkspace);
window.addEventListener('hashchange', () => {
  if (weatherPanel?.isConnected) weather.offerImport();
});
reducedMotion.addEventListener('change', () => {
  if (latestPanel?.isConnected) latest?.syncButton();
});
window.addEventListener('storage', (event) => {
  if (memoPanel?.isConnected && event.key === MEMO_KEY) refreshMemo();
});
setInterval(() => {
  if (weatherPanel?.isConnected) weather.updateClock();
}, 5000);
setInterval(() => {
  if (weatherPanel?.isConnected) weather.updateWeather();
}, 60 * 1000);
setInterval(() => {
  if (latestPanel?.isConnected) latest?.advance();
}, 6500);
