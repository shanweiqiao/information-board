import { theme } from './personal-state.mjs';

let profile = {};
let writer;
let activeOwner;

export const hasAccount = () => !!writer;

export function requireAccount() {
  if (writer) return true;
  const settings = document.querySelector('[data-memo-sync]');
  if (settings) {
    settings.closest('[data-memo-panel]').open = true;
    settings.open = true;
    settings.querySelector('input').focus();
    settings.scrollIntoView({ block: 'center' });
  }
  return false;
}

export const personalValue = key => profile[key];
export const personalEntries = prefix => Object.entries(profile).filter(([key]) => key.startsWith(prefix));

export function savePersonal(key, value) {
  if (!requireAccount()) return false;
  try {
    writer(key, profile[key] ?? null, value);
    return true;
  } catch {
    document.dispatchEvent(new Event('board:save-error'));
    return false;
  }
}

export function watchPersonal(element, prefix, render) {
  element.dataset.profileView = '';
  element.addEventListener('board:profile', ({ detail }) => {
    if (detail.reset || detail.keys.some(key => key.startsWith(prefix))) render(detail.reset);
  });
}

export function setProfile(owner, values = {}, save) {
  const reset = activeOwner !== owner;
  activeOwner = owner;
  writer = save;
  const keys = [...new Set([...Object.keys(profile), ...Object.keys(values)])]
    .filter(key => JSON.stringify(profile[key]) !== JSON.stringify(values[key]));
  profile = values;
  if (!reset && !keys.length) return;
  if (reset) {
    for (const dialog of document.querySelectorAll('[data-video-editor], [data-favorite-dialog], [data-topic-dialog]')) {
      if (dialog.open) dialog.close();
      dialog.querySelector('form')?.reset();
      for (const field of dialog.querySelectorAll('[data-favorite-preview], [data-credit-preview], [data-credit-status], [data-credit-id]')) {
        field.textContent = '';
      }
      dialog.querySelector('[data-favorite-folders]')?.replaceChildren();
    }
  }
  if (reset || keys.includes(theme)) {
    document.dispatchEvent(new CustomEvent('board:theme', { detail: profile[theme] }));
  }
  for (const view of document.querySelectorAll('[data-profile-view]')) {
    view.dispatchEvent(new CustomEvent('board:profile', { detail: { reset, keys } }));
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('board:save-theme', event => {
    if (writer) savePersonal(theme, event.detail);
  });
}
