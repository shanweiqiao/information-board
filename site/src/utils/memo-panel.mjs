import { localMemoKey, localMemos, priorities } from './memo-state.mjs';

let currentPanel;
let disposePanel;
let clientPromise;

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function mount(panel) {
  const t = (zh, en) => document.documentElement.lang.startsWith('en') ? en : zh;
  const label = { high: t('高优先级', 'High priority'), normal: t('普通', 'Normal'), low: t('低优先级', 'Low priority') };
  const list = panel.querySelector('[data-memo-list]');
  const add = panel.querySelector('[data-add-memo]');
  const form = panel.querySelector('[data-memo-form]');
  const remove = form.querySelector('[data-remove-memo]');
  const status = panel.querySelector('[data-memo-status]');
  const { text, priority, deadline } = form.elements;
  const settings = panel.querySelector('[data-memo-sync]');
  const login = settings?.querySelector('[data-memo-login]');
  const account = settings?.querySelector('[data-memo-account]');
  const feedback = settings?.querySelector('[data-memo-sync-feedback]');
  const controller = new AbortController();
  const signal = controller.signal;
  const namespace = settings && 'information-board:memo-sync:' + new URL(settings.dataset.url).hostname;
  const authKey = namespace ? namespace + ':session' : '';
  let notes = localMemos();
  let editing = null;
  let cloud;
  let user;
  let authSubscription;

  function render() {
    const date = new Date();
    const today = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map((part) => String(part).padStart(2, '0')).join('-');
    const ordered = [...notes].sort((a, b) => priorities.indexOf(a.priority) - priorities.indexOf(b.priority)
      || (a.deadline || '9999').localeCompare(b.deadline || '9999'));
    list.replaceChildren(...ordered.map((note) => {
      const row = node('li');
      const control = node('button', '', 'memo-entry');
      control.type = 'button';
      control.dataset.memoId = note.id;
      control.dataset.priority = note.priority;
      control.append(node('span', note.text, 'memo-entry-content'));
      const details = node('span', '', 'memo-meta');
      details.append(node('span', label[note.priority], 'memo-priority'));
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
    editing = note ?? null;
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

  function close(focus = true) {
    const prior = editing?.id;
    form.hidden = true;
    add.hidden = false;
    editing = null;
    if (!focus) return;
    const previousNote = [...list.querySelectorAll('[data-memo-id]')].find((entry) => entry.dataset.memoId === prior);
    (previousNote ?? add).focus();
  }

  function save(after) {
    try {
      if (user) {
        cloud.add(editing, after);
      } else {
        const current = localMemos();
        const next = after
          ? current.some((note) => note.id === after.id)
            ? current.map((note) => note.id === after.id ? after : note) : [...current, after]
          : current.filter((note) => note.id !== editing.id);
        localStorage.setItem(localMemoKey, JSON.stringify(next));
        notes = next;
        status.textContent = t('已保存在当前浏览器', 'Saved in this browser');
        render();
      }
      close();
    } catch {
      status.textContent = t('浏览器未能保存备忘录', 'The browser could not save your notes');
    }
  }

  add.disabled = false;
  add.addEventListener('click', () => open(), { signal });
  form.querySelector('[data-cancel-memo]').addEventListener('click', () => close(), { signal });
  list.addEventListener('click', (event) => {
    const control = event.target.closest('[data-memo-id]');
    if (control) open(notes.find((note) => note.id === control.dataset.memoId));
  }, { signal });
  remove.addEventListener('click', () => {
    if (editing && confirm(t('删除这条备忘？', 'Delete this note?'))) save(null);
  }, { signal });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!text.value.trim()) {
      text.focus();
      return;
    }
    save({ id: editing?.id ?? crypto.randomUUID(), text: text.value, priority: priority.value, deadline: deadline.value });
  }, { signal });
  window.addEventListener('storage', ({ key }) => {
    if (key !== localMemoKey || user) return;
    notes = localMemos();
    render();
  }, { signal });
  render();

  function report(memos, phase, conflict) {
    const messages = {
      connecting: t('正在连接备忘同步…', 'Connecting to note sync…'),
      syncing: t('正在同步…', 'Syncing…'),
      synced: conflict ? t('已同步，冲突的修改已分别保留', 'Synced. Conflicting edits were preserved.') : t('已同步', 'Synced'),
      offline: t('离线，恢复网络后自动同步', 'Offline. Changes will sync when connected.'),
      retry: t('同步暂不可用，本机修改已保留', 'Sync is unavailable. Local changes are saved.'),
    };
    notes = memos;
    status.textContent = messages[phase];
    render();
  }

  async function initialize() {
    if (!settings) return;
    clientPromise ??= import('./memo-cloud.mjs').then((module) => ({
      module, client: module.connectMemos(settings.dataset.url, settings.dataset.key, authKey),
    })).catch((error) => {
      clientPromise = undefined;
      throw error;
    });
    const { module, client } = await clientPromise;
    if (signal.aborted || authSubscription) return client;
    authSubscription = client.auth.onAuthStateChange((_, session) => {
      // Auth callbacks run with the client locked. Defer creating Realtime and REST requests.
      setTimeout(() => {
        const owner = session?.user?.id;
        if (signal.aborted || owner === user) return;
        cloud?.dispose();
        cloud = undefined;
        user = owner;
        if (!form.hidden) close(false);
        login.hidden = !!owner;
        account.hidden = !owner;
        feedback.textContent = '';
        if (owner) {
          document.dispatchEvent(new Event('board:session'));
          cloud = module.startMemoSync(client, namespace, owner, report);
        } else {
          notes = localMemos();
          status.textContent = t('保存在当前浏览器', 'Stored in this browser');
          render();
        }
      }, 0);
    }).data.subscription;
    return client;
  }

  if (settings) {
    const submit = login.querySelector('button[type="submit"]');
    const emailInput = login.querySelector('input[type="email"]');
    const passwordInput = login.querySelector('input[type="password"]');
    settings.addEventListener('toggle', () => {
      if (settings.open) initialize().catch(() => {
        feedback.textContent = t('暂时无法打开备忘同步', 'Note sync is unavailable.');
      });
    }, { signal });
    login.addEventListener('submit', async (event) => {
      event.preventDefault();
      const email = emailInput.value.trim();
      const password = passwordInput.value;
      passwordInput.value = '';
      submit.disabled = true;
      try {
        feedback.textContent = t('正在登录…', 'Signing in…');
        const client = await initialize();
        const { error } = await client.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } catch {
        feedback.textContent = t('登录失败，请检查账号、密码或网络', 'Sign-in failed. Check your credentials or connection.');
      } finally {
        submit.disabled = false;
      }
    }, { signal });
    submit.disabled = false;
    document.addEventListener('board:session', () => void initialize().catch(() => {}), { signal });
    account.querySelector('[data-memo-signout]').addEventListener('click', async () => {
      try {
        const client = await initialize();
        const { error } = await client.auth.signOut({ scope: 'local' });
        if (error) throw error;
      } catch {
        feedback.textContent = t('暂时无法退出登录', 'Could not sign out.');
      }
    }, { signal });
    try {
      if (localStorage.getItem(authKey)) void initialize().catch(() => {});
    } catch {
      // The local editor can still report storage errors without opening the sync client.
    }
  }

  return () => {
    controller.abort();
    authSubscription?.unsubscribe();
    cloud?.dispose();
  };
}

function mountCurrent() {
  const panel = document.querySelector('[data-memo-panel]');
  if (panel === currentPanel) return;
  disposePanel?.();
  currentPanel = panel;
  if (!panel) return;
  panel.open = matchMedia('(min-width: 72rem)').matches;
  disposePanel = mount(panel);
}

mountCurrent();
document.addEventListener('astro:page-load', mountCurrent);
