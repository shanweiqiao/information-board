import { setTimeout as pause } from 'node:timers/promises';
import { quotaProviders, refreshQuota, seedQuota } from '../site/src/live/quota-sources.mjs';
import { quotaView } from '../site/src/live/quota-view.mjs';
import { refreshOffers } from './claude-promotions.mjs';

const minute = 60_000;

export async function collectQuota(previous, fetcher = fetch) {
  return Object.fromEntries(await Promise.all(quotaProviders.map(async provider => {
    const cached = previous[provider]?.length ? previous[provider] : await seedQuota(provider, fetcher);
    const posts = await refreshQuota(provider, cached, fetcher);
    const records = provider === 'claude' ? await refreshOffers(posts, fetcher) : posts;
    return [provider, records];
  })));
}

// Match the displayed window, including date-only forecasts. A gift expiring
// or a promotion ending does not predict a new reset.
export function nearReset(snapshot, now) {
  return quotaProviders.some(provider => {
    const card = quotaView(snapshot[provider] || [], now, text => text, {}, provider);
    return card?.timings.some(({ kind, at }) => {
      if (!['latest', 'estimate', 'forecast'].includes(kind)) return false;
      const distance = Date.parse(at) - now;
      return distance <= 60 * minute && distance >= -(kind === 'forecast' ? 150 : 60) * minute;
    });
  });
}

// Cover delayed scheduler ticks near an expected reset. Leave the runner as
// soon as the snapshot changes so the publish step can start immediately.
export async function monitorQuota(previous, {
  follow = false, collect = collectQuota, now = Date.now, sleep = pause,
} = {}) {
  const stop = now() + 30 * minute;
  const initial = JSON.stringify(previous);
  for (;;) {
    const start = now();
    const next = await collect(previous);
    if (!quotaProviders.some(provider => next[provider]?.length)) throw new Error('No verified quota notices');
    if (!follow || JSON.stringify(next) !== initial || !nearReset(next, now())) return next;
    const nextCheck = Math.max(start + 2 * minute, now() + 1000);
    if (nextCheck > stop) return next;
    console.log('Upcoming or recent reset. Next background check at', new Date(nextCheck).toISOString());
    await sleep(nextCheck - now());
  }
}
