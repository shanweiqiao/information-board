import { t } from './language.mjs';

import { hasAccount, personalValue, requireAccount, savePersonal, watchPersonal } from '../utils/personal.mjs';
import { topics as STORAGE_KEY } from '../utils/personal-state.mjs';
const normalize = (text) => text.normalize('NFKC').trim().replace(/\s+/g, ' ');
export const fold = (text) => normalize(text.toLowerCase().replace(/[‐‑‒–—−_-]+/g, ' '));
const termKey = (text) => `custom:${fold(text)}`;

const arrayOrEmpty = (value) => Array.isArray(value) ? value : [];

export function initPaperTopics(section, onChange) {
  const controls = section.querySelector('[data-paper-topics]');
  const filters = controls.querySelector('[data-topic-filters]');
  const defaultGroup = filters.querySelector('[data-default-topics]');
  const customGroup = filters.querySelector('[data-custom-topics]');
  const openDialog = controls.querySelector('[data-manage-topics]');
  const dialog = section.querySelector('[data-topic-dialog]');
  const manager = dialog.querySelector('[data-topic-settings-list]');
  const form = dialog.querySelector('[data-paper-search]');
  const input = form.elements.namedItem('keyword');
  const feedback = dialog.querySelector('[data-topic-feedback]');
  const feedbackText = feedback.querySelector('[data-topic-feedback-text]');
  const undoButton = feedback.querySelector('[data-undo-topic]');

  const labels = new Map([...defaultGroup.querySelectorAll('button[data-value]')]
    .map((button) => [button.dataset.value, button.textContent.trim()]));
  const aliases = new Map([...labels].flatMap(([id, label]) => [[fold(label), id], [fold(id), id]]));
  for (const alias of ['语音智能体', '语音 Agent', 'voice agents']) aliases.set(fold(alias), 'voice-agent');
  for (const alias of ['投机解码', '推测解码', '推测式解码', '投机式解码']) aliases.set(fold(alias), 'speculative-decoding');

  const hidden = new Set();
  const terms = new Map();
  const selected = new Set();
  const placements = new Map();
  const hasTopic = (key) => terms.has(key) || (labels.has(key) && !hidden.has(key));

  function restore() {
    const preferences = personalValue(STORAGE_KEY) ?? {};
    hidden.clear();
    terms.clear();
    selected.clear();
    placements.clear();
    for (const key of arrayOrEmpty(preferences.hidden)) if (labels.has(key)) hidden.add(key);
    const migratedKeys = new Map();
    for (const value of arrayOrEmpty(preferences.terms)) {
      if (typeof value !== 'string') continue;
      const label = normalize(value);
      if (!fold(label)) continue;
      const key = termKey(label);
      const builtIn = aliases.get(fold(label));
      if (builtIn) migratedKeys.set(key, builtIn);
      else terms.set(key, label);
    }
    for (const id of arrayOrEmpty(preferences.selected)) {
      const key = migratedKeys.get(id) ?? id;
      if (hasTopic(key)) selected.add(key);
    }
    for (const [key, value] of Object.entries(preferences.placements ?? {})) {
      if (hasTopic(key) && ['default', 'custom'].includes(value)) placements.set(key, value);
    }
  }
  restore();
  const placementOf = (key) => placements.get(key) ?? (labels.has(key) ? 'default' : 'custom');
  const topicEntries = () => [...labels, ...terms].filter(([key]) => hasTopic(key));
  let removed;

  let writing = false;
  function save() {
    if (!hasAccount()) return;
    writing = true;
    const saved = savePersonal(STORAGE_KEY, {
      terms: [...terms.values()], selected: [...selected], hidden: [...hidden],
      placements: Object.fromEntries(placements),
    });
    writing = false;
    if (!saved) restore();
  }

  function syncSelection() {
    for (const button of filters.querySelectorAll('button[data-value]')) {
      const key = button.dataset.value;
      button.setAttribute('aria-pressed', String(key === 'all' ? !selected.size : selected.has(key)));
    }
  }

  function rebuildChips() {
    defaultGroup.replaceChildren();
    customGroup.replaceChildren();
    for (const [key, label] of topicEntries()) {
      const button = document.createElement('button');
      const placement = placementOf(key);
      button.type = 'button';
      button.className = 'paper-topic';
      button.dataset.value = key;
      button.dataset.placement = placement;
      button.textContent = label;
      (placement === 'default' ? defaultGroup : customGroup).append(button);
    }
    syncSelection();
  }

  function rebuildManager() {
    manager.replaceChildren(...topicEntries().map(([key, label]) => {
      const row = document.createElement('li');
      row.dataset.topicKey = key;
      const name = document.createElement('span');
      name.textContent = label;
      const placement = document.createElement('select');
      placement.setAttribute('aria-label', t(`${label} 的类型`, `Type for ${label}`));
      placement.append(new Option(t('默认', 'Default'), 'default'), new Option(t('自定义', 'Custom'), 'custom'));
      placement.value = placementOf(key);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.dataset.removePaperTopic = '';
      remove.textContent = t('移除', 'Remove');
      remove.setAttribute('aria-label', t(`移除 ${label}`, `Remove ${label}`));
      row.append(name, placement, remove);
      return row;
    }));
  }

  function syncTopics() {
    save();
    rebuildChips();
    rebuildManager();
  }

  controls.hidden = false;
  watchPersonal(section, STORAGE_KEY, () => {
    if (writing) return;
    removed = undefined;
    feedback.hidden = true;
    feedbackText.textContent = '';
    form.reset();
    restore();
    rebuildChips();
    rebuildManager();
    onChange();
  });
  rebuildChips();

  openDialog.addEventListener('click', () => {
    if (!requireAccount()) return;
    rebuildManager();
    dialog.showModal();
  });
  dialog.querySelector('[data-close-topic-dialog]').addEventListener('click', () => dialog.close());
  manager.addEventListener('change', (event) => {
    const select = event.target.closest('select');
    if (!select) return;
    const key = select.closest('[data-topic-key]').dataset.topicKey;
    placements.set(key, select.value);
    save();
    rebuildChips();
  });
  manager.addEventListener('click', (event) => {
    const button = event.target.closest('[data-remove-paper-topic]');
    if (!button) return;
    const key = button.closest('[data-topic-key]').dataset.topicKey;
    const label = labels.get(key) ?? terms.get(key);
    removed = { key, label, placement: placementOf(key), wasSelected: selected.delete(key) };
    if (labels.has(key)) hidden.add(key);
    else terms.delete(key);
    placements.delete(key);
    syncTopics();
    feedbackText.textContent = t(`已移除「${label}」。`, `Removed “${label}.”`);
    feedback.hidden = false;
    undoButton.focus();
    onChange();
  });
  undoButton.addEventListener('click', () => {
    if (!removed) return;
    const { key, label, placement, wasSelected } = removed;
    if (labels.has(key)) hidden.delete(key);
    else terms.set(key, label);
    placements.set(key, placement);
    if (wasSelected) selected.add(key);
    removed = undefined;
    feedback.hidden = true;
    syncTopics();
    manager.querySelector(`[data-topic-key="${CSS.escape(key)}"] select`)?.focus();
    onChange();
  });

  filters.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-value]');
    if (!button) return;
    const key = button.dataset.value;
    if (key === 'all') selected.clear();
    else if (selected.has(key)) selected.delete(key);
    else selected.add(key);
    save();
    syncSelection();
    onChange();
  });

  input.addEventListener('input', () => input.setCustomValidity(''));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const label = normalize(input.value);
    if (!fold(label)) {
      input.setCustomValidity(t('请输入关键词。', 'Enter a search term.'));
      input.reportValidity();
      return;
    }
    const builtIn = aliases.get(fold(label));
    const key = builtIn ?? termKey(label);
    if (!hasTopic(key)) {
      if (builtIn) hidden.delete(key);
      else terms.set(key, label);
      placements.set(key, form.elements.namedItem('placement').value);
    }
    if (removed?.key === key) {
      removed = undefined;
      feedback.hidden = true;
    }
    selected.add(key);
    form.reset();
    syncTopics();
    dialog.close();
    onChange(!builtIn);
  });

  return { labels, terms, selected };
}
