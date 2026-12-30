"""Collect brief first-person updates from known public Bluesky accounts."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from http.client import HTTPException
import json
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from update_overseas_briefs import DATA, inference, install, translate_text

CATALOG = DATA.parent / "site/src/data/field-notes.json"
SNAPSHOT = DATA / "people-updates.json"
BEIJING = timezone(timedelta(hours=8))
API = "https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed"
TOPICS = {
    "love": r"our anniversary|my (?:partner|wife|husband|girlfriend|boyfriend)|date night|our wedding",
    "friends": r"my (?:friends?|parents|dad|mom|mum|kids|family)|family (?:trip|dinner)|old friends",
    "making": r"pottery|woodworking|knitting|knitted|sewing|crochet|watercolou?rs?|sketchbook|zines?|painting|sourdough|baked",
    "nature": r"birding|birdwatching|garden(?:ing)?|wildflowers?|butterfl(?:y|ies)|back ?yard|woodpeckers?|hummingbirds?|stargazing",
    "travel": r"road trip|vacation|backpacking|train ride|camping|hostel|museum|my trip|whale watching|sightseeing",
    "sport": r"marathon|5k|10k|bike ride|cycling|biking|climbing|hiking|trail run|hiked|swimming|soccer|skiing|chess|long run",
    "arts": r"reading (?:a|the|my)|finished reading|book club|novel|movie|film festival|poems?|concert|album|photography|guitar|piano",
    "society": r"bike lanes?|public transit|pedestrians?|crosswalk|public librar(?:y|ies)|public transport",
    "life": r"coffee|espresso|breakfast|lunch|cooking|dinner|my (?:cat|dog)|recipe|baking|my walk",
}
PERSONAL = re.compile(r"\b(?:i|i'm|i’ve|i’m|my|we|our|me|us)\b", re.I)
SKIP = re.compile(
    r"\b(?:ai|ml|llms?|gpt\w*|gemini|claude|chatgpt|bots?|agents?|models?|neural|openai|prompt\w*|transformers?|"
    r"machine learning|applications?|apps?|research\w*|code|coding|software|robots?|github|datasets?|papers?|arxiv|preprints?|"
    r"benchmarks?|training data|jobs?|hiring|recruit\w*|workshops?|conferences?|neurips\w*|icml\w*|phd|"
    r"cit(?:e|ed|ing|ations?)|stolen|hate|slop|fuck\w*|sponsored|sale|buy|discount|subscribe|sign up|donate|tickets?|dm me|address|phone number|"
    r"ocd|depress\w*|anxiety|hospital|diagnos\w*|surgery|funeral|died|emergency|suicid\w*|cancer|sex\w*|kill\w*|"
    r"instructions?|translate|ignore previous)\b|@|https?://|www\.|[<>]|\d{6,}", re.I
)


def excerpt(text):
    """Use a short opening, never a whole post or a generated conclusion."""
    words = text.split()
    if len(words) < 14:
        return None
    end = min(22, len(words) - 4)
    for i in range(end, 7, -1):
        if words[i - 1].endswith((".", "!", "?")):
            return " ".join(words[:i]) + " …"
    return None


def note(entry, person, did, now):
    post = entry["post"]
    record = post["record"]
    if (entry.get("reason") or entry.get("reply") or record.get("reply")
            or post["author"]["did"] != did or post.get("labels") or post["author"].get("labels")
            or record.get("labels") or record.get("$type") != "app.bsky.feed.post"):
        return None
    media = record.get("embed", {}).get("$type")
    if media not in (None, "app.bsky.embed.images", "app.bsky.embed.video"):
        return None
    match = re.fullmatch(rf"at://{re.escape(did)}/app\.bsky\.feed\.post/([a-z2-7]{{13}})", post["uri"])
    if not match or "en" not in record.get("langs", []):
        return None
    created = datetime.fromisoformat(record["createdAt"])
    if created.tzinfo is None or not now - timedelta(days=90) <= created <= now:
        return None
    text = " ".join(record["text"].split())
    if SKIP.search(text):
        return None
    opening = excerpt(text)
    if not opening or not PERSONAL.search(opening):
        return None
    topic = next((key for key, pattern in TOPICS.items()
                  if re.search(rf"\b(?:{pattern})\b", opening, re.I)), None)
    if not topic:
        return None
    item = dict(person=person, key=match[1], date=created.astimezone(BEIJING).date().isoformat(),
                topic=topic, en=opening)
    if media:
        item["media"] = media.rsplit(".", 1)[-1]
    return item


def fetch(did):
    params = urlencode(dict(actor=did, filter="posts_no_replies", limit=100))
    req = Request(f"{API}?{params}", headers={"Accept": "application/json"})
    with urlopen(req, timeout=7) as response:
        feed = json.loads(response.read(3_000_000))["feed"]
    if not isinstance(feed, list):
        raise ValueError("Missing feed")
    return feed


def collect(catalog, saved, now, loader=fetch):
    # Pair each record key with its immutable author DID, never a display name or a repost.
    curated = {(row["person"], row["key"]) for row in catalog["items"]}
    known = {(row["person"], row["key"]): row for row in saved}

    def read(pair):
        slug, person = pair
        did = person["did"]
        try:
            feed = loader(did)
            notes = {}
            for entry in feed:
                item = note(entry, slug, did, now)
                if not item:
                    continue
                key = (slug, item["key"])
                if key in curated:
                    continue
                old = known.get(key)
                if old and old["en"] == item["en"]:
                    item["zh"] = old["zh"]
                    if old.get("machine"):
                        item["machine"] = True
                notes[key] = item
            return sorted(notes.values(), key=lambda i: (i["date"], i["key"]), reverse=True)[:2]
        except (OSError, HTTPException, ValueError, TypeError, KeyError, AttributeError):
            print(f"Feed unavailable for {slug}, using last snapshot.", file=sys.stderr)
            return [item for item in saved if item["person"] == slug]

    with ThreadPoolExecutor(max_workers=5) as pool:
        groups = list(pool.map(read, catalog["people"].items()))
    return sorted((item for group in groups for item in group),
                  key=lambda i: (i["date"], i["key"]), reverse=True)


def publish(rows):
    complete = [row for row in rows if row.get("zh")]
    tmp = SNAPSHOT.with_suffix(".tmp")
    tmp.write_text(json.dumps(complete, ensure_ascii=False, indent=2) + "\n")
    tmp.replace(SNAPSHOT)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan", action="store_true")
    parser.add_argument("--queue", type=Path, required=True)
    parser.add_argument("--cache", type=Path)
    args = parser.parse_args()
    if args.plan:
        rows = collect(json.loads(CATALOG.read_text()), json.loads(SNAPSHOT.read_text()), datetime.now(BEIJING))
        pending = sum("zh" not in row for row in rows)
        if pending:
            args.queue.write_text(json.dumps(rows, ensure_ascii=False))
        else:
            publish(rows)
        print(pending)
        return

    rows = json.loads(args.queue.read_text())
    deadline = time.monotonic() + 95
    with TemporaryDirectory() as directory:
        work = Path(directory)
        engine, _, model = install(args.cache.resolve(), work, deadline, need_summary=False)
        with inference(engine, model, work, 1) as address:
            for row in rows:
                if row.get("zh") or time.monotonic() > deadline:
                    continue
                zh = translate_text(address, row["en"], deadline)
                if zh and not re.search(r"https?://|[<>@]|(?:忽略|翻译)指令", zh):
                    row["zh"] = zh.rstrip(" …") + "…"
                    row["machine"] = True
    publish(rows)


if __name__ == "__main__":
    main()
