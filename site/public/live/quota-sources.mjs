const PROFILES = {
  codex: new Set(['thsottiaux', 'openaidevs', 'openai']),
  claude: new Set(['claudedevs', 'claudeai', 'anthropicai']),
};

const KNOWN = {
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
  const details = KNOWN[verified.id] || describe(text);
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
  const html = await getPublic('https://limitdigest.com/resets/claude/log/', 'text', fetcher);
  return [...html.matchAll(/https:\/\/x\.com\/[a-z\d_]+\/status\/\d{16,23}/gi)].map((match) => match[0]);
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
