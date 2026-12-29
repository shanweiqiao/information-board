import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyProfileChanges, cities, draftPrefix, favorites, oldSettings, packProfile, profileJournal,
  summaryPrefix, theme, topics, unpackProfile, votePrefix,
} from '../../site/src/utils/personal-state.mjs';
import { applyMemoChanges, validateMemos } from '../../site/src/utils/memo-state.mjs';

class Storage {
  getItem(key) { return this[key] ?? null; }
  setItem(key, value) { this[key] = value; }
  removeItem(key) { delete this[key]; }
}

test('migration excludes device coordinates, expired votes, sessions and unrelated storage', () => {
  const storage = new Storage();
  const city = { id: '42', name: 'Town', latitude: 10, longitude: 11 };
  storage.setItem(cities, JSON.stringify([{ ...city, id: 'device' }, city]));
  storage.setItem(theme, 'dark');
  storage.setItem('information-board:memo-sync:example:session', '{"access_token":"fixture"}');
  storage.setItem('other', '{}');
  storage.setItem(votePrefix + 'old', '{"at":0,"vote":1}');
  storage.setItem(topics, '{broken');
  const legacy = oldSettings(storage);
  assert.deepEqual(legacy, { [cities]: [city], [theme]: 'dark' });
  assert.equal(storage.getItem(topics), '{broken');
});

test('one versioned record stays out of memo lists and survives a notes-only edit', () => {
  const note = { id: 'n', priority: 'normal', deadline: '', text: 'a' };
  const extra = { kind: 'unknown:future' };
  const values = { [draftPrefix + '42']: { song: { title: 't' } }, [summaryPrefix + 'u']: 'summary' };
  const rows = packProfile([extra], [note], values);
  assert.deepEqual(validateMemos(rows), [note]);
  const { notes } = applyMemoChanges(validateMemos(rows), [{ noteId: note.id, before: note, after: null }]);
  const next = packProfile(rows, notes, unpackProfile(rows));
  assert.deepEqual(unpackProfile(next), values);
  assert.ok(next.includes(extra));
  assert.equal(validateMemos(next).length, 0);
  assert.equal(packProfile(next, [], values).length, 2);
});

test('concurrent favorites merge by URL without resurrecting removals on retry', () => {
  const item = url => ({ url, title: url });
  const data = (...urls) => ({ items: urls.map(item), folders: [] });
  const edits = [{ key: favorites, before: data('a', 'b'), after: data('b','c') }];
  const remote = { [favorites]: data('a','d') };
  const { values } = applyProfileChanges(remote, edits);
  assert.deepEqual(values[favorites], data('d','c'));
  assert.equal(applyProfileChanges(values, edits).changed, false);
});

test('import preserves existing drafts and merges independently selected topics', () => {
  const key = draftPrefix + '42';
  const { values } = applyProfileChanges({ [key]: { title: 'cloud' }, [topics]: { selected: ['nlp'] } }, [
    { key, after: { title: 'older' }, imported: true },
    { key: topics, after: { selected: ['agents'] }, imported: true },
  ]);
  assert.equal(values[key].title, 'cloud');
  assert.deepEqual(values[topics].selected, ['nlp', 'agents']);
});

test('offline queue is scoped by account, durable and acknowledges only the submitted batch', () => {
  const storage = new Storage();
  const a = profileJournal('project:a', storage);
  const b = profileJournal('project:b', storage);
  a.add(theme, null, 'dark');
  const batch = a.pending();
  a.add(theme, 'dark', 'light');
  assert.equal(b.pending().length, 0);
  assert.equal(profileJournal('project:a', storage).pending().length, 2);
  a.acknowledge(batch);
  assert.equal(a.pending().length, 1);
  assert.equal(applyProfileChanges({}, a.pending()).values[theme], 'light');
  assert.throws(() => a.add('token', null, 'anything'));
});
