import { getPublic, ordered } from '../site/src/live/quota-sources.mjs';
import { pacificTime } from '../site/src/live/quota-time.mjs';

const home = 'https://support.claude.com/en/';
const holiday = home + 'articles/19096155-holiday-2026-usage-promotion';

// The help center publishes first-party Markdown alongside each article.
// Only interpret offers with an explicit date range and scope.
export function parseOffer(url, markdown) {
  const id = url.match(/^https:\/\/support\.claude\.com\/en\/articles\/(\d+)-[a-z0-9-]+$/)?.[1];
  const text = markdown.replace(/\*/g, '').replace(/\s+/g, ' ');
  const range = text.match(/\bFrom (.{1,55}?) to (.{1,55}?\bP[SD]?T\b)/i);
  if (!id || !range || !/\bClaude Code\b/i.test(text) ||
      !/\b(?:usage goes twice as far|double usage|2x usage|twice the usage)\b/i.test(text)) return null;
  const at = pacificTime(range[1]);
  const promotionEndsAt = pacificTime(range[2], at);
  if (!at || !promotionEndsAt || Date.parse(at) >= Date.parse(promotionEndsAt)) return null;
  const expiry = text.match(/(?:use|redeem) your reset (?:by|before) (.{1,55}?\bP[SD]?T\b)/i);
  const expiresAt = expiry && pacificTime(expiry[1], at);
  if (expiry && (!expiresAt || Date.parse(expiresAt) <= Date.parse(at))) return null;
  return {
    id: 'claude-help-' + id, account: 'support.claude.com', url, at,
    tags: ['双倍用量'], promotionEndsAt, ...(expiresAt ? { expiresAt } : {}),
    summary: '符合条件的订阅用户可享双倍用量，适用于 Claude Code。' +
      (expiresAt ? '部分用户另获一次手动重置，需在截止前使用。' : ''),
    summaryEnglish: 'Eligible plans get double usage, including Claude Code.' +
      (expiresAt ? ' Some subscribers also receive a one-time reset to redeem separately.' : ''),
  };
}

export async function refreshOffers(previous, fetcher = fetch) {
  const index = await getPublic(home, 'text', fetcher).catch(() => '');
  const urls = new Set(index.match(/https:\/\/support\.claude\.com\/en\/articles\/\d+-[a-z0-9-]*(?:usage-promotion|usage-boost|launch-offers)[a-z0-9-]*/g) || []);
  urls.add(holiday);
  const results = await Promise.allSettled([...urls].map(async url => {
    const md = await getPublic(url + '.md', 'text', fetcher);
    return parseOffer(url, md);
  }));
  const offers = results.flatMap(r => r.status === 'fulfilled' && r.value ? [r.value] : []);
  if (!offers.length) console.warn('No supported Claude offers verified. Keeping prior offers.');
  return ordered([...previous, ...offers]);
}
