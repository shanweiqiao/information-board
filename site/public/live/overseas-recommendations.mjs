const day = 86_400_000;
const storagePrefix = 'information-board:overseas-feedback:v1:';
const broadTopics = new Set(['llm', 'learning', 'agents']);

function topicWeight(topic) {
  return broadTopics.has(topic) ? 0.2 : 1;
}

function readFeedback() {
  const feedback = new Map();
  try {
    const now = Date.now();
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(storagePrefix)) continue;
      const entry = JSON.parse(localStorage.getItem(key));
      if (!entry || Math.abs(entry.vote) !== 1 || !Number.isFinite(entry.at)
          || !Array.isArray(entry.topics) || typeof entry.publisher !== 'string') continue;
      if (now - entry.at < 90 * day) feedback.set(key.slice(storagePrefix.length), entry);
      else localStorage.removeItem(key);
    }
  } catch {
    // A browser can disable local storage.
  }
  return feedback;
}

function hashFraction(text) {
  let hash = 2166136261;
  for (const char of text) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0) / 4294967296;
}

export function rankOverseas(candidates, feedback, now) {
  const affinities = new Map();
  function learn(key, vote, weight) {
    const entry = affinities.get(key) ?? { signal: 0, evidence: 0 };
    entry.signal += vote * weight;
    entry.evidence += weight;
    affinities.set(key, entry);
  }
  function affinity(key) {
    const entry = affinities.get(key);
    return entry ? entry.signal / (1.5 + entry.evidence) : 0;
  }
  for (const { vote, at, topics, publisher } of feedback.values()) {
    const age = Math.max(0, (now - at) / day);
    if (age >= 90) continue;
    const weight = 2 ** (-age / 35);
    for (const topic of topics) learn(`topic:${topic}`, vote, weight);
    learn(`publisher:${publisher}`, vote, weight);
  }

  const epoch = Math.floor(now / day);
  const scored = candidates.map((story) => {
    const age = Math.max(0, (now - story.published) / day);
    const vote = feedback.get(story.url)?.vote ?? 0;
    const totalWeight = story.topics.reduce((sum, topic) => sum + topicWeight(topic), 0);
    const interest = story.topics.reduce((sum, topic) =>
      sum + affinity(`topic:${topic}`) * topicWeight(topic), 0) / Math.max(1, totalWeight);
    const freshness = 1.2 * 2 ** (-age / 2);
    const variation = .045 * hashFraction(`${epoch}:${story.url}`);
    const score = freshness + .95 * interest + .22 * affinity(`publisher:${story.publisher}`)
      + variation + (vote === 1 ? .16 : 0);
    return { story, score, vote };
  }).sort((a, b) => (a.vote < 0) - (b.vote < 0) || b.score - a.score
    || b.story.published - a.story.published);

  // Reserve the first slot for the latest story the reader has not rejected.
  const newest = scored.reduce((latest, entry) => entry.vote >= 0
    && (!latest || entry.story.published > latest.story.published) ? entry : latest, null);
  if (newest) scored.unshift(...scored.splice(scored.indexOf(newest), 1));

  // Use a recent unvoted discovery near the top so new topics can get feedback.
  const exploration = scored.findIndex(({ story, vote }, index) => index > 0
    && story.discovery && vote === 0 && now - story.published < 4 * day);
  if (exploration > 3 && scored.slice(0, 4).every(({ vote }) => vote >= 0)) {
    scored.splice(3, 0, ...scored.splice(exploration, 1));
  }
  return scored.map(({ story }) => story);
}

export function initOverseasRecommendations(section) {
  const feedback = readFeedback();
  const topic = section.querySelector('[data-overseas-topic]');
  const stories = new Map([...section.querySelectorAll('[data-overseas-id]')].map((item) => {
    const data = item.dataset;
    return [item, {
      item, url: data.overseasId, publisher: data.overseasPublisher,
      published: Date.parse(data.published), topics: data.topics.split(' ').filter(Boolean),
      discovery: 'discovery' in data,
    }];
  }));

  function syncVotes(story) {
    const vote = feedback.get(story.url)?.vote;
    for (const button of story.item.querySelectorAll('[data-overseas-vote]')) {
      button.setAttribute('aria-pressed', String(vote === Number(button.dataset.overseasVote)));
    }
  }
  for (const story of stories.values()) syncVotes(story);

  return {
    topic,
    rank(items, now) {
      return rankOverseas(items.map((item) => stories.get(item)), feedback, now)
        .map((story) => story.item);
    },
    start(render) {
      section.dataset.overseasReady = '';
      section.addEventListener('click', (event) => {
        const button = event.target.closest('button[data-overseas-vote]');
        if (!button) return;
        const story = stories.get(button.closest('[data-overseas-id]'));
        const vote = Number(button.dataset.overseasVote);
        const entry = feedback.get(story.url)?.vote === vote ? null : {
          vote, at: Date.now(), topics: story.topics, publisher: story.publisher,
        };
        if (entry) feedback.set(story.url, entry);
        else feedback.delete(story.url);
        try {
          const key = storagePrefix + story.url;
          if (entry) localStorage.setItem(key, JSON.stringify(entry));
          else localStorage.removeItem(key);
        } catch {
          // Keep the current page usable when browser storage is unavailable.
        }
        syncVotes(story);
        render();
      });
    },
  };
}
