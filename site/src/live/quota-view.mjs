import { isOffer } from './quota-sources.mjs';
import { quotaTimings } from './quota-time.mjs';

export function noticeLabels(item, now) {
  return item.tags.map(label => {
    if (label === '赠送重置次数' && Date.parse(item.expiresAt) <= now) return '赠送重置已过期';
    if (label === '双倍用量') {
      if (Date.parse(item.promotionEndsAt) <= now) return '双倍用量已结束';
      if (Date.parse(item.at) > now) return '双倍用量预告';
    }
    if (['官方预告', '下一轮预告'].includes(label) &&
        Date.parse(item.nextResetBy ?? item.estimatedResetAt) <= now) return '预告时间已到';
    return label;
  });
}

export function quotaView(notices, now, t, translations = {}) {
  const [latest, ...history] = notices;
  if (!latest) return null;
  const describe = item => {
    const translation = translations[item.id];
    const translated = item.autoSummary && translation?.original === item.original && translation?.zh;
    return {
      ...item,
      labels: noticeLabels(item, now),
      text: t(translated || item.summary, item.summaryEnglish || item.original || item.summary),
      source: isOffer(item) ? t('官方活动说明', 'Official offer') : t('查看官方 X 原帖', 'Official post on X'),
      prefix: isOffer(item) ? t('活动开始', 'Starts') : t('发布', 'Posted'),
    };
  };
  // A separate gift and an automatic reset can run concurrently.
  const timings = [];
  let seenReset = false;
  for (const item of notices) {
    for (const target of quotaTimings(item)) {
      const ended = Date.parse(target.at) <= now;
      const reset = target.kind === 'latest' || target.kind === 'estimate';
      if (reset && seenReset) continue;
      if (reset) seenReset = true;
      if (item !== latest && ended) continue;
      if (timings.some(row => row.kind === target.kind && row.at === target.at)) continue;
      timings.push({ ...target, ended, url: item.url });
    }
    if (item.tags.some(tag => ['已确认刷新', '疑似已触发', '官方预告', '下一轮预告'].includes(tag))) seenReset = true;
  }
  const nextChange = Math.min(...notices.flatMap(item => [item.at, ...quotaTimings(item).map(entry => entry.at)])
    .map(Date.parse).filter(value => value > now));
  return { ...describe(latest), timings, nextChange, history: history.map(describe) };
}
