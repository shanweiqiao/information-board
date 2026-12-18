const sources = { openai: ['openai.com'], anthropic: ['www.anthropic.com', 'claude.com'] };
const order = { research: 1, product: 2, preview: 3, model: 4 };

// Apply the same URL checks and category precedence at build time and after polling.
export function officialNews(feeds, provider) {
  const byUrl = new Map();
  for (const feed of feeds) {
    if (feed?.provider !== provider || !Array.isArray(feed.items)) continue;
    for (const item of feed.items) {
      if (!item || typeof item.title !== 'string' || !item.title.trim() || !Object.hasOwn(order, item.kind)
          || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) continue;
      let url;
      try { url = new URL(item.url); } catch { continue; }
      if (url.protocol !== 'https:' || !sources[provider]?.includes(url.host) || url.username || url.password) continue;
      const key = url.origin + url.pathname.replace(/\/+$/, '');
      const previous = byUrl.get(key);
      if (!previous || order[item.kind] > order[previous.kind]) byUrl.set(key, item);
    }
  }
  return [...byUrl.values()].sort((a, b) => b.date.localeCompare(a.date));
}

export function newsTitle(item, english) {
  return !english && typeof item.titleZh === 'string' && item.titleZh.trim() ? item.titleZh : item.title;
}
