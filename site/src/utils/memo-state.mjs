export const localMemoKey = 'information-board:memo:v2';
const legacyMemoKey = 'information-board:memo:v1';
export const priorities = ['high', 'normal', 'low'];

function read(key, storage) {
  try {
    return (storage ?? localStorage).getItem(key);
  } catch {
    return null;
  }
}

function json(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export function isMemo(value) {
  return value && typeof value.id === 'string' && typeof value.text === 'string'
    && typeof value.deadline === 'string' && priorities.includes(value.priority);
}

export function validateMemos(value) {
  if (!Array.isArray(value)) return [];
  return [...new Map(value.filter(isMemo).map((entry) => [entry.id, entry])).values()];
}

export function localMemos() {
  const entries = json(read(localMemoKey));
  if (Array.isArray(entries)) return validateMemos(entries);
  const text = read(legacyMemoKey);
  return text?.trim() ? [{ id: 'previous-note', text, priority: 'normal', deadline: '' }] : [];
}

export function sameContent(first, second) {
  return first?.text === second?.text && first?.priority === second?.priority && first?.deadline === second?.deadline;
}

export function unclaimedMemos(namespace) {
  return localMemos().filter(note => !sameContent(json(read(namespace + ':migrated:' + note.id)), note));
}

export function queueLocalMemos(namespace, journal) {
  for (const note of unclaimedMemos(namespace)) {
    const key = `${namespace}:migrated:${note.id}`;
    journal.add(null, note, true);
    // Record the copy only after its upload has been queued durably.
    localStorage.setItem(key, JSON.stringify(note));
  }
}

export function applyMemoChanges(notes, changes) {
  const merged = new Map(notes.map((note) => [note.id, note]));
  let conflicts = 0;
  let changed = false;
  for (const { id, noteId, before, after, imported } of changes) {
    const current = merged.get(noteId);
    if (sameContent(current, after)) continue;
    if (imported && after && [...merged.values()].some((note) => sameContent(note, after))) continue;
    if (sameContent(current, before)) {
      if (after) merged.set(noteId, after);
      else merged.delete(noteId);
      changed = true;
      continue;
    }
    // A different edit won the race. Keep both versions, using a stable ID on retries.
    if (after && !merged.has(id)) {
      merged.set(id, { ...after, id });
      changed = true;
    }
    conflicts += 1;
  }
  return { notes: [...merged.values()], changed, conflicts };
}

export function memoJournal(namespace, storage = localStorage) {
  const cacheKey = namespace + ':cache';
  const prefix = namespace + ':change:';
  const cache = () => {
    const value = json(read(cacheKey, storage));
    return Number.isInteger(value?.revision) && value.revision >= 0
      ? { revision: value.revision, notes: validateMemos(value.notes), profile: value.profile } : { revision: 0, notes: [] };
  };
  const pending = () => Object.keys(storage).filter((key) => key.startsWith(prefix))
    .map((key) => json(read(key, storage)))
    .filter((value) => value && typeof value.id === 'string' && typeof value.noteId === 'string'
      && Number.isFinite(value.time) && (value.before === null || isMemo(value.before))
      && (value.after === null || isMemo(value.after)))
    .sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));

  return {
    cache,
    pending,
    contains: (key) => key === cacheKey || key?.startsWith(prefix),
    add(before, after, imported = false) {
      const id = crypto.randomUUID();
      const time = Math.max(Date.now(), (pending().at(-1)?.time ?? 0) + 1);
      storage.setItem(prefix + id, JSON.stringify({ id, time, noteId: (after ?? before).id, before, after, imported }));
    },
    acknowledge(remote, changes) {
      if (remote.revision > cache().revision) storage.setItem(cacheKey, JSON.stringify(remote));
      for (const change of changes) storage.removeItem(prefix + change.id);
    },
    preview: () => applyMemoChanges(cache().notes, pending()).notes,
  };
}
