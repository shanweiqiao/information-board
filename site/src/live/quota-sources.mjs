import { resetSchedule, quotaTimings, pacificTime } from './quota-time.mjs';
export { quotaTimingLabel, quotaCountdown } from './quota-time.mjs';

const PROFILES = {
  codex: new Set(['thsottiaux', 'openaidevs', 'openai']),
  claude: new Set(['claudedevs', 'claudeai', 'anthropicai']),
  antigravity: new Set(['antigravity', '_mohansolo', 'googleaidevs']),
};

export const quotaProviders = Object.keys(PROFILES);

const KNOWN = {
  '2137714741552595054': {
    tags: ['官方预告'],
    summary: 'Tibo 表示美西时间 12 月 29 日还会再重置一次，适用套餐待确认。',
    summaryEnglish: 'Tibo announced another reset for Dec 29 Pacific time. Eligible plans were not specified.',
  },
  '2137685978311720999': {
    tags: ['官方预告'],
    summary: 'Tibo 预告本轮额度最晚于北京时间 12 月 29 日 08:00 重置。',
    summaryEnglish: 'Tibo announced a reset by Dec 29 at 08:00 Beijing time.',
  },
  '2137338978378641753': {
    tags: ['疑似已触发'],
    summary: 'Tibo 暗示已在北京时间 12 月 28 日 08:00 执行操作，预计 10–15 分钟后可见。原帖未明确提到重置，也未说明覆盖哪些套餐。',
    summaryEnglish: 'Tibo hinted at an action at 08:00 Beijing time on Dec 28, with a 10–15 minute rollout. He did not explicitly confirm a reset or specify eligible plans.',
  },
  '2136995950824673692': {
    tags: ['已确认刷新', '下一轮预告'],
    summary: 'Plus 上一轮重置稍有延迟，现已完成。节日加赠的一轮预计最晚于北京时间 12 月 28 日 08:00 生效，适用套餐未说明。',
  },
  '2136595292728484104': {
    tags: ['官方预告'],
    summary: '上一轮重置已基本生效。第二轮预计最迟于北京时间 12 月 27 日 08:00 生效。',
  },
  '2134162240869916889': {
    tags: ['官方预告'],
    summary: 'Tibo 预告最晚于北京时间 12 月 20 日 08:00 重置额度。',
  },
  '2136233307503525904': {
    tags: ['官方刷新公告', '额度调整'],
    summary: 'Antigravity 为 Gemini 赠送节日额度重置。原定的每周刷新时间保持不变。',
  },
  '2133981701261189459': {
    tags: ['额度调整'],
    summary: 'Antigravity 各套餐均可使用 Gemini Helium。与 Hydrogen 相比，单个任务的额度消耗最多减少 30%。',
  },
  '2129671417801441444': {
    tags: ['额度显示'],
    summary: '可在 Antigravity 设置中开启上下文用量和额度显示。',
  },
  '2129336314948681895': {
    tags: ['官方刷新公告'],
    summary: 'Antigravity 团队负责人 Varun Mohan 宣布，产品达到 500 万周活用户之际，向所有用户重置 Gemini 额度。原帖未承诺 Claude 等第三方模型的额度重置，也未公布下一次统一重置时间。',
    summaryEnglish: 'Varun Mohan announced a Gemini quota reset for all users as Antigravity reached five million weekly active users. The post did not announce a third-party-model reset or schedule another global reset.',
  },
  '2127648858826223888': {
    tags: ['官方刷新公告'],
    summary: 'Varun Mohan 宣布为所有 Antigravity 用户重置 Gemini 额度，并介绍模型选择器调整：Gemini 3.8 Flash 和 Argon 将退出，以集中资源支持 Neon 等模型。',
    summaryEnglish: 'Varun Mohan announced a Gemini reset for all Antigravity users alongside removal of Gemini 3.8 Flash and Argon from the model selector to concentrate capacity on models such as Neon.',
  },
  '2125851902009311306': {
    tags: ['官方刷新公告'],
    summary: 'Varun Mohan 宣布感恩节期间为所有 Antigravity 用户重置 Gemini 额度；没有宣布第三方模型额度重置。',
    summaryEnglish: 'Varun Mohan announced a Thanksgiving Gemini quota reset for all Antigravity users, without announcing a third-party-model reset.',
  },
  '2127987172976529572': {
    tags: ['已确认刷新', '下一轮预告'],
    nextResetBy: '2026-12-03T08:00:00Z',
    summary: 'Tibo 确认这轮全局重置已经完成。他同时预告，美西时间 12 月 2 日结束前会再重置一次，约为北京时间 12 月 3 日 16:00 前。具体时刻以原帖后续为准。',
  },
  '2127647342405054646': {
    tags: ['官方预告'],
    estimatedResetAt: '2026-12-02T00:00:00Z',
    summary: 'Tibo 预告美西时间 12 月 1 日 16:00 左右进行全局重置，对应北京时间 12 月 2 日 08:00 左右。',
  },
  '2120275296637321476': {
    tags: ['赠送重置次数'],
    summary: 'Claude Developers 赠送 Pro、Max、Ultra 和 Team 用户一次完整重置，覆盖模型和用量限制。可在美西时间 12 月 10 日 14:00 前使用，对应北京时间 12 月 11 日 06:00 前。',
    expiresAt: '2026-12-10T22:00:00Z',
  },
};

const holidayRollout = '2138086935554113935';
const fallback = {
  codex: [holidayRollout, '2137714741552595054', '2137685978311720999', '2137338978378641753', '2136995950824673692', '2136595292728484104']
    .map(id => 'https://x.com/thsottiaux/status/' + id),
  claude: ['https://x.com/ClaudeDevs/status/2120275296637321476'],
  antigravity: [
    'https://x.com/_mohansolo/status/2129336314948681895',
    'https://x.com/_mohansolo/status/2127648858826223888',
    'https://x.com/_mohansolo/status/2125851902009311306',
  ],
};

function officialStatus(value, provider) {
  try {
    const url = new URL(value);
    const match = url.pathname.match(/^\/([a-z\d_]+)\/status\/(\d{16,23})\/?$/i);
    if (url.protocol !== 'https:' || !['x.com', 'twitter.com'].includes(url.hostname) || !match) return null;
    const account = match[1].toLowerCase();
    if (!PROFILES[provider]?.has(account)) return null;
    return { url: `https://x.com/${account}/status/${match[2]}`, account, id: match[2] };
  } catch {
    return null;
  }
}

function statusDate(id) {
  return new Date(Number((BigInt(id) >> 22n) + 1288834974657n)).toISOString();
}

export async function getPublic(url, kind = 'json', fetcher = fetch) {
  const response = await fetcher(url, { signal: AbortSignal.timeout(8000), credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return kind === 'json' ? response.json() : response.text();
}

function textOfEmbed(html) {
  const paragraph = String(html).match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1] || '';
  const entities = { '&amp;': '&', '&quot;': '"', '&apos;': "'", '&#39;': "'", '&#x27;': "'", '&nbsp;': ' ' };
  return paragraph.replace(/<a\b[^>]*>[^<]*<\/a>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&(?:amp|quot|apos|nbsp|#39|#x27);/gi, (entity) => entities[entity.toLowerCase()] || entity)
    .replace(/\s+/g, ' ').trim();
}

function describe(text, schedule) {
  if (!/\b(?:reset|resets|resetting|refreshed)\b/i.test(text)) return null;
  const tags = [];
  if (schedule.expiresAt || /banked reset|(?:free|saved|one) (?:full )?reset|reset (?:credit|card)|granted (?:a|one) reset/i.test(text)) {
    tags.push('赠送重置次数');
  } else if (/we(?:['’]ve| have) reset|(?:global |usage |rate.limit )reset (?:is (?:now )?(?:live|complete|done)|(?:has|have) (?:landed|rolled out|completed))|(?:all done|completed).{0,50}reset|reset.{0,55}\b(?:complete|done|landed|has been applied)\b/i.test(text)) {
    tags.push('已确认刷新');
  }
  if (!schedule.expiresAt && (schedule.nextResetBy || schedule.estimatedResetAt || /\b(?:reset|resetting)\b.{0,50}\b(?:tomorrow|later today|around \d|by end of day|by eod|next week)\b|\b(?:tomorrow|later today)\b.{0,35}\breset\b|we(?:['’]ll| will) (?:now )?reset/i.test(text))) {
    tags.push(tags.length ? '下一轮预告' : '官方预告');
  }
  if (!tags.length) return null;
  return { tags };
}

// Discovery indexes are not authoritative. Classify only the text returned by
// X's official embed and distinguish a public announcement from a personal reset.
function describeAntigravity(text, account) {
  const usage = /\b(?:quota|quotas|usage|rate[ -]limits?|usage limits?|AI credits?)\b/i;
  if (!usage.test(text) || (account !== 'antigravity' && !/\b(?:antigravity|agy)\b/i.test(text))) return null;
  const tags = [];
  const reset = /\b(?:reset(?:s|ting)?|refreshed|refreshing)\b/i;
  const future = /\b(?:will|we['’]ll|plan(?:ning)? to|going to|about to|expect to)\s+(?:\w+\s+){0,3}reset\b|\b(?:reset|resetting)\b.{0,70}\b(?:tomorrow|later today|tonight|next week|by end of day|by eod)\b|\b(?:tomorrow|later today|tonight)\b.{0,50}\breset\b/i;
  const completed = /\b(?:we(?:['’]ve| have)|just|already)\s+(?:\w+\s+){0,3}(?:reset|refreshed)\b|\b(?:quota|usage|limits?)\b.{0,55}\b(?:has been reset|have been reset|reset is complete|reset is done)\b|^reset\s+(?:everyone|all|the|gemini|claude|quota)/i;
  const announced = /\b(?:we(?:['’]re| are)\s+)?resetting\b.{0,65}\b(?:quota|quotas|usage|limits?)\b/i;
  const bonus = /\b(?:bonus|promotional|complimentary|extra)\b.{0,40}\b(?:AI credits?|reset(?:s)?|quota)|\bfree\s+(?:AI credits?|reset(?:s)?)\b|\b(?:grant(?:ed|ing)?|offer(?:ed|ing)?)\b.{0,50}\b(?:credits?|reset|quota)\b/i;
  const adjustment = /\b(?:increas(?:e|ed|ing)|rais(?:e|ed|ing)|doubl(?:e|ed|ing)|tripl(?:e|ed|ing)|chang(?:e|ed|ing)|adjust(?:ed|ing)?|lower(?:ed|ing)?|reduc(?:e|ed|ing)|\d+x(?:['’]d)?)\b.{0,55}\b(?:quota|quotas|rate[ -]limits?|usage limits?|caps?)\b|\b(?:quota|quotas|rate[ -]limits?|usage limits?|caps?)\b.{0,45}\b(?:increas(?:e|ed|ing)|raised|doubled|tripled|chang(?:e|ed|ing)|adjust(?:ed|ing)?|lower(?:ed|ing)?|reduc(?:e|ed|ing))\b/i;
  if (reset.test(text)) {
    if (completed.test(text)) tags.push('已确认刷新');
    if (future.test(text)) tags.push(tags.length ? '下一轮预告' : '官方预告');
    if (!tags.length && announced.test(text)) tags.push('官方刷新公告');
  }
  if (bonus.test(text)) tags.push('赠送额度');
  if (adjustment.test(text)) tags.push('额度调整');
  if (!tags.length) return null;
  return { tags };
}

const shortSummary = {
  '赠送重置次数': '官方发布了赠送重置的使用说明。',
  '已确认刷新': '官方确认已完成一轮额度重置。',
  '下一轮预告': '另有一轮重置预告。',
  '官方预告': '官方预告将重置额度。',
  '官方刷新公告': '官方发布了额度重置公告。',
  '额度调整': '官方调整了额度规则。',
  '赠送额度': '官方公布了赠送额度活动。',
};

export function isOffer(item) {
  if (typeof item?.url !== 'string') return false;
  const id = item.url.match(/^https:\/\/support\.claude\.com\/en\/articles\/(\d+)-[a-z0-9-]+$/)?.[1];
  return Boolean(id && item.id === 'claude-help-' + id && item.account === 'support.claude.com'
    && Date.parse(item.promotionEndsAt) > Date.parse(item.at));
}

export function isQuotaNotice(provider, notice) {
  const source = officialStatus(notice?.url, provider);
  return Boolean(((source && source.id === notice.id && source.account === notice.account)
    || (provider === 'claude' && isOffer(notice))) &&
    Array.isArray(notice.tags) && notice.tags.length && notice.tags.every((tag) => typeof tag === 'string') &&
    typeof notice.summary === 'string' && Number.isFinite(Date.parse(notice.at)));
}

// A vague button reference alone is not evidence of a reset. Only surface
// matching rollout hints when Tibo previously gave this precise time.
function rolloutHint(text, author, at, previous) {
  if (author !== 'thsottiaux' || !/\b(?:something|(?:the|a) button) was pressed\b/i.test(text)
    || !/\bminutes?\b/i.test(text)) return null;
  const action = pacificTime(text, at);
  const elapsed = Date.parse(at) - Date.parse(action);
  if (!(elapsed >= 0 && elapsed <= 60 * 60_000)) return null;
  const forecast = previous.find(row => row.account === author &&
    row.tags.some(label => ['官方预告', '下一轮预告', '已确认刷新', '疑似已触发'].includes(label)));
  if (Date.parse(forecast?.nextResetBy || forecast?.estimatedResetAt) !== Date.parse(action)) return null;
  return {
    tags: ['疑似已触发'],
    summary: 'Tibo 提到在此前预告的时刻执行了操作，但未明确确认重置或适用范围。',
  };
}

// Tibo sometimes gives the deadline in a follow-up without repeating "reset".
// Except for the reviewed holiday post, require his matching date-only notice.
function propagationUpdate(text, post, at, previous) {
  if (post.account !== 'thsottiaux' ||
      !/^(?:ok[.!,]?\s+)?we(?:['’]re| are) going[,.!]?\s+(?:it )?will be propagated by \d/i.test(text)) return null;
  const nextResetBy = pacificTime('today ' + text, at);
  const remaining = Date.parse(nextResetBy) - Date.parse(at);
  if (!(remaining > 0 && remaining <= 6 * 3_600_000)) return null;
  if (post.id !== holidayRollout) {
    const prior = previous.find(item => item.account === post.account && Date.parse(item.at) < Date.parse(at));
    if (!prior?.tags.includes('官方预告') || prior.nextResetBy || prior.estimatedResetAt ||
        !/\breset(?: again)? tomorrow\b/i.test(prior.original) ||
        pacificTime('tomorrow at 12pm PT', prior.at) !== pacificTime('today at 12pm PT', at)) return null;
  }
  const pause = /\blast one for a (?:bit|while)\b/i.test(text);
  return {
    tags: ['已开始推送'], nextResetBy,
    summary: pause ? 'Tibo 表示这是近期最后一次重置，未说明适用套餐。' : 'Tibo 表示本轮已开始推送，未说明适用套餐。',
    summaryEnglish: pause ? 'Tibo said this is the last reset for a while. Eligible plans were not specified.'
      : 'Tibo said the rollout had started. Eligible plans were not specified.',
  };
}

export async function verify(provider, link, fetcher = fetch, previous = []) {
  const candidate = officialStatus(link, provider);
  if (!candidate) return null;
  const api = new URL('https://publish.x.com/oembed');
  api.search = new URLSearchParams({ url: candidate.url, omit_script: 'true', dnt: 'true' });
  const embed = await getPublic(api, 'json', fetcher);
  const verified = officialStatus(embed.url, provider);
  let author;
  try { author = new URL(embed.author_url); } catch { return null; }
  if (!verified || verified.id !== candidate.id || verified.account !== candidate.account || author.hostname !== 'x.com' || author.pathname.toLowerCase().replace(/\/$/, '') !== `/${candidate.account}`) return null;
  const text = textOfEmbed(embed.html);
  if (!text) return null;
  if (/\b(?:password|credentials?|passcode|api key)\b/i.test(text)) return null;
  const at = statusDate(verified.id);
  const schedule = resetSchedule(text, at);
  const details = KNOWN[verified.id] || (provider === 'antigravity'
    ? describeAntigravity(text, candidate.account)
    : describe(text, schedule) || rolloutHint(text, verified.account, at, previous)
      || propagationUpdate(text, verified, at, previous));
  if (!details) return null;
  const original = text.slice(0, 500);
  const summary = details.summary || details.tags.map(tag => shortSummary[tag]).join('');
  return { ...verified, at, ...schedule, ...details, summary, original,
    ...(!details.summary ? { autoSummary: true } : {}) };
}

export function quotaTiming(notice) {
  return quotaTimings({ ...KNOWN[notice.id], ...notice })[0] || null;
}

// Retain enough independent Codex windows for a data-based estimate.
const codexHistory = 10;
export function ordered(entries) {
  const unique = new Map();
  for (const entry of entries) {
    const prior = unique.get(entry.id);
    unique.set(entry.id, prior?.communityObserved && !entry.communityObserved
      ? { ...entry, communityObserved: true } : entry);
  }
  const sorted = [...unique.values()]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  // A newer X post must not remove a still-redeemable gift or an ongoing offer.
  return sorted.filter((item, index) => index < (PROFILES.codex.has(item.account) ? codexHistory : 3) ||
    Date.parse(item.promotionEndsAt) > Date.now() || Date.parse(item.expiresAt) > Date.now());
}

async function candidates(provider, fetcher, observed) {
  if (provider === 'codex') {
    let feed;
    try {
      feed = await getPublic('https://codex-reset.com/api/feed', 'json', fetcher);
    } catch {
      // Alternate index for the server-side job. Every link still goes through verify().
      return statusLinks(await getPublic('https://codex-reset.com.cn/', 'text', fetcher));
    }
    // Keep community observations separate from official confirmations.
    const events = Array.isArray(feed.events) ? feed.events : [];
    for (const event of events) {
      const post = officialStatus(event?.url, 'codex');
      if (post && post.id === event.id && event.observation_result === 'reset_observed'
        && event.source === 'operator-observed') observed.add(post.id);
    }
    return [...(feed.tweets || []), ...(feed.radar_context || []), ...events.slice(0, 12)]
      .filter(post => /\b(?:reset(?:s|ting)?|was pressed|will be propagated by)\b/i.test(post.text || post.summary || ''))
      .map(post => post.url);
  }
  if (provider === 'antigravity') {
    // Two independent public discovery indexes; neither supplies the published text.
    const results = await Promise.allSettled([
      'https://antigravityreset.org/quota-reset-history',
      'https://agyhub.dev/en/resets/',
    ].map((url) => getPublic(url, 'text', fetcher)));
    const pages = results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
    if (!pages.length) throw new Error('Antigravity discovery sources unavailable');
    return pages.flatMap(statusLinks);
  }
  const html = await getPublic('https://limitdigest.com/resets/claude/log/', 'text', fetcher);
  return statusLinks(html);
}

function statusLinks(html) {
  return [...html.matchAll(/https:\/\/(?:x|twitter)\.com\/[a-z\d_]+\/status\/\d{16,23}/gi)].map((match) => match[0]);
}

export async function refreshQuota(provider, cached = [], fetcher = fetch) {
  let urls;
  const observed = new Set();
  try {
    urls = await candidates(provider, fetcher, observed);
  } catch {
    if (provider !== 'codex') return cached.length ? cached : seedQuota(provider, fetcher);
    urls = [];
  }
  const records = new Map();
  for (const link of [...urls, ...fallback[provider]]) {
    const item = officialStatus(link, provider);
    if (item) records.set(item.id, item);
  }
  const posts = cached.filter(item => !isOffer(item));
  const prior = new Set(posts.map(item => item.id));
  // A later reply can arrive before the original. Retry gaps inside the
  // retained history instead of using the newest reply as the cutoff.
  const cutoff = provider === 'codex' ? posts[codexHistory - 1]?.at : posts[0]?.at;
  const pending = [...records.values()].sort((a,b) => b.id.localeCompare(a.id))
    .filter((item) => !prior.has(item.id) && (!cutoff || statusDate(item.id) > cutoff)).slice(0, 5);
  const verified = await Promise.allSettled(pending.map((item) => verify(provider, item.url, fetcher, posts)));
  const next = verified.flatMap((result) => result.status === 'fulfilled' && result.value ? [result.value] : []);
  return ordered([...cached, ...next]).map(item =>
    observed.has(item.id) && (item.nextResetBy || item.estimatedResetAt)
      ? { ...item, communityObserved: true } : item);
}

export async function seedQuota(provider, fetcher = fetch) {
  const outcomes = await Promise.allSettled(fallback[provider].map((link) => verify(provider, link, fetcher)));
  return ordered(outcomes.flatMap((result) => result.status === 'fulfilled' && result.value ? [result.value] : []));
}
