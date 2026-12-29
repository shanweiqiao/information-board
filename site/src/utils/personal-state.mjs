import { isMemo } from './memo-state.mjs';
import { transferableCities } from '../live/weather-places.mjs';

// Only these settings may leave the browser. In particular, never copy session
// keys, device coordinates or arbitrary storage from other pages on this origin.
export const favorites = 'information-board:favorites:v1';
export const topics = 'information-board:paper-filters:v1';
export const cities = 'information-board:weather-places:v1';
export const theme = 'navfolio-theme';
export const votePrefix = 'information-board:overseas-feedback:v1:';
export const draftPrefix = 'information-board:video-credit-draft:';
export const summaryPrefix = 'information-board:article-summary:v1:';
const kind = 'information-board:profile:1';
const list = (value) => Array.isArray(value) ? value : [];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function allowed(key) {
  return [favorites, topics, cities, theme].includes(key)
    || [votePrefix, draftPrefix, summaryPrefix].some(prefix => key.startsWith(prefix));
}

function clean(key, value) {
  if (value == null || !allowed(key)) return null;
  if (key === theme) return ['light', 'dark'].includes(value) ? value : null;
  if (key === cities) return Array.isArray(value) ? transferableCities(value) : null;
  if (key === favorites && (!Array.isArray(value.items) || !Array.isArray(value.folders))) return null;
  if (key.startsWith(summaryPrefix)) return typeof value === 'string' && value.length <= 6000 ? value : null;
  if (key.startsWith(votePrefix) && !(Date.now() - value.at < 90 * 86_400_000)) return null;
  return typeof value === 'object' && !Array.isArray(value) ? value : null;
}

// One versioned non-note in the existing owner-protected JSONB array. Preserve
// unknown records during updates, including future schema versions.
export function unpackProfile(rows) {
  const record = rows?.find(entry => entry?.kind === kind);
  return record?.values;
}

export function packProfile(rows, notes, values) {
  const extra = (rows ?? []).filter(row => row?.kind !== kind && !isMemo(row));
  return [...notes, ...extra, { kind, values }];
}

// Replay only the edits that were made on this device against the latest
// account state. Deleting one item must not discard concurrent additions.
function mergeList(current, before, after, id = value => value, importing = false) {
  const previous = new Map(list(before).map(item => [id(item), item]));
  const next = new Map(list(after).map(item => [id(item), item]));
  const result = new Map(list(current).map(item => [id(item), item]));
  for (const key of previous.keys()) if (!next.has(key)) result.delete(key);
  for (const [key, item] of next) {
    if (importing && result.has(key)) continue;
    if (!same(previous.get(key), item)) result.set(key, item);
  }
  return [...result.values()];
}

function mergeValue(current, { key, before, after, imported }) {
  if (after === null) return null;
  if (key === favorites) {
    return {
      folders: mergeList(current?.folders, before?.folders, after.folders, x => x.id, imported),
      items: mergeList(current?.items, before?.items, after.items, x => x.url, imported)
        .sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt))),
    };
  }
  if (key === cities) return mergeList(current, before, after, x => x.id, imported);
  if (key === topics) {
    const result = {};
    for (const field of ['terms', 'selected', 'hidden']) {
      result[field] = mergeList(current?.[field], before?.[field], after[field]);
    }
    const placements = value => Object.entries(value?.placements ?? {});
    result.placements = Object.fromEntries(mergeList(placements(current), placements(before), placements(after), x => x[0], imported));
    return result;
  }
  return imported ? current ?? after : after;
}

export function applyProfileChanges(profile, changes) {
  const values = { ...profile };
  for (const change of changes) {
    if (!allowed(change.key)) continue;
    const next = clean(change.key, mergeValue(values[change.key], change));
    if (next == null) delete values[change.key];
    else values[change.key] = next;
  }
  for (const key of Object.keys(values)) {
    if (key.startsWith(votePrefix) && !clean(key, values[key])) delete values[key];
  }
  return { values, changed: !same(profile ?? {}, values) };
}

export function oldSettings(storage) {
  const result = {};
  for (const key of Object.keys(storage).filter(allowed)) {
    try {
      const raw = storage.getItem(key);
      const value = clean(key, key === theme ? raw : JSON.parse(raw));
      if (key === topics && !value?.terms?.length && !value?.selected?.length && !value?.hidden?.length
          && !Object.keys(value?.placements ?? {}).length) continue;
      if (value !== null) result[key] = value;
    } catch { /* Do not discard unreadable local data. */ }
  }
  return result;
}

export function profileJournal(namespace, storage = localStorage) {
  const prefix = namespace + ':profile-change:';
  function pending() {
    return Object.keys(storage).filter(key => key.startsWith(prefix))
      .map(key => JSON.parse(storage.getItem(key)))
      .sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
  }
  return {
    pending,
    contains: key => key?.startsWith(prefix),
    add(key, before, value, imported = false) {
      let after = clean(key, value);
      if (!allowed(key) || (value !== null && after === null)) throw new Error('Invalid setting');
      // Keep only changed entries in the queue, even for large libraries.
      if (key === favorites && before && after) {
        const previous = before;
        before = {};
        after = { ...after };
        for (const [listName, field] of [['folders', 'id'], ['items', 'url']]) {
          const old = new Map(previous[listName].map(item => [item[field], item]));
          const next = new Map(after[listName].map(item => [item[field], item]));
          before[listName] = previous[listName].filter(item => !same(item, next.get(item[field])));
          after[listName] = after[listName].filter(item => !same(item, old.get(item[field])));
        }
      }
      const id = crypto.randomUUID();
      const time = Math.max(Date.now(), (pending().at(-1)?.time ?? 0) + 1);
      storage.setItem(prefix + id, JSON.stringify({ id, time, key, before, after, imported }));
    },
    acknowledge(changes) {
      for (const { id } of changes) storage.removeItem(prefix + id);
    },
  };
}
