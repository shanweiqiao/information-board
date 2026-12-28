// Resolve calendar words in the author's timezone, never the viewer's timezone.
// PT observes daylight saving. Explicit PST/PDT are fixed UTC offsets.
const pacific = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles', year: 'numeric', month: 'numeric', day: 'numeric',
  hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
});
const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const calendar = /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(\d{4}))?/gi;
const clock = /\b(\d{1,2})(?::(\d\d))?\s*(a\.?m\.?|p\.?m\.?)?\s+(PST|PDT|PT|Pacific(?: Standard| Daylight)? Time)\b/gi;
const hourMs = 3600000;

function wallTime(timestamp, zone) {
  if (zone !== 'pt') return timestamp - (zone === 'pst' ? 8 : 7) * hourMs;
  const p = Object.fromEntries(pacific.formatToParts(timestamp).map(part => [part.type, Number(part.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
}

export function pacificTime(text, reference) {
  const times = [...text.matchAll(clock)];
  if (times.length !== 1) return null;
  const [, hh, mm, suffix, zoneName] = times[0];
  if ((suffix ? +hh < 1 || +hh > 12 : !mm || +hh > 23) || +mm > 59) return null;
  const hour = suffix ? +hh % 12 + (/^p/i.test(suffix) ? 12 : 0) : +hh;
  const minute = Number(mm || 0);
  const zone = zoneName.toLowerCase().replace('pacific standard time','pst')
    .replace('pacific daylight time','pdt').replace('pacific time','pt');
  const dates = [...text.matchAll(calendar)];
  const relative = [...text.matchAll(/\b(today|tomorrow|tonight)\b/gi)];
  if (dates.length + relative.length !== 1) return null;
  const origin = Date.parse(reference);
  if (!Number.isFinite(origin) && !dates[0]?.[3]) return null;
  const base = Number.isFinite(origin) ? new Date(wallTime(origin, zone)) : null;
  let local;
  if (dates.length) {
    const [, name, day, year] = dates[0];
    const month = months.indexOf(name.slice(0, 3).toLowerCase());
    let y = year ? +year : base.getUTCFullYear();
    if (!year && month === 0 && base.getUTCMonth() === 11) y++;
    local = Date.UTC(y, month, +day, hour, minute);
    if (new Date(local).getUTCMonth() !== month) return null;
  } else {
    const extra = /^tomorrow$/i.test(relative[0][1]) ? 1 : 0;
    local = Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + extra, hour, minute);
  }
  // Reject nonexistent or ambiguous local times on daylight-saving boundaries.
  const candidates = [local + 7 * hourMs, local + 8 * hourMs].filter(ts => wallTime(ts, zone) === local);
  return candidates.length === 1 ? new Date(candidates[0]).toISOString() : null;
}

export function resetSchedule(text, postedAt) {
  if (!/\breset(?:s|ting)?\b/i.test(text)) return {};
  const at = pacificTime(text, postedAt);
  if (!at || Date.parse(at) <= Date.parse(postedAt)) return {};
  if (/\b(?:use|redeem|claim)\b.{0,55}\b(?:before|until|by)\b|\bexpires?\b/i.test(text)) return { expiresAt: at };
  if (!/\b(?:tomorrow|today|tonight|landing|lands|will|scheduled|at|by|around|expect|resetting)\b/i.test(text)) return {};
  return /\b(?:by|before|no later than)\b/i.test(text) ? { nextResetBy: at } : { estimatedResetAt: at };
}

export function quotaTimings(item) {
  return [
    ['latest', item.nextResetBy], ['estimate', item.estimatedResetAt],
    ['promotion', item.promotionEndsAt], ['deadline', item.expiresAt],
  ].filter(([, at]) => Number.isFinite(Date.parse(at))).map(([kind, at]) => ({ kind, at }));
}

export function quotaTimingLabel(kind, t) {
  if (kind === 'deadline') return t('赠送重置使用截止', 'Use bonus reset by');
  if (kind === 'promotion') return t('双倍用量结束', 'Double usage ends');
  if (kind === 'latest') return t('最晚重置时间', 'Reset expected by');
  return t('预计重置时间', 'Estimated reset time');
}

export function quotaCountdown({ at, kind }, now, t) {
  const seconds = Math.ceil((Date.parse(at) - now) / 1000);
  if (seconds <= 0) {
    if (kind === 'deadline') return t('已过期', 'Expired');
    if (kind === 'promotion') return t('活动已结束', 'Offer ended');
    return t('预告时间已到，待确认', 'Awaiting confirmation');
  }
  const days = Math.floor(seconds / 86400);
  const time = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
    .map(value => String(value).padStart(2, '0')).join(':');
  const duration = (days ? days + t(' 天 ', 'd ') : '') + time;
  if (kind === 'deadline') return t('距截止 ', 'Expires in ') + duration;
  if (kind === 'promotion') return t('距活动结束 ', 'Ends in ') + duration;
  return t('距预告时间 ', 'Expected in ') + duration;
}
