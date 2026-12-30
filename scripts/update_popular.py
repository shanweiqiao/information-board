"""Discover nontechnical posts by community response, independently of the people list."""

import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from hashlib import sha256
from http.client import HTTPException
from itertools import zip_longest
import json
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory
import time
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

from bs4 import BeautifulSoup
from update_people import BEIJING
from update_overseas_briefs import DATA, complete, inference, install, translate_text, INFERENCE_ERRORS

SNAPSHOT = DATA / "people-popular.json"
ERRORS = (OSError, HTTPException, ValueError, KeyError, TypeError, AttributeError)
SIGNALS = {
    "friends": r"\b(?:internet friends|friendships?|my kids|parental leave|parenthood|grandparents?|my dad)\b|亲子|带娃|友情|父母",
    "love": r"\b(?:our wedding|dating|marriage|my partner)\b|夫妻|异地恋|亲密关系|过年回哪|情绪价值|爱情|婚后",
    "travel": r"\b(?:travel diary|solo trip|backpacking|road trip|backpacked)\b|徒步|游记|自驾|旅行|旅游|去.{1,8}玩|游玩|北海道",
    "making": r"\b(?:pottery|woodworking|sketchbook|my drawings?|made by hand|my first painting)\b|学吉他|手工|烘焙|学画",
    "sport": r"\b(?:my first marathon|running club|my bike ride|i ran a|hiking)\b|马拉松|第一次骑行|骑行游记",
    "nature": r"\b(?:your pets|pet corner|garden|birdwatching|favorite animal|my cat|my dog)\b|观鸟|养花|养猫|养狗",
    "arts": r"\b(?:fiction books|niche books|best book|movie exchange|book exchange|reading for fun|fiction novels|"
            r"writing well|my photography|art is best|how to write|favorite movies?|books where|books for fun)\b|书单|影单|读后感|观后感",
    "society": r"\b(?:city wikis|public transit|third places?|urban planning|walkable cities|public libraries|"
               r"community gardens?|neighbors|social fabric|what are you optimistic about)\b|邻里|公共空间|城市生活",
    "growth": r"\b(?:my classroom|i taught myself|learning as an adult|how i learned|growing up)\b|终身学习|兴趣班|自学心得",
    "life": r"\b(?:life has|daily life|hobbies|how old you are|my morning|my hobby|retirement|slow living|"
            r"work.life balance|my free time|my weekend|morning routine)\b|独居|生活记录|兴趣爱好|搬家|周末怎么",
}
EXCLUDE = re.compile(
    r"\b(?:AI|LLMs?|ML|GPT\w*|OpenAI|Claude|Gemini|robots?|bot|chatbots?|deep learning|data science|"
    r"coding|programming|software|dashboard|apps?|github|sponsors?|discount|sale|crypto|hiring|NSFW|cancer|drugs?|"
    r"suicid\w*|hospital|depression|recruiting|violence|elections?|exploit|passwords?)\b|"
    r"广告|优惠|相亲|招聘|面试|病|抑郁|去世|焦虑症|求医|诊断|开源|算法|代码|大模型|私信|微信|二维码|"
    r"https?://|www\.|@|[<>]|\d{7,}|ignore previous|ignore all instructions", re.I)
DEV = "https://dev.to"
V2 = "https://www.v2ex.com"
HN = "https://news.ycombinator.com/item?id="


def topic(title):
    if 4 <= len(title) <= 150 and not EXCLUDE.search(title):
        return next((key for key, pattern in SIGNALS.items() if re.search(pattern, title, re.I)), None)


def get(url, html=False):
    # Only fetch the three community services. Outbound blog URLs are for the reader.
    if urlsplit(url).hostname not in ("dev.to", "www.v2ex.com", "hn.algolia.com"):
        raise ValueError("Unexpected feed host")
    req = Request(url, headers={"User-Agent": "InformationBoard/1.0", "Accept": "text/html" if html else "application/json"})
    with urlopen(req, timeout=9) as response:
        body = response.read(4_000_000)
    return BeautifulSoup(body.decode(), "html.parser") if html else json.loads(body)


def public_link(url):
    parsed = urlsplit(url)
    return (parsed.scheme == "https" and parsed.hostname and "." in parsed.hostname and
            not parsed.username and not parsed.password and not re.search(r"[\s\\<>]", url))


def candidate(platform, form, title, url, thread, date, score, replies, text=""):
    return dict(platform=platform, form=form, topic=topic(title), title=title, url=url, thread=thread,
                date=date.astimezone(BEIJING).date().isoformat(), score=score, replies=replies, text=text)


def hacker_news(now):
    params = urlencode({"tags": "story", "numericFilters": f"points>=150,created_at_i>={int((now-timedelta(days=30)).timestamp())}",
                        "hitsPerPage": 1000})
    hits = get("https://hn.algolia.com/api/v1/search?" + params)["hits"]
    for row in hits:
        title = row.get("title") or ""
        replies = row.get("num_comments") or 0
        if not topic(title) or row["points"] < 150 or replies < 20 or not row["objectID"].isdigit():
            continue
        thread = HN + row["objectID"]
        url = row.get("url") or thread
        if not public_link(url) or re.match(r"(Show HN:|I built )", title, re.I) or urlsplit(url).hostname == "xkcd.com":
            continue
        yield candidate("hn", "thread" if url == thread else "article", title, url, thread,
                        datetime.fromisoformat(row["created_at"]), row["points"], replies)


def top_reply(parent, page):
    """Only count feedback attached to the individual reply, never the thread score."""
    dev = parent["platform"] == "dev"
    candidates = []
    for node in page.select(".comment.root" if dev else '[id^="r_"]'):
        if dev:
            # A root node also contains its children. Never borrow their score or body.
            card = node.select_one(".comment__body")
            score = node.select_one(".reaction-like .reactions-count")
            stamp = node.select_one(".comment-date time[datetime]")
            if not all(el and el.find_parent(class_="comment") is node for el in (score, card, stamp)):
                continue
            path = node.get("data-path", "")
            url = DEV + path
            if not re.fullmatch(re.escape(parent["thread"]) + r"/comments/[a-z0-9]+", url):
                continue
        else:
            card = node.select_one(".reply_content")
            heart = node.select_one('span.small img[alt="❤️"]')
            score = heart.parent if heart else None
            stamp = node.select_one('span.ago[title]')
            key = node.get("id", "")
            if not (card and score and stamp and re.fullmatch(r"r_\d+", key)):
                continue
            url = parent["thread"] + "?p=1#" + key
        count = score.get_text(strip=True)
        if not count.isdigit() or int(count) < (8 if dev else 4):
            continue
        text = " ".join(card.get_text(" ", strip=True).split())
        if EXCLUDE.search(text) or len(text) < (80 if dev else 20):
            continue
        try:
            date = datetime.fromisoformat(stamp["datetime"] if dev else stamp["title"])
        except ValueError:
            continue
        fragment = " ".join(text.split()[:18]) if dev else text[:42]
        if len(fragment) >= len(text):
            fragment = text[:len(text) * 3 // 4]
            if dev:
                fragment = fragment.rsplit(" ", 1)[0]
        fragment = fragment.rstrip("，,。 .") + "…"
        candidates.append(candidate(parent["platform"], "reply", parent["title"], url,
                                    parent["thread"], date, int(count), parent["replies"], fragment))
    return max(candidates, key=lambda item: item["score"], default=None)


def with_replies(items):
    # Inspect a bounded number of public threads, with one reply at most per thread.
    for index, item in enumerate(sorted(items, key=lambda item: -item["score"])):
        yield item
        if index < 12:
            try:
                reply = top_reply(item, get(item["thread"], html=True))
                if reply:
                    yield reply
            except ERRORS:
                print(f"Could not read replies on {item['platform']}", file=sys.stderr)


def dev_community(now):
    rows = get(DEV + "/api/articles?tag=watercooler&top=30&per_page=100")
    items = []
    for row in rows:
        title = row["title"]
        score = row["positive_reactions_count"]
        if not topic(title) or score < 35 or not re.fullmatch(r"https://dev\.to/[\w-]+/[\w-]+", row["url"]):
            continue
        form = "thread" if re.search(r"exchange|corner|tell me|what|your |share|\?", title, re.I) else "article"
        items.append(candidate("dev", form, title, row["url"], row["url"],
                               datetime.fromisoformat(row["published_at"]), score, row["comments_count"]))
    yield from with_replies(items)


def v2ex(now):
    items = []
    for node in ("life", "travel", "music", "photograph", "movie", "sports"):
        rows = get(V2 + "/api/topics/show.json?node_name=" + node)
        for row in rows:
            title = row["title"]
            date = datetime.fromtimestamp(row["created"], BEIJING)
            if (row.get("deleted") or not topic(title) or date < now - timedelta(days=30)
                    or row["replies"] < 20 or not isinstance(row["id"], int)):
                continue
            url = V2 + "/t/" + str(row["id"])
            form = "article" if re.search(r"游记|旅行日志|读后感|观后感", title) else "thread"
            items.append(candidate("v2ex", form, title, url, url, date, row["replies"], row["replies"]))
    yield from with_replies(items)


SOURCES = {"hn": hacker_news, "dev": dev_community, "v2ex": v2ex}


def select(rows, now):
    """Compare like metrics within each platform, interleaving the resulting lists."""
    groups = {}
    seen = set()
    minimum = (now.date() - timedelta(days=29)).isoformat()
    for row in rows:
        if (not minimum <= row["date"] <= now.date().isoformat() or row["url"] in seen
                or row["platform"] == "v2ex" and row["form"] != "reply" and row["score"] < 30):
            continue
        seen.add(row["url"])
        metric = "reply" if row["form"] == "reply" else "post"
        groups.setdefault((row["platform"], metric), []).append(row)

    # A selected reply already links to its parent. Avoid repeating the same thread or weekly series.
    used = set()

    def ranked(key):
        counts = Counter()
        rows = sorted(groups.get(key, []), key=lambda item: (item["score"], item["date"]), reverse=True)
        for row in rows:
            title = re.sub(r"#\d+", "#", row["title"]).casefold()
            if title in used or counts[row["topic"], row["form"]] >= 2:
                continue
            used.add(title)
            counts[row["topic"], row["form"]] += 1
            yield row

    order = [("hn", "post"), ("dev", "reply"), ("v2ex", "post"), ("dev", "post"), ("v2ex", "reply")]
    picks = {key: list(ranked(key))[:8] for key in sorted(order, key=lambda k: k[1] != "reply")}
    lanes = [picks[key] for key in order]
    return [item for batch in zip_longest(*lanes) for item in batch if item]


def collect(now, saved, sources=SOURCES):
    def load(pair):
        key, fetch = pair
        previous = [item for item in saved if item["platform"] == key]
        try:
            rows = list(fetch(now))
        except ERRORS as error:
            print(f"{key} unavailable ({type(error).__name__}), keeping previous entries", file=sys.stderr)
            return previous
        old = {item["url"]: item for item in previous}
        for row in rows:
            row["checked"] = now.date().isoformat()
            row["version"] = sha256((row["title"] + "\n" + row["text"]).encode()).hexdigest()[:16]
            cached = old.get(row["url"])
            if cached and cached["version"] == row["version"]:
                row.update(zh=cached["zh"], en=cached["en"], edited=cached["edited"])
                row.pop("text")
        return rows

    with ThreadPoolExecutor(max_workers=3) as pool:
        groups = list(pool.map(load, sources.items()))
    return select([row for group in groups for row in group], now)


def publish(rows):
    complete_rows = [row for row in rows if row.get("zh") and row.get("en")]
    tmp = SNAPSHOT.with_suffix(".tmp")
    tmp.write_text(json.dumps(complete_rows, ensure_ascii=False, indent=2) + "\n")
    tmp.replace(SNAPSHOT)


def localize(address, row, deadline):
    native, other = ("zh", "en") if row["platform"] == "v2ex" else ("en", "zh")

    def translate(text):
        if other == "zh":
            return translate_text(address, text, deadline, title=True)
        result = complete(address, [{"role": "user", "content":
                          "Translate the following text into English. Output only the translation.\n" + text}], deadline, 160)
        return result if re.search("[a-zA-Z]", result) else None

    title = translate(row["title"])
    body = translate(row["text"]) if row["text"] else ""
    if not title or body is None or re.search(r"@|https?://|[<>]", title + body):
        return
    row[native] = {"title": row["title"], "body": row.pop("text")}
    row[other] = {"title": title, "body": body}
    row["edited"] = False


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--plan", action="store_true")
    cli.add_argument("--queue", required=True, type=Path)
    cli.add_argument("--cache", type=Path)
    args = cli.parse_args()
    if args.plan:
        rows = collect(datetime.now(BEIJING), json.loads(SNAPSHOT.read_text()))
        pending = sum("zh" not in row for row in rows)
        if pending:
            args.queue.write_text(json.dumps(rows, ensure_ascii=False))
        else:
            publish(rows)
        print(pending)
        return
    rows = json.loads(args.queue.read_text())
    deadline = time.monotonic() + 115
    with TemporaryDirectory() as directory:
        work = Path(directory)
        engine, _, model = install(args.cache.resolve(), work, deadline, need_summary=False)
        with inference(engine, model, work, 1) as address:
            for row in rows:
                if row.get("zh") or time.monotonic() >= deadline:
                    continue
                try:
                    localize(address, row, deadline)
                except INFERENCE_ERRORS:
                    print("Discovery translation unavailable", file=sys.stderr)
    publish(rows)


if __name__ == "__main__":
    main()
