import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const file = new URL('../../site/src/data/perspectives.json', import.meta.url);
const { people, topics, items } = JSON.parse(readFileSync(file, 'utf8'));

test('every perspective has an attributed bilingual summary and a valid publication month or day', () => {
  for (const item of items) {
    const person = people[item.person];
    const topic = topics[item.topic];
    assert.ok(person && topic, item.url);
    for (const value of [person.name, person.nameEn, person.role, person.roleEn, item.source,
      topic.zh, topic.en, item.zh.title, item.zh.body, item.en.title, item.en.body]) {
      assert.ok(value?.trim(), item.url);
    }
    assert.match(item.date, /^\d{4}-\d{2}(-\d{2})?$/);
    assert.equal(new Date(item.date).toISOString().slice(0, item.date.length), item.date);
  }
  assert.deepEqual(new Set(items.map(item => item.person)), new Set(Object.keys(people)));
});

test('articles have distinct HTTPS sources after favorites normalize links', () => {
  const seen = new Set();
  for (const item of items) {
    const url = new URL(item.url);
    assert.equal(url.protocol, 'https:');
    assert.ok(!url.username && !url.password);
    url.hash = '';
    assert.ok(!seen.has(url.href), item.url);
    seen.add(url.href);
  }
});

const notes = JSON.parse(readFileSync(new URL('../../site/src/data/field-notes.json', import.meta.url), 'utf8'));
const updates = JSON.parse(readFileSync(new URL('../../data/people-updates.json', import.meta.url), 'utf8'));

test('short posts link to distinct public authors and original records', () => {
  const seen = new Set();
  const authors = Object.values(notes.people);
  assert.equal(new Set(authors.map(person => person.did)).size, authors.length);
  for (const person of authors) {
    assert.match(person.did, /^did:plc:[a-z2-7]{24}$/);
    assert.ok(person.name && person.role && person.roleEn);
  }
  for (const row of [...notes.items, ...updates]) {
    const person = notes.people[row.person];
    assert.ok(person && topics[row.topic], row.key);
    assert.match(row.key, /^[a-z2-7]{13}$/);
    const url = [person.did, row.key].join('/');
    assert.ok(!seen.has(url), row.key);
    seen.add(url);
    assert.match(row.zh, /\p{Script=Han}/u);
    assert.match(row.en, /[A-Za-z]/);
    assert.equal(new Date(row.date).toISOString().slice(0, 10), row.date);
    assert.ok(!row.media || ['images', 'video'].includes(row.media));
  }
  for (const row of updates) {
    assert.ok(row.en.split(/\s+/).length <= 23);
    assert.match(row.en, / …$/);
  }
});
