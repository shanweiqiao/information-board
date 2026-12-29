import { profileJournal, unpackProfile, packProfile, applyProfileChanges, oldSettings } from './personal-state.mjs';
import { setProfile } from './personal.mjs';
import { createClient } from '@supabase/supabase-js';
import { applyMemoChanges, memoJournal, queueLocalMemos, validateMemos, unclaimedMemos } from './memo-state.mjs';

const table = 'information_board_memos';
let client;

function storedSession(value) {
  try {
    const { access_token, refresh_token, expires_at, expires_in, token_type, user } = JSON.parse(value);
    if (!access_token || !refresh_token) return null;
    return JSON.stringify({
      access_token, refresh_token, expires_at, expires_in, token_type,
      user: user?.id ? { id: user.id } : undefined,
    });
  } catch {
    return null;
  }
}

export function connectMemos(url, publishableKey, storageKey) {
  return client ??= createClient(url, publishableKey, {
    auth: {
      storageKey,
      flowType: 'pkce',
      detectSessionInUrl: false,
      storage: {
        getItem(key) {
          const value = localStorage.getItem(key);
          if (key !== storageKey || value === null) return value;
          const session = storedSession(value);
          if (session === null) localStorage.removeItem(key);
          else if (session !== value) localStorage.setItem(key, session);
          return session;
        },
        setItem(key, value) {
          const content = key === storageKey ? storedSession(value) : value;
          if (content === null) localStorage.removeItem(key);
          else localStorage.setItem(key, content);
        },
        removeItem(key) {
          localStorage.removeItem(key);
        },
      },
    },
  });
}

export function startMemoSync(client, namespace, owner, report) {
  const journal = memoJournal(`${namespace}:${owner}`);
  const settings = profileJournal(namespace + ':' + owner);
  const migrationKey = namespace + ':legacy-import';
  const hasLegacy = () => !localStorage.getItem(migrationKey)
    && (unclaimedMemos(namespace).length > 0 || Object.keys(oldSettings(localStorage)).length > 0);
  const pending = () => journal.pending().length + settings.pending().length;
  const controller = new AbortController();
  const signal = controller.signal;
  let active = false;
  let requested = false;
  let conflict = false;

  const publish = (phase) => {
    if (signal.aborted) return;
    const { values } = applyProfileChanges(journal.cache().profile, settings.pending());
    setProfile(owner, values, (key, before, after) => {
      settings.add(key, before, after);
      publish('syncing');
      sync();
    });
    report(journal.preview(), phase, conflict, hasLegacy(), pending());
  };

  async function refresh() {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const changes = journal.pending();
      const edits = settings.pending();
      const { data, error } = await client.from(table).select('revision,notes')
        .eq('owner_id', owner).abortSignal(signal).maybeSingle();
      if (signal.aborted) return;
      if (error) throw error;
      const cached = journal.cache();
      const revision = data?.revision ?? 0;
      if (revision < cached.revision) continue;
      const current = unpackProfile(data?.notes);
      // A tab running the old notes-only client may have omitted the profile.
      // An intentional empty profile is always serialized as an explicit {}.
      const restore = !current && !!cached.profile && revision > cached.revision;
      const { values, changed } = applyProfileChanges(current ?? cached.profile, edits);
      const remote = { revision, notes: validateMemos(data?.notes), profile: current };
      const merged = applyMemoChanges(remote.notes, changes);
      if (merged.changed || changed || restore) {
        const next = { revision: remote.revision + 1, notes: packProfile(data?.notes, merged.notes, values) };
        const query = remote.revision
          ? client.from(table).update(next).eq('owner_id', owner).eq('revision', remote.revision)
          : client.from(table).insert({ owner_id: owner, ...next });
        const saved = await query.select('revision').abortSignal(signal).maybeSingle();
        if (signal.aborted) return;
        if (saved.error?.code === '23505' || (!saved.error && !saved.data)) continue;
        if (saved.error) throw saved.error;
        journal.acknowledge({ revision: next.revision, notes: merged.notes, profile: values }, changes);
      } else {
        journal.acknowledge(remote, changes);
      }
      settings.acknowledge(edits);
      conflict ||= merged.conflicts > 0;
      publish(pending() ? 'syncing' : 'synced');
      return;
    }
    throw new Error('Memo revision changed repeatedly');
  }

  function sync() {
    if (signal.aborted) return;
    if (active) {
      requested = true;
      return;
    }
    if (!navigator.onLine) {
      publish('offline');
      return;
    }
    active = true;
    if (pending()) publish('syncing');
    refresh().catch(() => publish(navigator.onLine ? 'retry' : 'offline')).finally(() => {
      active = false;
      if (!requested) return;
      requested = false;
      sync();
    });
  }

  const channel = client.channel('information-board-memos:' + owner)
    .on('postgres_changes', {
      event: '*', schema: 'public', table, filter: 'owner_id=eq.' + owner,
    }, sync).subscribe((state) => { if (state === 'SUBSCRIBED') sync(); });
  const refreshVisible = () => { if (!document.hidden) sync(); };
  const poll = setInterval(refreshVisible, 45_000);
  window.addEventListener('online', sync, { signal });
  window.addEventListener('offline', sync, { signal });
  document.addEventListener('visibilitychange', refreshVisible, { signal });
  window.addEventListener('storage', ({ key }) => {
    if (!settings.contains(key) && !journal.contains(key)) return;
    publish('syncing');
    sync();
  }, { signal });
  publish('connecting');
  sync();

  return {
    importLegacy() {
      if (!hasLegacy()) return;
      const legacy = oldSettings(localStorage);
      for (const [key, value] of Object.entries(legacy)) settings.add(key, null, value, true);
      queueLocalMemos(namespace, journal);
      // The legacy data has no owner. Claim it only after durable, scoped
      // queue writes. Never import it again into another account on this device.
      localStorage.setItem(migrationKey, owner);
      publish('syncing');
      sync();
    },
    pending,
    clearCache() {
      if (!pending()) localStorage.removeItem(namespace + ':' + owner + ':cache');
    },
    add(before, after) {
      journal.add(before, after);
      conflict = false;
      publish('syncing');
      sync();
    },
    dispose() {
      controller.abort();
      clearInterval(poll);
      void client.removeChannel(channel);
    },
  };
}
