"""Update the reading page from public sources at each source's local midnight."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from html import unescape
import json
from pathlib import Path
import re
from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit, urlunsplit
from urllib.request import Request, urlopen
from xml.etree import ElementTree
from zoneinfo import ZoneInfo

from bs4 import BeautifulSoup


DATA = Path(__file__).resolve().parents[1] / "data"
WEEK = timedelta(days=7)
ATOM = "{http://www.w3.org/2005/Atom}"
TOPICS = {
    "conditional": r"conditional (?:comput|rout)|adaptive (?:comput|depth|inference|routing)|dynamic (?:depth|token pruning|layer skipping)|动态计算|条件计算",
    "moe": r"\bmoe\b|mixture[\s-]of[\s-]experts?|expert rout|稀疏专家|混合专家|专家路由",
    "early-exit": r"early[\s-]+exit|layer skipping|提前退出|早退|动态跳层",
    "audio": r"audio[-\s](?:language|model|llm|generation|reasoning|understanding|encoder)|(?:speech|spoken)[-\s](?:language|model|llm|recognition|synthesis|generation|reasoning|understanding)|text-to-speech|speech-to-speech|\basr\b|\btts\b|语音识别|语音合成|语音模型|音频模型|音频大模型|语音大模型",
    "loop": r"recurrent[\s-]depth|\b(?:loopmoe|looptitan)\b|\blooped\b|looping transformer|loop(?:ing)?\s+(?:language|model|layers?)|shared[-\s]depth|test.time recurrence|循环深度|循环模型|循环计算",
    "llm": r"\bllms?\b|language model|foundation model|large multimodal|vision.language|deep research agent|\bqwen\b|\bdeepseek\b|\b(?:cell)?gemma\b|\btransformers?\b|大模型|语言模型|千问",
    "learning": r"deep learning|neural (?:networks?|architecture)|representation learning|reinforcement learning|\bfinetun|fine.tun|\bdiffusion\b|深度学习|神经网络|强化学习|大模型|语言模型",
}
ORIGINAL_DOMAINS = {
    "ai.meta.com", "allenai.org", "anthropic.com", "bair.berkeley.edu",
    "deepmind.google", "huggingface.co", "lilianweng.github.io",
    "magazine.sebastianraschka.com", "openai.com", "pytorch.org", "qwen.ai",
    "research.google", "simonwillison.net", "spaces.ac.cn", "vllm.ai",
}


def clean(value):
    text = value or ""
    if "<" in text:
        text = BeautifulSoup(text, "html.parser").get_text(" ", strip=True)
    return " ".join(unescape(text).split())


def fetch(url):
    request = Request(url, headers={"User-Agent": "PersonalReadingBoard/1.0"})
    with urlopen(request, timeout=12) as response:
        content = response.read(8_000_001)
        if len(content) > 8_000_000:
            raise ValueError("response exceeds 8 MB")
        return content, response.url


def read_json(url):
    return json.loads(fetch(url)[0])


def date(value):
    if not value:
        return None
    try:
        result = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        try:
            result = parsedate_to_datetime(value)
        except (ValueError, TypeError):
            return None
    return result.replace(tzinfo=result.tzinfo or timezone.utc).astimezone(timezone.utc)


def stamp(value):
    return value.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def canonical(url):
    parts = urlsplit(url)
    if parts.scheme != "https" or not parts.hostname:
        return ""
    # Keep content identifiers and public share parameters.
    params = [(key, value) for key, value in parse_qsl(parts.query)
              if not key.startswith("utm_") and key not in {"fbclid", "gclid", "ref"}]
    path = re.sub(r"v\d+$", "", parts.path) if parts.hostname == "arxiv.org" else parts.path
    return urlunsplit(("https", parts.netloc, path, urlencode(params), ""))


def feed_link(feed, link):
    if not link or not link.strip():
        return ""
    resolved = urlsplit(urljoin(feed, link.strip()))
    if resolved.scheme == "http" and resolved.hostname in {urlsplit(feed).hostname, "mp.weixin.qq.com"}:
        resolved = resolved._replace(scheme="https")
    return canonical(resolved.geturl())


def feed_items(source):
    raw, final_url = fetch(source["feed"])
    root = ElementTree.fromstring(raw)
    for entry in root.findall("./channel/item"):
        yield {
            "title": clean(entry.findtext("title")),
            "url": feed_link(final_url, entry.findtext("link")),
            "published": date(entry.findtext("pubDate") or entry.findtext("{http://purl.org/dc/elements/1.1/}date")),
            "description": entry.findtext("description") or "",
            "original": entry.findtext("title") or "",
        }
    for entry in root.findall(f"{ATOM}entry"):
        link = next((link.get("href") for link in entry.findall(f"{ATOM}link")
                     if link.get("rel", "alternate") == "alternate"), "")
        yield {
            "title": clean(entry.findtext(f"{ATOM}title")),
            "url": feed_link(final_url, link),
            "published": date(entry.findtext(f"{ATOM}published") or entry.findtext(f"{ATOM}updated")),
            "description": entry.findtext(f"{ATOM}summary") or "",
        }


def within_week(value, now):
    return value is not None and now - WEEK < value <= now


def matching_topics(title, description=""):
    return [term for term, pattern in TOPICS.items()
            if re.search(pattern, title + " " + description, re.IGNORECASE)]


def article_date(soup):
    for key in ("article:published_time", "og:published_time", "datePublished", "DC.date.issued",
                "citation_publication_date", "citation_date", "pubdate"):
        meta = soup.find("meta", attrs={"property": key}) or soup.find("meta", attrs={"name": key})
        if meta and (published := date(meta.get("content"))):
            return published
    for script in soup.find_all("script", type="application/ld+json"):
        match = re.search(r'"datePublished"\s*:\s*"([^"]+)"', script.get_text())
        if match and (published := date(match[1])):
            return published
    time = soup.select_one('time[itemprop="datePublished"][datetime], article time[datetime]')
    return date(time.get("datetime")) if time else None


def hacker_news_items(source, now):
    def original(story_id):
        try:
            story = read_json(f"https://hacker-news.firebaseio.com/v0/item/{story_id}.json")
            if not story or not story.get("url") or not story.get("title"):
                return None
            link = canonical(story["url"])
            host = urlsplit(link).hostname
            if not host or host.removeprefix("www.") not in ORIGINAL_DOMAINS:
                return None
            if not within_week(datetime.fromtimestamp(story["time"], timezone.utc), now):
                return None
            raw, final_url = fetch(link)
            if (urlsplit(final_url).hostname or "").removeprefix("www.") not in ORIGINAL_DOMAINS:
                return None
            soup = BeautifulSoup(raw.decode("utf-8", errors="replace"), "html.parser")
            headline = soup.find("meta", property="og:title")
            description = soup.find("meta", property="og:description")
            return {
                "title": clean(headline.get("content")) if headline else clean(story["title"]),
                "url": canonical(final_url), "published": article_date(soup),
                "description": description.get("content", "") if description else "",
            }
        except (ValueError, KeyError, OSError):
            return None

    with ThreadPoolExecutor(max_workers=12) as pool:
        return [item for item in pool.map(original, read_json(source["feed"])[:60]) if item]


def x_items(source, now):
    handle = source["handle"]
    candidates = [item for item in feed_items(source)
                  if within_week(item["published"], now)
                  and not item["original"].startswith(("RT @", "R to @"))][:9]
    verified = []
    for item in candidates:
        path = urlsplit(item["url"]).path
        match = re.fullmatch(fr"/{handle}/status/(\d+)(?:/m)?/?", path, re.IGNORECASE)
        if not match:
            continue
        link = f"https://x.com/{handle}/status/{match[1]}"
        try:
            embed = read_json("https://publish.x.com/oembed?" + urlencode({"url": link, "omit_script": "true"}))
        except (OSError, ValueError):
            continue
        author = urlsplit(embed.get("author_url", ""))
        if (author.hostname not in {"x.com", "twitter.com"} or author.path.strip("/").lower() != handle.lower()
                or urlsplit(embed.get("url", "")).path.rstrip("/").lower() != urlsplit(link).path.lower()):
            continue
        post = BeautifulSoup(embed.get("html", ""), "html.parser").find("p")
        if not post:
            continue
        title = " ".join(post.get_text(" ", strip=True).split())
        excerpt = " ".join(title.split()[:20])
        published = datetime.fromtimestamp(((int(match[1]) >> 22) + 1288834974657) / 1000, timezone.utc)
        # Use the publication day exposed by the index when it agrees with the official post ID.
        if abs(published - item["published"]) > timedelta(minutes=5):
            continue
        verified.append({
            "title": excerpt[:145].rstrip() + ("…" if len(title) > min(len(excerpt), 145) else ""),
            "url": link, "published": published, "description": title,
        })
    return verified


def public_post_items(source, now):
    for post in source.get("posts", []):
        # Entries are curated links to author posts, with a date checked against the original.
        published = date(post.get("publishedAt"))
        if not within_week(published, now):
            continue
        url = canonical(post["url"])
        platform = urlsplit(source["url"]).hostname
        if urlsplit(url).hostname != platform:
            continue
        try:
            raw, final_url = fetch(url)
        except OSError:
            continue
        if urlsplit(final_url).hostname != platform:
            continue
        soup = BeautifulSoup(raw, "html.parser")
        meta = soup.find("meta", property="og:title")
        title = clean(meta.get("content")) if meta else ""
        if title and clean(post["title"]) in title:
            yield {"title": clean(post["title"]), "url": url, "published": published}


def wechat_items(source, now):
    for item in feed_items(source):
        parts = urlsplit(item["url"])
        params = dict(parse_qsl(parts.query))
        if (parts.hostname != "mp.weixin.qq.com" or parts.path != "/s"
                or params.get("__biz") != source["account"] or not within_week(item["published"], now)):
            continue
        if not all(params.get(key) for key in ("mid", "idx", "sn")):
            continue
        text = item["title"] + " " + clean(item["description"])
        if re.search(r"转载|来源[：:]|来源于|转自", text):
            continue
        item["url"] = "https://mp.weixin.qq.com/s?" + urlencode({
            key: params[key] for key in ("__biz", "mid", "idx", "sn")
        })
        yield item


def library_items(source):
    if source.get("type") == "courses":
        raw, final_url = fetch(source["url"])
        soup = BeautifulSoup(raw, "html.parser")
        courses = []
        for link in soup.select("a[href]"):
            term = re.fullmatch(r"(20\d\d)\s+(Spring|Fall)", link.get_text(" ", strip=True))
            if not term:
                continue
            url = canonical(urljoin(final_url, link["href"]))
            names = {"ml": "机器学习", "genai-ml": "生成式 AI 与机器学习"}
            path = urlsplit(url).path.lower().split("/")
            if len(path) < 4 or path[2] not in names:
                continue
            label = "春季" if term[2] == "Spring" else "秋季"
            courses.append((term[1], term[2] == "Fall", {
                "title": f"{names[path[2]]} · {term[1]} {label}", "url": url,
            }))
        return [item for _, _, item in sorted(courses, key=lambda row: row[:2], reverse=True)[:3]]

    items = sorted(feed_items(source), key=lambda item: item["published"] or datetime.min.replace(tzinfo=timezone.utc), reverse=True)
    output = []
    for item in items:
        if not item["url"] or not item["title"]:
            continue
        record = {"title": item["title"], "url": item["url"]}
        if item["published"]:
            local = item["published"].astimezone(ZoneInfo(source["zone"]))
            record["date"] = local.date().isoformat()
        output.append(record)
        if len(output) == 3:
            break
    return output


def archive_items(source, now):
    try:
        raw, final_url = fetch(source["archive"])
    except OSError as exc:
        print(f'{source["id"]} recent archive: {exc}', flush=True)
        return
    soup = BeautifulSoup(raw.decode("utf-8", errors="replace"), "html.parser")
    zone = ZoneInfo(source["zone"])
    announced = None
    for node in soup.select("dl > h3, dl > dt"):
        if node.name == "h3":
            heading = node.get_text(" ", strip=True).split("(", 1)[0].strip()
            try:
                announced = datetime.strptime(heading, "%a, %d %b %Y").replace(tzinfo=zone)
            except ValueError:
                announced = None
            continue
        if not within_week(announced, now):
            continue
        link = node.select_one('a[title="Abstract"][href^="/abs/"]')
        summary = node.find_next_sibling("dd")
        title = summary.select_one(".list-title") if summary else None
        if link and title:
            headline = title.get_text(" ", strip=True).removeprefix("Title: ")
            if set(matching_topics(headline)) - {"llm", "learning"}:
                yield {"title": headline, "url": feed_link(final_url, link["href"]), "published": announced}


def stream_items(source, now, include_archive=False):
    collectors = {
        "x": x_items, "hacker-news": hacker_news_items, "wechat": wechat_items, "public-posts": public_post_items,
    }
    collector = collectors.get(source.get("type"))
    items = collector(source, now) if collector else feed_items(source)
    matches = []
    for item in items:
        if not item["url"] or not item["title"] or not within_week(item["published"], now):
            continue
        # Include abstracts for specialist tags, without matching only broad background terms.
        title_tags = matching_topics(item["title"])
        more_tags = matching_topics("", clean(item.get("description", "")))
        tags = list(dict.fromkeys(title_tags + [tag for tag in more_tags if tag not in {"llm", "learning"}]))
        if source.get("type") == "wechat" and "llm" in more_tags and "llm" not in tags:
            tags.append("llm")
        if tags:
            matches.append({
                "url": item["url"], "title": item["title"], "source": source["id"],
                "publishedAt": stamp(item["published"]), "topics": tags,
            })
    specialist = set(TOPICS) - {"llm", "learning"}
    matches.sort(key=lambda item: (item["publishedAt"], len(specialist.intersection(item["topics"]))), reverse=True)
    selected = matches[:source.get("limit", 8)]
    if include_archive and source.get("archive"):
        present = {item["url"] for item in selected}
        for item in list(archive_items(source, now))[:12]:
            if item["url"] not in present:
                selected.append({
                    "url": item["url"], "title": item["title"], "source": source["id"],
                    "publishedAt": stamp(item["published"]), "topics": matching_topics(item["title"]),
                })
    return selected


def due(source, checks, now, force):
    local_day = now.astimezone(ZoneInfo(source["zone"])).date().isoformat()
    return force or checks.get(source["id"], {}).get("localDay") != local_day


def update(config, previous, now, force=False):
    catalog = dict(previous.get("catalog", {}))
    checks = dict(previous.get("checks", {}))
    stream = {
        item["url"]: {**item, "publishedAt": stamp(date(item["publishedAt"]))}
        for item in previous.get("stream", []) if within_week(date(item["firstSeenAt"]), now)
    }
    sources = [(source, "library") for source in config["library"] if "zone" in source]
    sources += [(source, "stream") for source in config["stream"]
                if source.get("type") != "public-posts" or source.get("posts")]
    sources += [(source, "stream") for source in config["library"] if "channel" in source]
    sections = {}
    for source, section in sources:
        sections.setdefault(source["id"], (source, []))[1].append(section)

    def collect(task):
        source, purposes = task
        try:
            reading = library_items(source) if "library" in purposes else None
            updates = stream_items(source, now, force or source["id"] not in checks) if "stream" in purposes else []
            return source, reading, updates
        except (OSError, ValueError, ElementTree.ParseError) as exc:
            print(f'{source["id"]}: {exc}', flush=True)
            return source, None, None

    tasks = [task for task in sections.values() if due(task[0], checks, now, force)]
    with ThreadPoolExecutor(max_workers=10) as pool:
        for source, reading, fresh in pool.map(collect, tasks):
            if fresh is None:
                continue
            sid = source["id"]
            checks[sid] = {
                "localDay": now.astimezone(ZoneInfo(source["zone"])).date().isoformat(),
                "checkedAt": stamp(now),
            }
            if reading:
                catalog[sid] = reading
            for item in fresh:
                seen = stream.get(item["url"])
                if seen:
                    item["firstSeenAt"] = seen["firstSeenAt"]
                    item["topics"] = list(dict.fromkeys(seen["topics"] + item["topics"]))
                    if seen["source"] == "hn":
                        item["source"] = seen["source"]
                else:
                    item["firstSeenAt"] = stamp(now)
                stream[item["url"]] = item
            print(f"{sid}: {len(reading or [])} library entries, {len(fresh)} updates", flush=True)

    return {
        "catalog": catalog, "checks": checks,
        "stream": sorted(stream.values(), key=lambda item: (item["publishedAt"], item["url"]), reverse=True),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--force", action="store_true", help="check all public sources now")
    args = parser.parse_args()
    path = DATA / "reader.json"
    config = json.loads((DATA / "reader-sources.json").read_text())
    previous = json.loads(path.read_text()) if path.exists() else {}
    updated = update(config, previous, datetime.now(timezone.utc), args.force)
    if updated != previous:
        temporary = path.with_suffix(".json.tmp")
        temporary.write_text(json.dumps(updated, ensure_ascii=False, indent=2) + "\n")
        temporary.replace(path)


if __name__ == "__main__":
    main()
