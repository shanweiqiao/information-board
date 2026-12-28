import test from 'node:test';
import assert from 'node:assert/strict';
import { isQuotaNotice, quotaTiming, refreshQuota, seedQuota, verify } from '../../site/src/live/quota-sources.mjs';

import { pacificTime, resetSchedule, quotaCountdown } from '../../site/src/live/quota-time.mjs';
import { quotaView } from '../../site/src/live/quota-view.mjs';
import { parseOffer, refreshOffers } from '../claude-promotions.mjs';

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

const zh = value => value;
const posted = '2026-12-27T01:21:52.798Z'; // Dec 26, 17:21 Pacific
const holidayPost = 'Plus reset got a bit stuck, but done now. Tomorrow there is another one to celebrate the holidays. Lands by 4pm PST.';
const promotionUrl = 'https://support.claude.com/en/articles/19096155-holiday-2026-usage-promotion';
const promotionText = 'From December 21, 2026 at 11am PT to January 3, 2027 at 4pm PT, your usage goes twice as far. Use your reset by December 24 at 11:59pm PT. Includes Claude Code.';

test('Codex uses the author’s calendar day, distinguishes by from around and does not time vague announcements', async () => {
  const url = link('thsottiaux', '2136995950824673692');
  const item = await verify('codex', url, fakeEmbed(holidayPost, 'thsottiaux', url));
  const deadline = { kind: 'latest', at: '2026-12-28T00:00:00.000Z' };
  assert.deepEqual(quotaTiming(item), deadline);
  assert.equal(item.original, holidayPost);
  assert.equal(item.at, posted);
  const generic = link('thsottiaux', '2136995950824673693');
  const notice = await verify('codex', generic, fakeEmbed('Reset landing tomorrow by 4pm PST.', 'thsottiaux', generic));
  assert.deepEqual(quotaTiming(notice), deadline);
  assert.equal(notice.autoSummary, true);
  assert.deepEqual(resetSchedule('Reset tomorrow around 4 p.m. PT', posted), { estimatedResetAt: deadline.at });
  assert.deepEqual(resetSchedule('We will reset Dec 27 at 16:00 PST.', posted), { estimatedResetAt: deadline.at });
  assert.deepEqual(resetSchedule('Use your reset tomorrow by 4pm PST', posted), { expiresAt: deadline.at });
  for (const text of ['We will reset soon', 'Tomorrow by 4pm', 'Reset tomorrow by 4pm',
    'Reset tomorrow by 25:00 PT', 'Reset today by 4pm PT', 'Reset tomorrow at 1pm PT or 3pm PT']) {
    assert.deepEqual(resetSchedule(text, posted), {}, text);
  }
  assert.equal(await verify('codex', generic, fakeEmbed('Reset your password tomorrow by 4pm PT.', 'thsottiaux', generic)), null);
  assert.match(quotaCountdown(deadline, Date.parse(deadline.at) - 1000, zh), /00:00:01/);
  const after = quotaView([notice], Date.parse(deadline.at), zh);
  assert.deepEqual(after.labels, ['预告时间已到']);
  assert.equal(after.timings[0].ended, true);
});

test('dates crossing daylight saving or a year boundary are resolved in Pacific time', () => {
  assert.equal(pacificTime('tomorrow by 4pm PT', '2026-03-08T01:00:00Z'), '2026-03-08T23:00:00.000Z');
  assert.equal(pacificTime('today at noon PT', posted), null);
  assert.equal(pacificTime('Aug 1, 2026 at 12am PDT'), '2026-08-01T07:00:00.000Z');
  assert.equal(pacificTime('January 2 at 12:15pm PT', posted), '2027-01-02T20:15:00.000Z');
  assert.equal(pacificTime('March 8, 2026 at 2:15am PT'), null);
  assert.equal(pacificTime('November 1, 2026 at 1:15am PT'), null);
  assert.equal(pacificTime('February 30, 2026 at 10am PT'), null);
});

test('Claude activity and redemption have independent deadlines and separate labels', () => {
  const offer = parseOffer(promotionUrl, promotionText);
  assert.ok(isQuotaNotice('claude', offer));
  assert.ok(!isQuotaNotice('codex', offer));
  assert.equal(offer.at, '2026-12-21T19:00:00.000Z');
  assert.equal(offer.expiresAt, '2026-12-25T07:59:00.000Z');
  assert.equal(offer.promotionEndsAt, '2027-01-04T00:00:00.000Z');
  const view = quotaView([offer], Date.parse(posted), zh);
  assert.deepEqual(view.labels, ['双倍用量']);
  assert.deepEqual(view.timings.map(row => [row.kind, row.ended]), [['promotion', false], ['deadline', true]]);
  const end = Date.parse(offer.promotionEndsAt);
  assert.equal(view.nextChange, end);
  assert.equal(quotaCountdown(view.timings[0], end, zh), '活动已结束');
  assert.deepEqual(quotaView([offer], end, zh).labels, ['双倍用量已结束']);
  assert.equal(quotaCountdown(view.timings[1], end, zh), '已过期');
  assert.equal(parseOffer(promotionUrl.replace('.com/', '.com.example/'), promotionText), null);
  assert.equal(parseOffer(promotionUrl, promotionText.replace('4pm PT', 'soon')), null);
});

test('discover other eligible Claude articles and retain a verified offer on network failure', async () => {
  const article = promotionUrl.replace('19096155', '29096155');
  const items = await refreshOffers([], async url => {
    if (url === 'https://support.claude.com/en/') return new Response('<a href="' + article + '">');
    if (url === article + '.md') return new Response(promotionText);
    throw Error('offline');
  });
  assert.equal(items[0].url, article);
  assert.deepEqual(await refreshOffers(items, async () => { throw Error('offline'); }), items);
  const newer = { at: posted, url: link(), tags: ['已确认刷新'], summary: '已重置。' };
  assert.deepEqual(quotaView([newer, ...items], Date.parse(posted), zh).timings.map(t => t.kind), ['promotion']);
});

test('a reviewed follow-up is shown cautiously and does not claim every account was reset', async () => {
  const url = link('thsottiaux', '2137338978378641753');
  const text = 'At 4pm PST today, something was pressed. It takes 10-15 minutes for the world to notice.';
  const item = await verify('codex', url, fakeEmbed(text, 'thsottiaux', url));
  assert.deepEqual(item.tags, ['疑似已触发']);
  assert.equal(quotaTiming(item), null);
  const other = link('thsottiaux', '2137338978378641754');
  const fetcher = fakeEmbed(text, 'thsottiaux', other);
  assert.equal(await verify('codex', other, fetcher), null);
  const forecast = { account: 'thsottiaux', tags: ['官方预告'], nextResetBy: '2026-12-28T00:00:00Z' };
  assert.deepEqual((await verify('codex', other, fetcher, [forecast])).tags, ['疑似已触发']);
  assert.equal(await verify('codex', other, fetcher, [{...forecast, nextResetBy: posted}]), null);
});

test('only matching translations appear and translation cannot change the countdown', () => {
  const entry = {id, at: posted, tags: ['官方预告'], summary: '官方预告', original: 'Reset tomorrow', autoSummary: true};
  const translations = { [id]: {original: entry.original, zh: '明天重置。'} };
  const view = quotaView([entry], Date.parse(posted), zh, translations);
  assert.equal(view.text, '明天重置。');
  assert.equal(view.timings.length, 0);
  translations[id].original = 'Old text';
  assert.equal(quotaView([entry], Date.parse(posted), zh, translations).text, entry.summary);
});
