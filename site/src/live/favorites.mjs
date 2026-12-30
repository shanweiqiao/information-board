import { personalValue, requireAccount, savePersonal, watchPersonal } from '../utils/personal.mjs';
import { favorites as KEY } from '../utils/personal-state.mjs';
const DEFAULT_FOLDER = 'default';
const NEW_FOLDER = 'new';
const english = () => document.documentElement.lang.startsWith('en');
const t = (zh, en) => english() ? en : zh;
const mounted = new WeakSet();

function safeItem(value) {
  if (!value || typeof value.url !== 'string' || typeof value.title !== 'string' || !value.title.trim()) return null;
  try {
    const url = new URL(value.url);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    // V2EX identifies the selected reply by its fragment, not just the topic URL.
    if (!(url.hostname === 'www.v2ex.com' && /^\/t\/\d+$/.test(url.pathname) && /^#r_\d+$/.test(url.hash))) {
      url.hash = '';
    }
    return {
      url: url.href,
      title: value.title.slice(0, 750),
      source: typeof value.source === 'string' ? value.source.slice(0, 160) : '',
      date: typeof value.date === 'string' ? value.date.slice(0, 48) : '',
      summary: typeof value.summary === 'string' ? value.summary.slice(0, 1100) : '',
    };
  } catch {
    return null;
  }
}

function getState() {
  try {
    const data = personalValue(KEY);
    if (Array.isArray(data?.folders) && Array.isArray(data?.items)) {
      const folders = data.folders.filter((folder) => typeof folder?.id === 'string' && typeof folder?.name === 'string');
      const items = data.items.flatMap((item) => {
        const details = safeItem(item);
        return details ? [{ ...details, folder: item.folder, savedAt: item.savedAt }] : [];
      });
      return { folders, items };
    }
  } catch {
    // Unavailable storage will be reported when the visitor tries to save.
  }
  return { folders: [], items: [] };
}

function save(state) {
  return savePersonal(KEY, state);
}

function make(tag, text = '', className = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = className;
  return element;
}

function itemOf(button) {
  try { return safeItem(JSON.parse(button.dataset.favorite)); } catch { return null; }
}

function updateButton(button, urls) {
  const item = itemOf(button);
  if (!item) return;
  const saved = urls.has(item.url);
  const label = saved ? t('取消收藏', 'Remove favorite') : t('收藏', 'Save');
  button.hidden = false;
  if (button.textContent !== label) button.textContent = label;
  button.setAttribute('aria-pressed', String(saved));
}

export function favoriteButton(item) {
  const button = make('button', '', 'favorite-button');
  button.type = 'button';
  button.dataset.favorite = JSON.stringify(item);
  updateButton(button, new Set(getState().items.map((entry) => entry.url)));
  return button;
}

function defaultName() {
  return t('默认收藏夹', 'Default folder');
}

function options(folders) {
  return [
    new Option(defaultName(), DEFAULT_FOLDER),
    ...folders.map(({ id, name }) => new Option(name, id)),
  ];
}

function report(message) {
  const status = document.querySelector('[data-favorite-status]');
  if (status) status.textContent = message;
}

function renderPage(page, state) {
  const filter = page.querySelector('[data-favorites-filter]');
  const list = page.querySelector('[data-favorites-list]');
  const folderNames = new Map(state.folders.map(({ id, name }) => [id, name]));
  const selection = filter.value;
  filter.replaceChildren(new Option(t('全部收藏', 'All favorites'), 'all'), ...options(state.folders));
  filter.value = [...filter.options].some((option) => option.value === selection) ? selection : 'all';
  const items = state.items.filter((item) => filter.value === 'all' || item.folder === filter.value);
  const savedUrls = new Set(items.map((item) => item.url));
  list.replaceChildren(...items.map((item) => {
    const row = make('li');
    const date = /^\d{4}-\d{2}-\d{2}/.exec(item.date)?.[0];
    row.append(make('p', [folderNames.get(item.folder) ?? defaultName(), item.source, date].filter(Boolean).join(' · '), 'saved-meta'));
    const link = make('a', item.title);
    link.href = item.url;
    const button = make('button', '', 'favorite-button');
    button.type = 'button';
    button.dataset.favorite = JSON.stringify(item);
    updateButton(button, savedUrls);
    row.append(link, button);
    if (item.summary) row.append(make('p', item.summary, 'saved-summary'));
    return row;
  }));
  page.querySelector('[data-favorites-empty]').hidden = items.length > 0;
}

function refresh(root = document) {
  const state = getState();
  const savedUrls = new Set(state.items.map((item) => item.url));
  for (const button of root.querySelectorAll('[data-favorite]')) updateButton(button, savedUrls);
  const page = document.querySelector('[data-favorites-page]');
  if (page) renderPage(page, state);
}

function openDialog(dialog, item, opener) {
  const form = dialog.querySelector('[data-favorite-form]');
  const select = form.elements.folder;
  const name = form.elements.name;
  const error = dialog.querySelector('[data-favorite-error]');
  const state = getState();
  select.replaceChildren(...options(state.folders), new Option(t('新建收藏夹', 'New folder'), NEW_FOLDER));
  dialog.querySelector('[data-favorite-preview]').textContent = item.title;
  name.value = '';
  error.hidden = true;
  function choose() {
    const creating = select.value === NEW_FOLDER;
    name.closest('label').hidden = !creating;
    name.required = creating;
    if (creating) name.focus();
  }
  select.onchange = choose;
  choose();
  dialog.querySelector('[data-favorite-close]').onclick = () => dialog.close();
  dialog.onclose = () => { if (opener.isConnected) opener.focus(); };
  form.onsubmit = (event) => {
    event.preventDefault();
    const next = getState();
    let folder = select.value;
    if (folder === NEW_FOLDER) {
      const label = name.value.trim();
      if (!label) { name.focus(); return; }
      const existing = next.folders.find((entry) => entry.name.toLowerCase() === label.toLowerCase());
      folder = existing?.id ?? crypto.randomUUID();
      if (!existing) next.folders.push({ id: folder, name: label });
    }
    if (!next.items.some((entry) => entry.url === item.url)) {
      next.items.unshift({ ...item, folder, savedAt: new Date().toISOString() });
    }
    if (save(next)) {
      dialog.close();
      report(t('已加入收藏，进度见账号同步状态。', 'Added. Check account sync status for progress.'));
    } else {
      error.hidden = false;
      error.textContent = t('未能保存收藏。', 'The browser could not save this favorite.');
    }
  };
  dialog.showModal();
}

document.addEventListener('click', (event) => {
  const button = event.target.closest?.('[data-favorite]');
  if (!button || !requireAccount()) return;
  const item = itemOf(button);
  if (!item) return;
  if (!item.summary) {
    const row = button.closest('li');
    const points = row?.querySelector('[data-reading-points]');
    const summary = row?.querySelector('[data-overseas-summary], :scope[data-id] > p')?.textContent
      || (points?.matches('ul') ? [...points.children].map(node => node.textContent).join(' ') : points?.textContent);
    item.summary = summary?.trim().slice(0, 1100) ?? '';
  }
  const state = getState();
  const index = state.items.findIndex(({ url }) => url === item.url);
  if (index !== -1) {
    state.items.splice(index, 1);
    report(save(state) ? t('已取消收藏。', 'Favorite removed.') : t('未能更新收藏。', 'The browser could not update favorites.'));
    return;
  }
  const dialog = document.querySelector('[data-favorite-dialog]');
  if (dialog && !dialog.open) openDialog(dialog, item, button);
});

function showSync() {
  const target = document.querySelector('[data-favorites-sync]');
  const status = document.querySelector('[data-memo-status]');
  if (target && status) target.textContent = status.textContent;
}

function mount() {
  showSync();
  if (!mounted.has(document.body)) {
    mounted.add(document.body);
    watchPersonal(document.body, KEY, () => refresh());
  }
  const page = document.querySelector('[data-favorites-page]');
  if (page && !mounted.has(page)) {
    mounted.add(page);
    page.querySelector('[data-favorites-filter]').addEventListener('change', () => renderPage(page, getState()));
  }
  refresh();
}
document.addEventListener('board:sync-status', showSync);
document.addEventListener('board:rows', event => refresh(event.detail));
document.addEventListener('astro:page-load', mount);
mount();
