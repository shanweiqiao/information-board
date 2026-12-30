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
  assert.deepEqual(new Set(items.map(item => item.topic)), new Set(Object.keys(topics)));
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
