import { t } from './language.mjs';

const pending = new WeakMap();

export function loadPart(target) {
  if (!target?.dataset.part) return Promise.resolve(true);
  if (pending.has(target)) return pending.get(target);
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  status.className = 'muted';
  status.textContent = t('加载中…', 'Loading…');
  if (target.matches('details')) target.append(status);
  else target.after(status);
  target.setAttribute('aria-busy', 'true');

  async function load() {
    const path = target.dataset.part;
    try {
      const url = new URL(path, location.origin);
      if (url.origin !== location.origin || !/\/data\/parts\/[a-z]+-[a-f0-9]{16}\.json$/.test(url.pathname)) throw Error();
      const response = await fetch(url, { mode: 'same-origin', redirect: 'error' });
      if (!response.ok) throw Error();
      const { html } = await response.json();
      if (!target.isConnected || !html || typeof html !== 'string') throw Error();
      target.insertAdjacentHTML('beforeend', html);
      delete target.dataset.part;
      if (target.querySelector('[data-favorite]')) {
        document.dispatchEvent(new CustomEvent('board:rows', { detail: target }));
      }
      return true;
    } catch {
      return false;
    } finally {
      target.removeAttribute('aria-busy');
      status.remove();
      pending.delete(target);
    }
  }
  const request = load();
  pending.set(target, request);
  return request;
}

export function loadWithRetry(target, ready) {
  if (!target?.dataset.part) return ready();
  const attempt = async () => {
    if (await loadPart(target)) return ready();
    if (!target.isConnected || target.hasAttribute('data-retry')) return;
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'more';
    retry.textContent = t('加载失败，点击重试', 'Loading failed. Retry');
    target.dataset.retry = '';
    if (target.matches('details')) target.append(retry);
    else target.after(retry);
    retry.onclick = () => {
      retry.remove();
      delete target.dataset.retry;
      attempt();
    };
  };
  if (!target.hasAttribute('data-retry')) void attempt();
}

export function whenNear(element, start, eager = false) {
  if (!element) return;
  if (eager || !('IntersectionObserver' in window)) return start();
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(e => e.isIntersecting)) return;
    observer.disconnect();
    start();
  }, { rootMargin: '650px 0px' });
  observer.observe(element);
  document.addEventListener('astro:before-swap', () => observer.disconnect(), { once: true });
}
