import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { refreshClassics } from '../update_classic_citations.mjs';
import { transformer, selectClassics } from '../../site/src/live/classic-papers.mjs';

const snapshot = JSON.parse(await readFile(new URL('../../data/reader-classics.json', import.meta.url)));
const papers = snapshot.papers.map(p => ({ ...p, search: [p.title, p.alias, p.author, p.zh, p.year].join(' ') }));
const center = papers.find(p => p.id === transformer);
const select = (params = {}) => selectClassics(papers, {
  center, range: 'near', topic: 'all', query: '', sort: 'recommended', ...params,
});

test('each classic has one original, distinct citation record, attribution, and bilingual guidance', () => {
  for (const key of ['url', 'id', 'title']) assert.equal(new Set(papers.map(p => p[key])).size, papers.length);
  for (const p of papers) {
    assert.match(p.url, /^https:\/\//);
    assert.match(p.id, /^W\d+$/);
    assert.ok(p.citations > 0 && Number.isInteger(p.citations));
    assert.ok(p.en && p.zh && p.author && p.alias && p.year);
    for (const lang of ['zh', 'en']) {
      const fields = [p[lang], ...['background', 'contribution', 'effect'].map(key => p.brief[key][lang])];
      assert.ok(fields.every(value => value.trim().length > 0), p.title);
      assert.equal(new Set(fields).size, 4, p.title);
    }
    assert.ok(!('abstract' in p));
    if (p.generated) assert.ok(p.addedAt);

  }
});

test('the default era includes the previous and following years, keeping the anchor first', () => {
  const near = select();
  assert.equal(near[0].title, 'Attention Is All You Need');
  assert.deepEqual([...new Set(near.map(p => p.year))].sort(), [2016, 2017, 2018]);
  const same = select({ range: 'same' });
  assert.ok(same.every(p => p.year === 2017));
  for (const alias of ['ConvS2S', 'Sparse MoE', 'Self-Attention']) assert.ok(same.some(p => p.alias === alias));
  const bert = papers.find(p => p.alias === 'BERT');
  assert.equal(select({center: bert})[0].id, bert.id);
  assert.ok(select({center: bert}).some(p => p.id === transformer));
});

test('filters, aliases, diacritics, Chinese text, and explicit numeric order work independently', () => {
  assert.equal(select({ range: 'all', query: 'mikolov' }).length, 2);
  assert.equal(select({ query: 'velickovic' })[0].alias, 'GAT');
  assert.ok(select({ query: '自注意力' }).length);
  assert.equal(select({ range: 'all', query: 'gpt3' })[0].alias, 'GPT-3');
  assert.equal(select({ range: '1986-2012', query: 'BERT' }).length, 0);
  assert.ok(!select({ topic: 'nlp' }).some(p => p.alias === 'GAT'));
  assert.ok(select({ topic: 'basics' }).some(p => p.alias === 'AdamW'));
  for (const [sort, key, direction] of [['cited', 'citations', -1], ['early', 'year', 1], ['late', 'year', -1]]) {
    const values = select({ sort, range: 'all' }).map(p => p[key]);
    assert.deepEqual(values, values.toSorted((a,b) => direction * (a - b)));
  }
});

test('OpenAlex response order is irrelevant and partial or mismatched snapshots cannot replace data', async () => {
  const prior = { lastDiscovery: '2026-12-27', checkedAt: '2026-11-01', papers: snapshot.papers.slice(0, 2) };
  const results = prior.papers.map(p => ({id:'https://openalex.org/' + p.id, title:p.title, cited_by_count:p.citations + 1})).reverse();
  const fetcher = async () => Response.json({results});
  const next = await refreshClassics(prior, fetcher, new Date('2026-12-28T00:00:00Z'));
  assert.equal(next.lastDiscovery, prior.lastDiscovery);
  assert.equal(next.checkedAt, '2026-12-28');
  assert.deepEqual(next.papers, prior.papers.map(p => ({...p, citations:p.citations + 1})));
  results[0].title = 'unrelated';
  await assert.rejects(refreshClassics(prior, fetcher), /mismatched/);
  results.shift();
  await assert.rejects(refreshClassics(prior, fetcher), /Missing/);
  await assert.rejects(refreshClassics(prior, async () => new Response('', {status:429})), /429/);
  assert.equal(prior.checkedAt,'2026-11-01');
});

test('recent additions use intake date, then citations, independently of publication year', () => {
  const latest = select({ range: 'new' });
  assert.ok(latest.length >= 16);
  assert.ok(latest.every(p => p.addedAt));
  const older = { ...center, addedAt: '2026-12-27', citations: 500 };
  const newer = { ...center, year: 2010, addedAt: '2026-12-28', citations: 100 };
  const other = { ...newer, citations: 200 };
  const options = { center, range: 'new', topic: 'all', query: '', sort: 'recommended' };
  assert.deepEqual(selectClassics([center, older, newer, other], options), [other, newer, older]);
});
