const MEMO_KEY = 'information-board:memo:v1';
const WEATHER_KEY = 'information-board:weather-places:v1';
const weatherLifetime = 15 * 60 * 1000;
const desktop = matchMedia('(min-width: 72rem)');
const ready = new WeakSet();
const forecasts = new Map();
const defaultPlaces = [
  { id: '2034937', name: '沈阳', region: '辽宁', latitude: 41.79222, longitude: 123.43278, timezone: 'Asia/Shanghai' },
];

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

function mountMemo(panel) {
  const form = panel.querySelector('[data-memo-form]');
  const textarea = form.querySelector('textarea');
  const status = form.querySelector('[data-memo-status]');
  textarea.value = readLocal(MEMO_KEY) ?? '';
  textarea.disabled = false;
  form.querySelector('button').disabled = false;
  function save() {
    const saved = saveLocal(MEMO_KEY, textarea.value);
    status.textContent = saved ? '已保存在当前浏览器' : '浏览器未能保存备忘录';
    return saved;
  }
  textarea.addEventListener('input', save);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    save();
  });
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
  if (code === 0) return '晴';
  if (code === 1 || code === 2) return '局部多云';
  if (code === 3) return '阴';
  if (code === 45 || code === 48) return '雾';
  if (code >= 51 && code <= 57) return '毛毛雨';
  if (code >= 61 && code <= 67) return '雨';
  if (code >= 71 && code <= 77) return '雪';
  if (code >= 80 && code <= 82) return '阵雨';
  if (code === 85 || code === 86) return '阵雪';
  if (code >= 95 && code <= 99) return '雷阵雨';
  return '天气状况未知';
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
      header.append(node('span', place.region ? `${place.name} · ${place.region}` : place.name), node('span', forecast ? `${Math.round(forecast.temperature_2m)}°C` : '—', 'weather-temperature'));
      const description = forecast
        ? `${weatherText(forecast.weather_code)}，体感 ${Math.round(forecast.apparent_temperature)}°C`
        : weatherFailed ? '天气暂不可用' : '等待更新';
      const detail = node('div', '', 'weather-line');
      detail.append(node('span', description));
      const timezone = cached?.timezone ?? place.timezone;
      if (timezone) {
        const time = node('time');
        time.dataset.cityClock = timezone;
        time.setAttribute('aria-label', `${place.name}当地时间`);
        detail.append(time);
      }
      const actions = node('div', '', 'place-actions');
      actions.append(
        button('更换', `更换地点 ${place.name}`, 'editPlace', place.id),
        button('移除', `移除地点 ${place.name}`, 'removePlace', place.id),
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
    report(saved ? '' : '地点修改仅保留在本页，浏览器未能保存。');
    render();
    updateWeather();
  }

  function closeSearch() {
    currentSearch?.abort();
    search.hidden = true;
    results.replaceChildren();
    replacing = null;
  }

  function openSearch(replace = null) {
    currentSearch?.abort();
    replacing = replace;
    label.textContent = replace ? `更换地点 ${places.find((place) => place.id === replace)?.name ?? ''}` : '搜索城市';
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
    url.search = new URLSearchParams({ name, count: '8', language: 'zh' });
    results.replaceChildren();
    report('正在查找城市…');
    try {
      const response = await fetch(url, { signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]) });
      if (!response.ok) throw new Error(`Geocoding status ${response.status}`);
      const { results: matches = [] } = await response.json();
      if (request.signal.aborted) return;
      report(matches.length ? '' : '没有找到这个地点。');
      for (const city of matches) {
        const suggestion = node('li');
        const region = [...new Set([city.admin1, city.country].filter((part) => part && part !== city.name))].join(' · ');
        const place = { id: String(city.id), name: city.name, region, latitude: city.latitude, longitude: city.longitude, timezone: city.timezone };
        const control = node('button', [place.name, region].filter(Boolean).join(' · '));
        control.type = 'button';
        control.addEventListener('click', () => {
          if (places.some((entry) => entry.id === place.id && entry.id !== replacing)) {
            report('这个地点已经添加。');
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
      if (!request.signal.aborted) report('城市搜索暂时不可用。');
    }
  });

  locate.addEventListener('click', () => {
    if (!navigator.geolocation) {
      report('这个浏览器暂不提供设备定位，可以搜索城市。');
      return;
    }
    locate.disabled = true;
    report('正在定位…');
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (!panel.isConnected) return;
      locate.disabled = false;
      const place = {
        id: 'device', name: '当前位置',
        latitude: Math.round(coords.latitude * 100) / 100,
        longitude: Math.round(coords.longitude * 100) / 100,
      };
      places = places.some((entry) => entry.id === place.id)
        ? places.map((entry) => entry.id === place.id ? place : entry) : [...places, place];
      commitPlaces();
    }, () => {
      locate.disabled = false;
      report('未获取到当前位置，可以搜索城市。');
    }, { timeout: 8000, maximumAge: 300000 });
  });

  const clock = panel.querySelector('[data-device-clock]');
  const calendar = panel.querySelector('[data-device-date]');
  const timeStyle = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
  const clockFormat = new Intl.DateTimeFormat('zh-CN', timeStyle);
  const cityFormats = new Map();
  const dateFormat = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' });
  function updateClock() {
    const now = new Date();
    const value = clockFormat.format(now);
    if (clock.textContent !== value) {
      clock.textContent = value;
      clock.dateTime = now.toISOString();
      calendar.textContent = `设备时间 · ${dateFormat.format(now)}`;
    }
    for (const time of list.querySelectorAll('[data-city-clock]')) {
      const timeZone = time.dataset.cityClock;
      try {
        if (!cityFormats.has(timeZone)) cityFormats.set(timeZone, new Intl.DateTimeFormat('zh-CN', { ...timeStyle, timeZone }));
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
  return { updateClock, updateWeather };
}

let weather;
let weatherPanel;
function mountWorkspace() {
  const memoPanel = document.querySelector('[data-memo-panel]');
  if (memoPanel && !ready.has(memoPanel)) {
    ready.add(memoPanel);
    memoPanel.open = desktop.matches;
    mountMemo(memoPanel);
  }
  const panel = document.querySelector('[data-weather-panel]');
  if (panel && !ready.has(panel)) {
    ready.add(panel);
    weatherPanel = panel;
    panel.open = desktop.matches;
    weather = mountWeather(panel);
  }
}

mountWorkspace();
document.addEventListener('astro:page-load', mountWorkspace);
setInterval(() => {
  if (weatherPanel?.isConnected) weather.updateClock();
}, 5000);
setInterval(() => {
  if (weatherPanel?.isConnected) weather.updateWeather();
}, 60 * 1000);
