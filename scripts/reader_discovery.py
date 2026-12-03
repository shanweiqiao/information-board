"""Sample LLM stories outside the configured feeds from the public HN index."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
import json
import random
import re
from urllib.parse import urlencode, urlsplit
from zoneinfo import ZoneInfo


QUERIES = ("LLM", "language model", "coding agent", "LLM inference",
           "LLM evaluation", "model weights", "voice agent", "speculative decoding")
LLM_TITLE = re.compile(
    r"\b(?:LLMs?|language models?|coding agents?|agentic coding|"
    r"voice agents?|speculative decoding|mixture[ -]of[ -]experts|vLLM|llama\.cpp|"
    r"OpenAI|GPT[ -]?\d|ChatGPT|Codex|Anthropic|Claude|Gemini|DeepSeek|Qwen|Mistral|"
    r"open[ -]weights?|model weights?)\b", re.I,
)
SKIP_HOSTS = {"arxiv.org", "news.ycombinator.com", "x.com", "twitter.com"}


def hn_items(source, now, known_urls, configured_hosts, *, fetch, date, clean, canonical, key_for):
    cutoff = now - timedelta(days=7)
    seed = now.astimezone(ZoneInfo(source["zone"])).date().isoformat()
    rng = random.Random(seed)
    queries = list(QUERIES)
    rng.shuffle(queries)

    def collect(query):
        params = urlencode({
            "query": query, "tags": "story", "hitsPerPage": 25,
            "numericFilters": f"created_at_i>{int(cutoff.timestamp())}",
        })
        try:
            payload, _ = fetch(f"https://hn.algolia.com/api/v1/search_by_date?{params}", {"hn.algolia.com"})
            hits = json.loads(payload)["hits"]
        except (OSError, ValueError, KeyError) as exc:
            return [], exc
        stories = []
        for hit in hits:
            title = clean(hit.get("title"))
            published = date(hit.get("created_at"))
            discussion = str(hit.get("objectID", ""))
            if not (LLM_TITLE.search(title) and published and cutoff < published <= now
                    and discussion.isdecimal() and hit.get("url")):
                continue
            try:
                url = canonical(hit["url"])
                parts = urlsplit(url)
                host = parts.hostname.removeprefix("www.") if parts.hostname else ""
                if (not host or host in SKIP_HOSTS or host in configured_hosts
                        or parts.username or parts.password or parts.port not in (None, 443)
                        or parts.path.casefold().endswith((".pdf", ".epdf", ".zip"))):
                    continue
            except ValueError:
                continue
            key = key_for(url)
            if key not in known_urls:
                stories.append((host, key, {
                    "title": title, "url": url, "published": published,
                    "description": clean(hit.get("story_text"))[:2000],
                    "discussionId": discussion,
                }))
        return stories, None

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(collect, queries))
    if all(error for _, error in results):
        raise ValueError(f"Hacker News search unavailable: {results[0][1]}")

    # Use one current candidate per query before giving another slot to the same topic.
    seen = set(known_urls)
    seen_titles = set()
    hosts = {}
    for stories, _ in results:
        current = stories[:8]
        rng.shuffle(current)
        for host, key, item in current:
            title_key = item["title"].casefold()
            if key in seen or title_key in seen_titles or hosts.get(host, 0) >= 2:
                continue
            seen.add(key)
            seen_titles.add(title_key)
            hosts[host] = hosts.get(host, 0) + 1
            yield item
            break
