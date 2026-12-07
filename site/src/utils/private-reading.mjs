let mounted;
let dispose;

async function download(client, name) {
  const { data, error } = await client.from('information_board_reading').select('payload')
    .eq('name', name).single();
  if (error) throw error;
  return data.payload;
}

function mount(latest, reading) {
  const controller = new AbortController();
  const { signal } = controller;
  const { url, key, language, base } = latest.dataset;
  const namespace = 'information-board:memo-sync:' + new URL(url).hostname;
  const authKey = namespace + ':session';
  const t = (zh, en) => language === 'en' ? en : zh;
  const link = latest.querySelector('[data-reading-link]');
  const access = reading?.querySelector('[data-reading-access]');
  const content = reading?.querySelector('[data-reading-content]');
  const status = reading?.querySelector('[data-reading-status]');
  const form = reading?.querySelector('[data-reading-login]');
  const submit = form?.querySelector('button');
  const logout = reading?.querySelector('[data-reading-logout]');
  let initializePromise;
  let auth;
  let owner;
  let citationUrl;

  function message(text) {
    if (!status) return;
    status.textContent = text;
    status.hidden = !text;
  }

  function clear() {
    latest.replaceChildren(link);
    content?.replaceChildren();
    if (citationUrl) URL.revokeObjectURL(citationUrl);
    citationUrl = undefined;
  }

  function insert(parent, payload) {
    const fragment = document.createElement('template');
    fragment.innerHTML = payload.html;
    const style = document.createElement('style');
    style.textContent = payload.css;
    parent.replaceChildren(style, fragment.content);
  }

  async function renderSession(client, session) {
    const current = session?.user?.id || null;
    if (signal.aborted || current === owner) return;
    owner = current;
    clear();
    if (access) access.hidden = !!owner;
    if (logout) logout.hidden = !owner;
    message(owner ? t('正在加载阅读内容…', 'Loading your reading list…') : '');
    if (!current) return;
    document.dispatchEvent(new Event('board:session'));
    const currentSession = () => !signal.aborted && owner === current;
    const latestRequest = download(client, `latest-${language}`).then((payload) => {
      if (!currentSession()) return;
      insert(latest, payload);
      document.dispatchEvent(new Event('board:private-content'));
    }).catch(() => {});
    if (content) {
      try {
        const payload = await download(client, `reading-${language}`);
        if (!currentSession()) return;
        insert(content, payload);
        const index = content.querySelector('[data-citation-index]');
        if (index && payload.citations) {
          citationUrl = URL.createObjectURL(new Blob([JSON.stringify(payload.citations)], { type: 'application/json' }));
          index.dataset.citationIndex = citationUrl;
        }
        await import(/* @vite-ignore */ `${base}/live/reader.mjs?v=20`);
        if (!currentSession()) return;
        document.dispatchEvent(new Event('board:private-content'));
        message('');
      } catch {
        if (currentSession()) message(t('暂时无法加载阅读内容。请稍后刷新页面。', 'Reading is unavailable. Refresh the page to try again.'));
      }
    }
    await latestRequest;
  }

  function initialize() {
    initializePromise ??= import('./memo-cloud.mjs').then(({ connectMemos }) => {
      if (signal.aborted) return;
      const client = connectMemos(url, key, authKey);
      auth = client.auth.onAuthStateChange((_, session) => {
        setTimeout(() => void renderSession(client, session), 0);
      }).data.subscription;
      return client;
    }).catch((error) => {
      initializePromise = undefined;
      throw error;
    });
    return initializePromise;
  }

  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    submit.disabled = true;
    const email = form.querySelector('input[type=email]').value.trim();
    const input = form.querySelector('input[type=password]');
    const password = input.value;
    input.value = '';
    message(t('正在登录…', 'Signing in…'));
    try {
      const client = await initialize();
      const { error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
    } catch {
      message(t('登录失败，请检查账号或网络。', 'Sign-in failed. Check your account and connection.'));
    } finally {
      submit.disabled = false;
    }
  }, { signal });
  logout?.addEventListener('click', async () => {
    try {
      const client = await initialize();
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
    } catch {
      message(t('暂时无法退出登录。', 'Could not sign out.'));
    }
  }, { signal });
  if (submit) submit.disabled = false;
  try {
    if (localStorage.getItem(authKey)) void initialize().catch(() => {
      message(t('暂时无法打开阅读内容。', 'Reading is unavailable.'));
    });
  } catch {
    // The sign-in form can still report browser storage errors.
  }
  window.addEventListener('storage', (event) => {
    if (event.key === authKey && event.newValue) void initialize().catch(() => {});
  }, { signal });
  document.addEventListener('board:session', () => void initialize().catch(() => {}), { signal });

  return () => {
    controller.abort();
    auth?.unsubscribe();
    clear();
  };
}

function mountCurrent() {
  const latest = document.querySelector('[data-private-latest]');
  const reading = document.querySelector('[data-private-reading]');
  if (latest === mounted) return;
  dispose?.();
  mounted = latest;
  if (latest?.dataset.url && latest.dataset.key) dispose = mount(latest, reading);
}

mountCurrent();
document.addEventListener('astro:page-load', mountCurrent);
