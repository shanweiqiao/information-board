import test from 'node:test';
import assert from 'node:assert/strict';
import { isQuotaNotice, quotaTiming, refreshQuota, seedQuota, verify } from '../../site/public/live/quota-sources.mjs';

const id = '2129999999999999999';
const link = (account = 'antigravity', post = id) => `https://x.com/${account}/status/${post}`;
const embed = (url, text, account = new URL(url).pathname.split('/')[1]) => ({
  url, author_url: `https://x.com/${account}`, html: `<blockquote><p>${text}</p></blockquote>`,
});
const fakeEmbed = (text, account, url = link()) => async () => Response.json(embed(url, text, account));

test('Antigravity official notices recognize confirmed, announced and planned resets but not routine refresh windows', async () => {
  for (const [text, tag] of [
    ['We have reset Gemini quota for all users.', '已确认刷新'],
    ['Resetting Gemini quota for everyone!', '官方刷新公告'],
    ["We'll reset all model quota tomorrow.", '官方预告'],
    ['We increased Gemini rate limits across paid tiers.', '额度调整'],
    ['We are offering bonus AI credits to all Ultra subscribers.', '赠送额度'],
  ]) {
    const notice = await verify('antigravity', link(), fakeEmbed(text));
    assert.ok(notice, text);
    assert.ok(notice.tags.includes(tag), text);
    assert.ok(isQuotaNotice('antigravity', notice));
    // Never infer a future reset timestamp from the announcement time.
    assert.equal(quotaTiming(notice), null);
  }
  for (const text of ['Quota refreshes every five hours.', 'Reset your password.', 'Free users have a weekly quota.']) {
    assert.equal(await verify('antigravity', link(), fakeEmbed(text)), null, text);
  }
});

test('Antigravity checks the actual X author, status id and product scope', async () => {
  assert.equal(await verify('antigravity', link('rumor'), fakeEmbed('We have reset Gemini quota.')), null);
  assert.equal(await verify('antigravity', link(), fakeEmbed('We have reset quota.', 'notantigravity')), null);
  assert.equal(await verify('antigravity', link(), fakeEmbed('We have reset quota.', 'antigravity', link('antigravity', '2129999999999999998'))), null);
  assert.equal(await verify('antigravity', link('_mohansolo'), fakeEmbed('We have reset unrelated usage limits.', '_mohansolo', link('_mohansolo'))), null);
  const notice = await verify('antigravity', link('_mohansolo'), fakeEmbed('Resetting Gemini quota on AGY for everyone!', '_mohansolo', link('_mohansolo')));
  assert.equal(notice.account, '_mohansolo');
});

test('verified seeds and resilient discovery preserve last good entries', async () => {
  const seeds = await seedQuota('antigravity', async (request) => {
    const url = new URL(request).searchParams.get('url');
    return Response.json(embed(url, 'Resetting Gemini quota for Antigravity users!'));
  });
  assert.equal(seeds.length, 3);
  assert.equal(seeds[0].id, '2129336314948681895');
  assert.equal(quotaTiming(seeds[0]), null);
  const offline = async () => { throw Error('offline'); };
  assert.deepEqual(await refreshQuota('antigravity', seeds, offline), seeds);
  const calls = [];
  const result = await refreshQuota('antigravity', seeds, async (request) => {
    const url = new URL(request);
    calls.push(url.hostname);
    if (url.hostname === 'antigravityreset.org') throw Error('one index offline');
    if (url.hostname === 'agyhub.dev') return new Response(`<a href="${link()}">candidate</a><a href="${link('rumor')}">rumor</a>`);
    return Response.json(embed(link(), 'We have reset Gemini quota.'));
  });
  assert.equal(result[0].id, id);
  assert.equal(result.length, 3);
  assert.ok(calls.includes('publish.x.com'));
});
