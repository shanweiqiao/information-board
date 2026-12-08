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

export function bindEmailLogin(form, { initialize, url, base, t, message, signal }) {
  const input = form.querySelector('input[type=email]');
  const submit = form.querySelector('button[type=submit]');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = input.value.trim();
    if (!email || submit.disabled) return;
    submit.disabled = true;
    message(t('正在发送登录链接…', 'Sending a sign-in link…'));
    try {
      const client = await initialize();
      if (signal.aborted) return;
      localStorage.setItem(sessionKey(url) + ':return', returnPath(base, location.pathname));
      const { error } = await client.auth.signInWithOtp({
        email,
        options: {
          shouldCreateUser: false,
          emailRedirectTo: new URL(confirmationPath(base), location.origin).href,
        },
      });
      if (error && error.code !== 'signup_disabled'
          && error.code !== 'user_not_found') throw error;
      input.value = '';
      message(t(
        '如果该邮箱已开通，请在原来的浏览器打开邮件里的登录链接。',
        'If this email has access, open the sign-in link from your inbox in this browser.',
      ));
    } catch {
      message(t('暂时无法发送链接，请检查邮箱或稍后重试。', 'Could not send a link. Check the email or try again shortly.'));
    } finally {
      submit.disabled = false;
    }
  }, { signal });
  submit.disabled = false;
}
