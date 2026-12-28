import assert from 'node:assert/strict';
import test from 'node:test';
import { eventTimes, groupEvents } from '../../site/src/live/academic-events.mjs';

test('current events come first, then nearest upcoming, then most recently ended', () => {
  const events = [
    { start: 0, end: 9 }, { start: 14, end: 15 }, { start: 4, end: 30 },
    { start: 11, end: 20 }, { start: 1, end: 10 }, { start: 10, end: 12 },
    { start: 6, end: 8 },
  ];
  const groups = groupEvents(events, 10);
  assert.deepEqual(Object.keys(groups), ['ongoing', 'upcoming', 'recent']);
  assert.deepEqual(Object.values(groups).flat().map(event => event.start), [10, 4, 11, 14, 1, 0, 6]);
  assert.deepEqual(groupEvents([], 10), { ongoing: [], upcoming: [], recent: [] });
});

test('exact start is active, exact end is past, independent of viewer timezone', () => {
  const item = eventTimes({ startAt: '2026-12-30T23:30:00Z', endAt: '2026-12-31T01:00:00Z' }, 'America/Los_Angeles');
  assert.deepEqual(groupEvents([item], item.start - 1).upcoming, [item]);
  assert.deepEqual(groupEvents([item], item.start).ongoing, [item]);
  assert.deepEqual(groupEvents([item], item.end - 1).ongoing, [item]);
  assert.deepEqual(groupEvents([item], item.end).recent, [item]);
});

test('a multi-day conference remains current through the last local calendar day', () => {
  const item = eventTimes({ startDay: '2026-12-26', endDay: '2026-12-27' }, 'Asia/Shanghai');
  assert.equal(item.start, Date.parse('2026-12-25T16:00:00Z'));
  assert.equal(item.end, Date.parse('2026-12-27T16:00:00Z'));
  assert.deepEqual(groupEvents([item], item.end - 1).ongoing, [item]);
  assert.deepEqual(groupEvents([item], item.end).recent, [item]);
});

test('missing end time and daylight-saving transitions honor the local day', () => {
  const zone = 'America/Los_Angeles';
  const talk = eventTimes({ startDay: '2026-12-27', startAt: '2026-12-28T04:00:00Z' }, zone);
  assert.equal(talk.end, Date.parse('2026-12-28T08:00:00Z'));
  for (const [startDay, hours] of [['2026-03-08', 23], ['2026-11-01', 25]]) {
    const { start, end } = eventTimes({ startDay }, zone);
    assert.equal(end - start, hours * 3_600_000);
  }
});
