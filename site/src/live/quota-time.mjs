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
  // "Ship a reset by 4pm PST" refers to the publication day. Never
  // silently roll a missed deadline forward or infer a day for a named weekday.
  const sameDay = !dates.length && !relative.length &&
    /\breset(?:s|ting)?\b.{0,55}\b(?:by|before|at|around)\s+\d/i.test(text) &&
    !/\b(?:yesterday|week|weekend|next|last|ago|days?|(?:mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?|\d{1,4}[-/]\d{1,2})\b/i.test(text);
  if (dates.length + relative.length !== 1 && !sameDay) return null;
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
    const extra = /^tomorrow$/i.test(relative[0]?.[1]) ? 1 : 0;
    local = Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + extra, hour, minute);
  }
  return pacificInstant(local, zone);
}

function pacificInstant(local, zone = 'pt') {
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
  if (kind === 'forecast') return t('本站估算 · 北京时间', 'Site estimate · Beijing time');
  if (kind === 'deadline') return t('赠送重置使用截止', 'Use bonus reset by');
  if (kind === 'promotion') return t('双倍用量结束', 'Double usage ends');
  if (kind === 'latest') return t('最晚重置时间', 'Reset expected by');
  return t('预计重置时间', 'Estimated reset time');
}

export function quotaCountdown({ at, kind }, now, t) {
  const seconds = Math.ceil((Date.parse(at) - now) / 1000);
  if (seconds <= 0) {
    if (kind === 'forecast') return t('估算时间已到，等待确认', 'Estimate passed, awaiting confirmation');
    if (kind === 'deadline') return t('已过期', 'Expired');
    if (kind === 'promotion') return t('活动已结束', 'Offer ended');
    return t('预告时间已到，待确认', 'Awaiting confirmation');
  }
  const days = Math.floor(seconds / 86400);
  const time = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
    .map(value => String(value).padStart(2, '0')).join(':');
  const duration = (days ? days + t(' 天 ', 'd ') : '') + time;
  if (kind === 'forecast') return t('预计还需 ', 'About ') + duration;
  if (kind === 'deadline') return t('距截止 ', 'Expires in ') + duration;
  if (kind === 'promotion') return t('距活动结束 ', 'Ends in ') + duration;
  return t('距预告时间 ', 'Expected in ') + duration;
}

// Site estimates never enter verified notices or become samples themselves.
// Work in Pacific wall time so the calendar survives UTC midnight and DST.
const dayMs = 24 * hourMs;
const midnight = ms => Math.floor(ms / dayMs) * dayMs;
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function codexForecast(notices, t) {
  const latest = notices[0];
  if (!latest) return null;
  const text = latest.original || '';
  const announced = latest.tags.some(tag => ['官方预告', '下一轮预告'].includes(tag));
  const completed = latest.tags.some(tag => ['已确认刷新', '疑似已触发'].includes(tag));
  if (latest.nextResetBy || latest.estimatedResetAt || latest.expiresAt || (!announced && !completed)) return null;
  const published = Date.parse(latest.at);
  if (!Number.isFinite(published)) return null;
  const posted = wallTime(published, 'pt');
  const samples = new Map();
  for (const note of notices.slice(1)) {
    const time = Date.parse(note.nextResetBy || note.estimatedResetAt);
    if (!Number.isFinite(time) || time > published || published - time > 60 * dayMs) continue;
    const local = wallTime(time, 'pt');
    if (!samples.has(midnight(local))) samples.set(midnight(local), local);
    if (samples.size === 7) break;
  }
  const days = [...samples.keys()].sort((a,b) => b-a);
  const clocks = days.slice(0, 3).map(day => samples.get(day) - day);
  const hour = clocks.length ? Math.round(median(clocks) / 60_000) * 60_000 : 16 * hourMs;
  const pt = new Date(hour).toISOString().slice(11,16);
  const relative = announced ? [...text.matchAll(/\b(today|tomorrow|tonight)\b/gi)] : [];
  const date = announced ? text.match(calendar) || [] : [];
  let local;
  let basis;
  if (relative.length || date.length) {
    // Let the same calendar parser handle relative words and explicit dates.
    if (relative.length + date.length !== 1) return null;
    const hint = relative[0]?.[1] || date[0];
    const target = pacificTime(hint + ' at ' + pt + ' PT', latest.at);
    if (!target) return null;
    local = wallTime(Date.parse(target), 'pt');
    if (/tonight/i.test(hint)) local = midnight(local) + 20 * hourMs;
    if (midnight(local) < midnight(posted)) return null;
    if (local <= posted) local = midnight(posted) + dayMs - 60_000;
    const assumed = new Date(local).toISOString().slice(11,16);
    basis = days.length && assumed === pt
      ? t('参考最近 ' + clocks.length + ' 轮预告时间的中位数（美西 ' + pt + '）。官方尚未定时。',
          'The median of the last ' + clocks.length + ' announced times was ' + pt + ' PT. No exact time was announced.')
      : t('按预告日期和美西 ' + assumed + ' 暂估，官方未公布具体时刻。',
          'Assumes ' + assumed + ' PT on the announced day. No exact time was announced.');
  } else if (announced && /\bnext week\b/i.test(text)) {
    local = midnight(posted) + (9 - (new Date(posted).getUTCDay() + 6) % 7) * dayMs + hour;
    basis = t('预告只说下周，暂按美西下周三 ' + pt + ' 估算。', 'Only next week was announced. Assumes Wednesday at ' + pt + ' PT.');
  } else {
    if (days.length < 3 || /\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/i.test(text)) return null;
    const interval = Math.round(median(days.slice(1).map((day, i) => (days[i] - day) / dayMs))) * dayMs;
    const anchor = completed ? midnight(posted) : days[0];
    local = anchor + interval + hour;
    if (local <= posted) return null;
    basis = t('按最近 ' + days.length + ' 轮预告的日期间隔中位数（' + interval/dayMs + ' 天）估算，官方未定时间。',
      'Based on the median gap of ' + interval/dayMs + ' days across ' + days.length + ' recent notices. No official time yet.');
  }
  const at = pacificInstant(local);
  return at ? { kind: 'forecast', at, basis, url: latest.url } : null;
}
