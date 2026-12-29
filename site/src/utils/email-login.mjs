export function sessionKey(url) {
  return 'information-board:memo-sync:' + new URL(url).hostname + ':session';
}

export function confirmationPath(base) {
  return `${base}/auth/confirm/`;
}

export function returnPath(base, value) {
  try {
    const target = new URL(value ?? "", location.origin);
    if (target.origin === location.origin && target.pathname.startsWith(`${base}/`)
        && !target.pathname.startsWith('//')
        && target.pathname !== confirmationPath(base)) return target.pathname;
  } catch {}
  return `${base}/reading/`;
}

// Do not expose raw auth responses: they can include the submitted address.
// Keep the same response for unknown addresses and disabled registrations.
export function loginProblem(error, t, stage = 'send') {
  const { code, status, name } = error ?? {};
  const reason = String(error?.message ?? '');
  const wait = /after (\d+) seconds?/i.exec(reason);
  const seconds = wait ? Math.max(1, Math.min(3600, Number(wait[1]))) : 0;
  const problem = (label, zh, en, retry = 0) => ({ text: t(zh, en) + ' (' + label + ')', retry });

  if (name === 'SecurityError' || name === 'QuotaExceededError' || stage === 'storage') {
    return problem('storage', '浏览器无法保存登录凭据。请允许本站使用网站数据，并检查可用空间。',
      'Allow site storage and check available space before signing in.');
  }
  if (stage === 'load') {
    return problem('load', '登录组件加载失败，请刷新页面后重试。', 'Sign-in failed to load. Refresh the page and try again.');
  }
  if (code === 'email_address_not_authorized' || /email address not authorized/i.test(reason)) {
    return problem('email_address_not_authorized',
      '默认邮件服务只能发给 Supabase 项目团队成员。请用团队邮箱，或由项目管理员配置 SMTP。',
      'The default email service only sends to project team members. Use a team address or configure custom SMTP.');
  }
  if (code === 'email_address_invalid') {
    return problem(code, '服务不接受该邮箱地址，请检查拼写。', 'This email address is not accepted. Check the spelling.');
  }
  if (code === 'otp_disabled' || code === 'email_provider_disabled') {
    return problem(code, '项目未启用邮箱登录链接，请检查 Supabase 的邮箱登录设置。',
      'Email links are disabled. Check the Supabase email sign-in settings.');
  }
  if (code === 'over_email_send_rate_limit' || /email rate limit exceeded/i.test(reason)) {
    if (seconds) return problem('over_email_send_rate_limit', '请求间隔太短，请先查看收件箱，倒计时结束后可再试。',
      'Check your inbox first. Wait for the timer before requesting another link.', seconds);
    return problem('over_email_send_rate_limit', '已达发信限额。请先查看收件箱和垃圾邮件。使用默认邮件服务时，建议一小时后再试。',
      'Email limit reached. Check your inbox and spam. With the default mailer, try again in an hour.', 60);
  }
  if (status === 429 || code === 'over_request_rate_limit') {
    return problem('429', '请求过于频繁，请稍后再试。', 'Too many requests. Please wait before trying again.', seconds || 60);
  }
  if (status === 0 || name === 'TypeError' || name === 'AbortError' || name === 'TimeoutError') {
    return problem('network', '连接登录服务失败，请检查网络或切换网络后重试。',
      'Could not reach the sign-in service. Check your connection or try a different network.');
  }
  if (status === 401 || status === 403) {
    return problem(status, '登录服务拒绝了请求，请检查项目配置和网络访问限制。',
      'The sign-in service refused the request. Check project settings and network restrictions.');
  }
  if (status >= 500 && status <= 599) {
    return problem(status, '登录服务暂时出错。请稍后重试，若持续失败请检查 Supabase 的 Auth 日志和发信服务。',
      'Sign-in service error. Retry later. If it persists, check Supabase Auth logs and email delivery settings.');
  }
  return problem(Number.isInteger(status) ? status : 'auth',
    '登录请求失败。请检查连接，若持续失败请查看 Supabase 的 Auth 日志。',
    'Sign-in request failed. Check connectivity and the Supabase Auth logs.');
}

export function bindEmailLogin(form, { initialize, url, base, t, message, signal }) {
  const input = form.querySelector('input[type=email]');
  const submit = form.querySelector('button[type=submit]');
  const check = form.querySelector('[data-login-check]');
  const result = form.querySelector('[data-login-check-result]');
  const initialLabel = submit.textContent;
  const key = sessionKey(url);
  const cooldownKey = key + ':resend-after';
  let sending = false;
  let timer;
  let until = 0;

  function render() {
    clearTimeout(timer);
    if (signal.aborted) return;
    const remaining = Math.ceil((until - Date.now()) / 1000);
    submit.disabled = sending || remaining > 0;
    submit.textContent = remaining > 0 ? t('重新发送', 'Resend') + ' (' + remaining + 's)' : initialLabel;
    if (remaining > 0) timer = setTimeout(render, 1000);
  }

  function restoreCooldown() {
    try {
      const saved = Number(localStorage.getItem(cooldownKey));
      if (saved > Date.now() && saved <= Date.now() + 3600000) until = Math.max(until, saved);
    } catch { /* Show storage errors when checking or submitting the form. */ }
    render();
  }

  function cooldown(seconds) {
    until = Date.now() + seconds * 1000;
    try { localStorage.setItem(cooldownKey, String(until)); } catch { /* Preserve the in-page timer. */ }
  }
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  window.addEventListener('storage', event => {
    if (event.key === cooldownKey) restoreCooldown();
  }, { signal });
  restoreCooldown();

  // Test this browser's actual connection without sending an email or an address.
  check.addEventListener('click', async () => {
    check.disabled = true;
    result.textContent = t('正在检查连接…', 'Checking connection…');
    let stage = 'storage';
    const request = new AbortController();
    const abort = () => request.abort();
    const timeout = setTimeout(abort, 10000);
    signal.addEventListener('abort', abort, { once: true });
    try {
      localStorage.setItem(key + ':probe', '1');
      localStorage.removeItem(key + ':probe');
      stage = 'load';
      await initialize();
      if (signal.aborted) return;
      stage = 'connect';
      const response = await fetch(new URL('/auth/v1/settings', url), {
        headers: { apikey: form.closest('[data-memo-sync]').dataset.key },
        cache: 'no-store', credentials: 'omit', redirect: 'error', signal: request.signal,
      });
      if (!response.ok) throw { status: response.status };
      const settings = await response.json();
      result.textContent = settings.external?.email
        ? t('连接和网站存储正常，邮箱登录已开启。此次检查不发邮件。', 'Connected. Storage works and email sign-in is enabled. No email sent.')
        : t('已连接，但邮箱登录未开启。', 'Connected, but email sign-in is disabled.');
    } catch (error) {
      if (!signal.aborted) result.textContent = loginProblem(error, t, stage).text;
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      check.disabled = false;
    }
  }, { signal });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const email = input.value.trim();
    restoreCooldown();
    if (!email || submit.disabled) return;
    sending = true;
    render();
    result.textContent = '';
    message(t('正在发送登录链接…', 'Sending a sign-in link…'));
    let stage = 'load';
    try {
      const client = await initialize();
      if (signal.aborted) return;
      stage = 'storage';
      localStorage.setItem(key + ':return', returnPath(base, location.pathname));
      stage = 'send';
      const { error } = await client.auth.signInWithOtp({
        email,
        options: {
          shouldCreateUser: false,
          emailRedirectTo: new URL(confirmationPath(base), location.origin).href,
        },
      });
      if (error && error.code !== 'signup_disabled' && error.code !== 'user_not_found') throw error;
      cooldown(60);
      input.value = '';
      message(t(
        '若邮箱已开通，请查看收件箱和垃圾邮件，在此浏览器里打开最新的登录链接。',
        'If your email has access, check your inbox and spam. Open the latest link in this browser.',
      ));
    } catch (error) {
      if (signal.aborted) return;
      const problem = loginProblem(error, t, stage);
      if (problem.retry) cooldown(problem.retry);
      message(problem.text);
    } finally {
      sending = false;
      render();
    }
  }, { signal });
}
