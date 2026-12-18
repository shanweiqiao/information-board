import assert from 'node:assert/strict';
import test from 'node:test';
import { newsTitle, officialNews } from '../../site/src/live/official-news.mjs';

const entry = { title: 'Astra', kind: 'model', url: 'https://openai.com/index/astra/', date: '2026-12-11' };
const skydive = { ...entry, title: 'Meet Skydive', kind: 'product', url: 'https://openai.com/index/meet-skydive/', date: '2026-12-14' };

test('a launch also on the research page appears once, under models', () => {
  const feeds = [
    { provider: 'openai', items: [{ ...entry, kind: 'research', url: 'https://openai.com/index/astra?src=rss' }] },
    { provider: 'openai', items: [entry, skydive] },
  ];
  assert.deepEqual(officialNews(feeds, 'openai'), [skydive, entry]);
  assert.deepEqual(officialNews(feeds.reverse(), 'openai'), [skydive, entry]);
});

test('only dated updates from the provider’s official HTTPS sites are shown', () => {
  const article = { ...skydive, title: 'Claude', url: 'https://claude.com/resources/articles/feature' };
  const news = { ...article, url: 'https://www.anthropic.com/news/feature' };
  const items = [article, news, entry, { ...article, kind: 'unknown', url: 'https://claude.com/unknown' },
    { ...article, date: 'invalid', url: 'https://claude.com/invalid' },
    ...['https://claude.com.example.org/', 'https://user@claude.com/', 'http://claude.com/'].map(url => ({ ...article, url }))];
  assert.deepEqual(officialNews([{ provider: 'anthropic', items }], 'anthropic'), [article, news]);
});

test('titles use matching reader translations on the Chinese page only', () => {
  const item = { ...skydive, titleZh: '认识 Skydive' };
  assert.equal(newsTitle(item, false), item.titleZh);
  assert.equal(newsTitle(item, true), skydive.title);
  assert.equal(newsTitle(skydive, false), skydive.title);
});
