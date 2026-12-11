const PROFILES = {
  codex: new Set(['thsottiaux', 'openaidevs', 'openai']),
  claude: new Set(['claudedevs', 'claudeai', 'anthropicai']),
  antigravity: new Set(['antigravity', '_mohansolo', 'googleaidevs']),
};

export const quotaProviders = Object.keys(PROFILES);

const KNOWN = {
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

const fallback = {
  codex: ['https://x.com/thsottiaux/status/2127987172976529572', 'https://x.com/thsottiaux/status/2127647342405054646'],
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

function describe(text) {
  if (!/\b(?:reset|resets|resetting|refreshed)\b/i.test(text)) return null;
  const tags = [];
  if (/banked reset|(?:free|saved|one) (?:full )?reset|reset (?:credit|card)|granted (?:a|one) reset/i.test(text)) {
    tags.push('赠送重置次数');
  } else if (/we(?:['’]ve| have) reset|(?:global |usage |rate.limit )reset (?:is (?:now )?(?:live|complete|done)|(?:has|have) (?:landed|rolled out|completed))|(?:all done|completed).{0,50}reset|reset.{0,55}\b(?:complete|done|landed|has been applied)\b/i.test(text)) {
    tags.push('已确认刷新');
  }
  if (/\b(?:reset|resetting)\b.{0,50}\b(?:tomorrow|later today|around \d|by end of day|by eod|next week)\b|\b(?:tomorrow|later today)\b.{0,35}\breset\b|we(?:['’]ll| will) (?:now )?reset/i.test(text)) {
    tags.push(tags.length ? '下一轮预告' : '官方预告');
  }
  if (!tags.length) return null;
  const words = text.split(/\s+/);
  return { tags, summary: words.slice(0, 24).join(' ') + (words.length > 24 ? '…' : '') };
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
  // Keep the excerpt short. A timestamp is the post time, not an inferred reset or expiry time.
  const words = text.split(/\s+/);
  return { tags, summary: words.slice(0, 22).join(' ') + (words.length > 22 ? '…' : '') };
}

export function isQuotaNotice(provider, notice) {
  const source = officialStatus(notice?.url, provider);
  return Boolean(source && source.id === notice.id && source.account === notice.account &&
    Array.isArray(notice.tags) && notice.tags.length && notice.tags.every((tag) => typeof tag === 'string') &&
    typeof notice.summary === 'string' && Number.isFinite(Date.parse(notice.at)));
}

export async function verify(provider, link, fetcher = fetch) {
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
  const details = KNOWN[verified.id] || (provider === 'antigravity' ? describeAntigravity(text, candidate.account) : describe(text));
  if (!details) return null;
  return { ...details, id: verified.id, url: verified.url, account: verified.account, at: statusDate(verified.id) };
}

export function quotaTiming(notice) {
  const known = KNOWN[notice.id] || {};
  const times = [
    ['deadline', notice.expiresAt ?? known.expiresAt],
    ['latest', notice.nextResetBy ?? known.nextResetBy],
    ['estimate', notice.estimatedResetAt ?? known.estimatedResetAt],
  ];
  const match = times.find(([, at]) => Number.isFinite(Date.parse(at)));
  return match ? { kind: match[0], at: match[1] } : null;
}

export function quotaTimingLabel(kind, t) {
  if (kind === 'deadline') return t('使用截止', 'Redemption deadline');
  if (kind === 'latest') return t('官方预告最晚时间', 'Latest announced reset time');
  return t('预估刷新时间', 'Estimated reset time');
}

export function quotaCountdown(target, now, t) {
  const seconds = Math.ceil((Date.parse(target.at) - now) / 1000);
  if (seconds <= 0) {
    return target.kind === 'deadline'
      ? t('使用已截止', 'Redemption closed')
      : t('已到预告时间，等待官方确认', 'Announced time reached. Awaiting confirmation.');
  }
  const days = Math.floor(seconds / 86400);
  const clock = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value) => String(value).padStart(2, '0')).join(':');
  const duration = days ? t(`${days} 天 ${clock}`, `${days}d ${clock}`) : clock;
  return target.kind === 'deadline'
    ? t(`距截止 ${duration}`, `Closes in ${duration}`)
    : t(`距预告时间 ${duration}`, `Announced time in ${duration}`);
}

export function ordered(entries) {
  return [...new Map(entries.map((item) => [item.id, item])).values()]
    .sort((a,b) => b.at.localeCompare(a.at)).slice(0, 3);
}

async function candidates(provider, fetcher) {
  if (provider === 'codex') {
    const feed = await getPublic('https://codex-reset.com/api/feed', 'json', fetcher);
    return (feed.tweets || []).filter((item) => /\breset(?:s|ting)?\b/i.test(item.text || '')).map((post) => post.url);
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
  try { urls = await candidates(provider, fetcher); } catch { return cached.length ? cached : seedQuota(provider, fetcher); }
  const records = new Map();
  for (const link of [...urls, ...fallback[provider]]) {
    const item = officialStatus(link, provider);
    if (item) records.set(item.id, item);
  }
  const prior = new Set(cached.map((item) => item.id));
  const cutoff = cached[0]?.at || '';
  const pending = [...records.values()].sort((a,b) => b.id.localeCompare(a.id))
    .filter((item) => !prior.has(item.id) && (!cutoff || statusDate(item.id) > cutoff)).slice(0, 5);
  const verified = await Promise.allSettled(pending.map((item) => verify(provider, item.url, fetcher)));
  const next = verified.flatMap((result) => result.status === 'fulfilled' && result.value ? [result.value] : []);
  return ordered([...cached, ...next]);
}

export async function seedQuota(provider, fetcher = fetch) {
  const outcomes = await Promise.allSettled(fallback[provider].map((link) => verify(provider, link, fetcher)));
  return ordered(outcomes.flatMap((result) => result.status === 'fulfilled' && result.value ? [result.value] : []));
}
