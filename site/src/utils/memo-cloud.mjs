import { createClient } from '@supabase/supabase-js';
import { applyMemoChanges, localMemoKey, memoJournal, queueLocalMemos, validateMemos } from './memo-state.mjs';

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
  const controller = new AbortController();
  const signal = controller.signal;
  let active = false;
  let requested = false;
  let conflict = false;

  const publish = (phase) => {
    if (!signal.aborted) report(journal.preview(), phase, conflict);
  };

  async function refresh() {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const changes = journal.pending();
      const { data, error } = await client.from(table).select('revision,notes')
        .eq('owner_id', owner).abortSignal(signal).maybeSingle();
      if (signal.aborted) return;
      if (error) throw error;
      const remote = { revision: data?.revision ?? 0, notes: validateMemos(data?.notes) };
      const merged = applyMemoChanges(remote.notes, changes);
      if (merged.changed) {
        const next = { revision: remote.revision + 1, notes: merged.notes };
        const query = remote.revision
          ? client.from(table).update(next).eq('owner_id', owner).eq('revision', remote.revision)
          : client.from(table).insert({ owner_id: owner, ...next });
        const saved = await query.select('revision').abortSignal(signal).maybeSingle();
        if (signal.aborted) return;
        if (saved.error?.code === '23505' || (!saved.error && !saved.data)) continue;
        if (saved.error) throw saved.error;
        journal.acknowledge(next, changes);
      } else {
        journal.acknowledge(remote, changes);
      }
      conflict ||= merged.conflicts > 0;
      publish(journal.pending().length ? 'syncing' : 'synced');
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
    try {
      queueLocalMemos(namespace, journal);
    } catch {
      publish('retry');
      return;
    }
    if (!navigator.onLine) {
      publish('offline');
      return;
    }
    active = true;
    if (journal.pending().length) publish('syncing');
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
    if (key === localMemoKey) {
      sync();
      return;
    }
    if (!journal.contains(key)) return;
    publish('syncing');
    sync();
  }, { signal });
  publish('connecting');
  sync();

  return {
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
