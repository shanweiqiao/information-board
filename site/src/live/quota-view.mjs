import { isOffer } from './quota-sources.mjs';
import { codexForecast, quotaTimings } from './quota-time.mjs';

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

export function quotaView(notices, now, t, translations = {}, provider) {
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
  let report = null;
  if (provider === 'codex') {
    const forecast = codexForecast(notices, t);
    if (forecast) {
      const at = Date.parse(forecast.at);
      // A less specific follow-up about the same round should not erase
      // an explicit time announced earlier.
      const previousTime = latest.tags.includes('官方预告') && history.find(item => {
        const target = Date.parse(item.nextResetBy || item.estimatedResetAt);
        return target > Date.parse(latest.at) && Math.abs(target - at) < 12 * 3_600_000;
      });
      if (previousTime) {
        const exact = quotaTimings(previousTime)[0];
        timings.push({ ...exact, ended: Date.parse(exact.at) <= now, url: previousTime.url });
      } else {
        timings.push({ ...forecast, ended: at <= now });
      }
    }
    // Show the latest elapsed deadline even after the next announcement
    // arrives. A user report is not a confirmation for every account.
    const previous = history.find(item => {
      const at = item.nextResetBy || item.estimatedResetAt;
      return Date.parse(at) <= now && !timings.some(target => target.at === at);
    });
    if (previous) {
      const at = previous.nextResetBy || previous.estimatedResetAt;
      const observed = previous.communityObserved;
      const reviewed = previous.id === '2137685978311720999';
      report = {
        at, url: previous.url,
        label: t('上一轮预告', 'Previous target'),
        feedback: !observed ? '' : reviewed ? t('部分用户反馈已到账', 'Some users reported a reset')
          : t('第三方已观测到重置', 'Reset observed by a third party'),
        source: reviewed ? 'https://codex-reset.com.cn/announcements/aa87d6af-a3f1-4fa5-8497-0f5eb7bf6932'
          : 'https://codex-reset.com/',
      };
    }
  }
  const nextChange = Math.min(...[...notices, ...timings].map(item => Date.parse(item.at)).filter(value => value > now));
  return { ...describe(latest), timings, nextChange, report, history: history.map(describe) };
}
