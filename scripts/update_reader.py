"""Refresh public news throughout the day and daily sources by local date."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from functools import partial
from html import escape, unescape
from importlib.util import find_spec
from itertools import chain
import json
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit, urlunsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener, urlopen
from xml.etree import ElementTree
from zoneinfo import ZoneInfo


DATA = Path(__file__).resolve().parents[1] / "data"
WEEK = timedelta(days=7)
# Delayed hourly runs can arrive close together.
NEWS_MIN_INTERVAL = timedelta(minutes=45)
ATOM = "{http://www.w3.org/2005/Atom}"
TOPICS = json.loads((DATA / "reader-topics.json").read_text())
OVERSEAS = json.loads((DATA / "reader-overseas-sources.json").read_text())
OVERSEAS_TOPICS = json.loads((DATA / "reader-overseas-topics.json").read_text())
ARXIV_ANNOUNCEMENT = "{http://arxiv.org/schemas/atom}announce_type"
DC_CREATOR = "{http://purl.org/dc/elements/1.1/}creator"
CORE_TOPICS = {"llm", "learning"}
TOPIC_LIMIT = 12
OVERSEAS_RESEARCH = re.compile(
    r"\b(?:AI|LLMs?|agents?|agentic|reasoning|compute|pre.?training|inference|alignment|interpretability|"
    r"benchmark\w*|frontier intelligence|language models?|foundation models?|world models?|"
    r"spatial intelligence|scientist AI|robotics?|GPT\w*|Claude|Gemini|DeepSeek|Qwen|"
    r"OpenAI|Anthropic|DeepMind|Mistral|LawZero|World Labs)\b", re.I,
)
# Python's \b does not separate Latin keywords from adjacent Chinese characters.
# Keep wider news coverage confined to verified WeChat accounts, not the arXiv feed.
WECHAT_TOPICS = {
    "agents": re.compile(r"(?<![a-z0-9])(?:agents?|agentic)(?![a-z0-9])|智能体", re.I),
    "multimodal": re.compile(r"多模态|世界模型|(?:AI|生成式)视频|文生视频|视频生成|图像生成|文生图|图生视频", re.I),
    "llm": re.compile(r"(?<![a-z0-9])(?:LLMs?|GPT|ChatGPT|Qwen|DeepSeek|Claude|Gemini|SenseNova)(?![a-z])", re.I),
}
WECHAT_AI = re.compile(r"(?<![a-z0-9])(?:AI(?:GC)?|OpenAI)(?![a-z0-9])|人工智能|生成式模型", re.I)
MODEL_FAMILY = re.compile(
    r"qwen|千问|通义|deepseek|chatglm|glm[\s-]*\d|智谱|\bz\.ai\b|kimi|moonshot|minimax|stepfun|阶跃星辰|internlm|书生浦语", re.I,
)
MODEL_VERSION = re.compile(
    r"qwen[\s-]*\d|qwen[\s-]+(?:audio|image|omni|coder)|deepseek[\s-]+(?:v\d|r\d|coder)|chatglm|glm[\s-]*\d|"
    r"kimi[\s-]+k\d|minimax[\s-]+(?:m\d|h\dimage)|internlm[\s-]*\d|openpangu", re.I,
)
WEIGHT_RELEASE = re.compile(
    r"开源|开放(?:模型|权重)|公开(?:模型|权重|参数)|模型(?:发布|更新|推理|微调)|"
    r"open[\s-]+(?:source|weights?)|releas.{0,18}weights?|model[\s-]+weights?|safetensors", re.I,
)
WEIGHT_SUFFIXES = (".safetensors", ".bin", ".gguf", ".pth", ".pt", ".onnx", ".npz")
MODEL_MENTION_ONLY = re.compile(r"前\s*(?:deepseek|千问|qwen)|(?:美版|海外版)\s*deepseek|deepseek那味", re.I)


def clean(value):
    text = value or ""
    if "<" in text:
        from bs4 import BeautifulSoup

        text = BeautifulSoup(text, "html.parser").get_text(" ", strip=True)
    return " ".join(unescape(text).split())


def fetch(url, same_site=None, *, timeout=12):
    request = Request(url, headers={"User-Agent": "PersonalReadingBoard/1.0"})
    open_request = urlopen
    if same_site:
        class ArticleRedirect(HTTPRedirectHandler):
            def redirect_request(self, req, fp, code, msg, headers, newurl):
                target = urlsplit(newurl)
                if (target.scheme != "https" or target.hostname not in same_site
                        or target.username or target.password or target.port):
                    raise ValueError("article redirect leaves its source")
                return super().redirect_request(req, fp, code, msg, headers, newurl)

        open_request = build_opener(ArticleRedirect()).open
    with open_request(request, timeout=timeout) as response:
        content = response.read(8_000_001)
        if len(content) > 8_000_000:
            raise ValueError("response exceeds 8 MB")
        return content, response.url


def date(value, assume_zone=timezone.utc):
    if not value:
        return None
    try:
        result = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        try:
            result = parsedate_to_datetime(value)
        except (ValueError, TypeError):
            return None
    return result.replace(tzinfo=result.tzinfo or assume_zone).astimezone(timezone.utc)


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
            "categories": [tag.text for tag in entry.findall("category")],
            "announcement": entry.findtext(ARXIV_ANNOUNCEMENT),
            "authors": [name for value in entry.findall(DC_CREATOR)
                        for part in (value.text or "").split(",") if (name := clean(part))],
        }
    for entry in root.findall(f"{ATOM}entry"):
        link = next((link.get("href") for link in entry.findall(f"{ATOM}link")
                     if link.get("rel", "alternate") == "alternate"), "")
        yield {
            "title": clean(entry.findtext(f"{ATOM}title")),
            "url": feed_link(final_url, link),
            "published": date(entry.findtext(f"{ATOM}published") or entry.findtext(f"{ATOM}updated")),
            "description": entry.findtext(f"{ATOM}summary") or entry.findtext(f"{ATOM}content") or "",
            "categories": [tag.get("term") for tag in entry.findall(f"{ATOM}category")],
            "authors": [name for author in entry.findall(f"{ATOM}author")
                        if (name := clean(author.findtext(f"{ATOM}name")))],
        }


def within_week(value, now):
    return value is not None and now - WEEK < value <= now


def matching_topics(title, description=""):
    return [term for term, pattern in TOPICS.items()
            if re.search(pattern, title + " " + description, re.IGNORECASE)]


def library_items(source):
    if source.get("type") == "courses":
        from bs4 import BeautifulSoup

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
    from bs4 import BeautifulSoup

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
            yield {
                "title": title.get_text(" ", strip=True).removeprefix("Title: "),
                "url": feed_link(final_url, link["href"]),
                "published": announced,
            }


def arxiv_paper(url):
    link = urlsplit(url)
    return (link.scheme == "https" and link.hostname == "arxiv.org"
            and re.fullmatch(r"/abs/\d{4}\.\d{4,5}", link.path) is not None)


def stream_items(source, now, include_archive=False):
    from reader_details import paper_reading

    items = list(feed_items(source))
    archive = archive_items(source, now) if include_archive else ()
    matches = {}
    for item in chain(items, archive):
        if not arxiv_paper(item["url"]) or not item["title"] or not within_week(item["published"], now):
            continue
        if (item.get("announcement") or "").startswith("replace"):
            continue
        title_tags = matching_topics(item["title"])
        abstract = clean(item.get("description", ""))
        abstract = re.sub(r"^arXiv:.*?\bAbstract:\s*", "", abstract, count=1, flags=re.I)
        detail_tags = matching_topics("", abstract)
        tags = list(dict.fromkeys(title_tags + [tag for tag in detail_tags if tag not in CORE_TOPICS]))
        if "audio" in tags and not (
            "llm" in title_tags or "llm" in detail_tags
            or "voice-agent" in tags
            or re.search(r"large[-\s](?:scale )?(?:speech|audio)|audio[\s-]language|spoken[\s-]language model", item["title"], re.I)
        ):
            tags.remove("audio")
        if "early-exit" in tags and "conditional" not in tags:
            tags.append("conditional")
        if tags and item["url"] not in matches:
            matches[item["url"]] = {
                "url": item["url"], "title": item["title"], "source": source["id"],
                "publishedAt": stamp(item["published"]), "topics": tags,
                "abstract": abstract, "reading": paper_reading(item["url"], abstract),
            }
            if item.get("authors"):
                matches[item["url"]]["authorNames"] = item["authors"]
    return list(matches.values())


def limit_by_topic(items):
    ordered = sorted(items, key=lambda item: (item["publishedAt"], item["url"]), reverse=True)
    title_tags = {item["url"]: set(matching_topics(item["title"])) for item in ordered}
    included = set()
    for topic in TOPICS:
        matching = [item for item in ordered if topic in item["topics"]]
        matching.sort(key=lambda item: (item["publishedAt"], topic in title_tags[item["url"]]), reverse=True)
        included.update(item["url"] for item in matching[:TOPIC_LIMIT])
    return [item for item in ordered if item["url"] in included]


def social_key(url, source=None):
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.username or parts.password:
        return ""
    if source and source["platform"] == "publisher":
        base = urlsplit(source["url"])
        path = base.path.rstrip("/")
        if parts.netloc == base.netloc and (parts.path.rstrip("/") == path or parts.path.startswith(path + "/")):
            return canonical(url)
        return ""
    if parts.hostname == "mp.weixin.qq.com" and parts.path == "/s":
        params = dict(parse_qsl(parts.query))
        keys = ("__biz", "mid", "idx", "sn")
        if all(params.get(key) for key in keys):
            return urlencode({key: params[key] for key in keys})
    if parts.hostname in {"www.xiaohongshu.com", "xiaohongshu.com"}:
        match = re.fullmatch(r"/(?:explore|discovery/item)/([\da-f]{24})/?", parts.path)
        if match:
            return match[1]
    return ""


def excerpt(text):
    if not text:
        return ""
    short = " ".join(text.split()[:22])[:80].rstrip()
    return short + ("…" if len(text) > len(short) else "")


def model_releases(source, now):
    """Walk an official Hugging Face account's model index until the weekly cutoff."""
    author = source["modelAuthor"]
    params = [("author", author), ("sort", "createdAt"), ("direction", "-1"), ("limit", "50")]
    params.extend(("expand[]", field) for field in ("createdAt", "cardData", "siblings", "gated", "private"))
    url = "https://huggingface.co/api/models?" + urlencode(params)
    seen = set()
    while url and url not in seen:
        seen.add(url)
        request = Request(url, headers={"User-Agent": "PersonalReadingBoard/1.0"})
        with urlopen(request, timeout=12) as response:
            raw = response.read(8_000_001)
            next_link = re.search(r'<([^>]+)>;\s*rel="next"', response.headers.get("Link", ""))
        if len(raw) > 8_000_000:
            raise ValueError("model index exceeds 8 MB")
        for model in json.loads(raw):
            published = date(model.get("createdAt"))
            if published and published <= now - WEEK:
                return
            identifier = model.get("id", "")
            if not re.fullmatch(re.escape(author) + r"/[a-z0-9_.-]+", identifier, re.I):
                continue
            if model.get("private") or model.get("gated") or not within_week(published, now):
                continue
            if not any((file.get("rfilename") or "").lower().endswith(WEIGHT_SUFFIXES)
                       for file in model.get("siblings", [])):
                continue
            license_id = (model.get("cardData") or {}).get("license")
            license_note = f"模型卡标注的许可证为 {escape(license_id)}。" if isinstance(license_id, str) else ""
            link = f"https://huggingface.co/{identifier}"
            yield {
                "title": identifier.split("/", 1)[1], "url": link, "published": published,
                "description": (
                    f"<p>已在 {escape(author)} 官方账号验证到可下载的模型权重。{license_note}</p>"
                    f'<p><a href="{link}/tree/main">查看权重文件与许可证</a></p>'
                ),
            }
        url = next_link[1] if next_link else ""
        if url and not url.startswith("https://huggingface.co/api/models?"):
            raise ValueError("model pagination link leaves the official index")


def social_items(source, now):
    from reader_details import social_reading

    publisher = source["platform"] == "publisher"
    if source.get("modelAuthor"):
        items = model_releases(source, now)
    elif source.get("feed"):
        items = feed_items(source)
    else:
        zone = ZoneInfo(source["zone"])
        items = ({
            "title": post["title"], "description": post.get("excerpt", ""),
            "url": post["url"], "published": date(post.get("publishedAt"), zone),
            "publishedDay": post["publishedAt"] if re.fullmatch(r"\d{4}-\d{2}-\d{2}", post.get("publishedAt") or "") else None,
        } for post in source.get("posts", []))
    matches = []
    for item in items:
        raw_url = item["url"]
        if source["platform"] == "wechat":
            parts = urlsplit(raw_url)
            params = dict(parse_qsl(parts.query))
            if parts.hostname != "mp.weixin.qq.com" or params.get("__biz") != source["account"]:
                continue
            raw_url = parts._replace(scheme="https").geturl()
        elif source["platform"] == "xiaohongshu" and urlsplit(raw_url).hostname not in {"www.xiaohongshu.com", "xiaohongshu.com"}:
            continue
        key = social_key(raw_url, source)
        if not key or not item["title"] or not within_week(item["published"], now):
            continue
        if source["platform"] == "wechat":
            raw_url = "https://mp.weixin.qq.com/s?" + key
        elif publisher:
            raw_url = key
        description = clean(item.get("description"))
        tags = list(dict.fromkeys(matching_topics(item["title"], description) + source.get("topics", [])))
        text = item["title"] + " " + description
        title = item["title"]
        primary_model = MODEL_VERSION.search(title) or (
            MODEL_FAMILY.search(title) and WEIGHT_RELEASE.search(text) and not MODEL_MENTION_ONLY.search(title)
        )
        if "open-model" not in tags and primary_model:
            tags.append("open-model")
        if "audio" in tags and not {"llm", "voice-agent"}.intersection(tags) and not re.search(r"语音.{0,3}大模型|音频.{0,3}大模型|audio[ -]language model", text, re.I):
            tags.remove("audio")
        if re.search(r"同一层再跑|重复应用同一层|LoopTitan", text, re.I) and "loop" not in tags:
            tags.append("loop")
        if "early-exit" in tags and "conditional" not in tags:
            tags.append("conditional")
        if source["platform"] == "wechat":
            for topic, pattern in WECHAT_TOPICS.items():
                if topic not in tags and pattern.search(text):
                    tags.append(topic)
            if not tags and WECHAT_AI.search(text):
                tags.append("ai-news")
        if tags:
            record = {
                "source": source["id"], "url": raw_url, "title": clean(item["title"]),
                "publishedAt": stamp(item["published"]), "topics": tags, "excerpt": excerpt(description),
                "reading": social_reading(raw_url, item.get("description", ""), title=title, publisher=publisher),
            }
            if item.get("publishedDay"):
                record["publishedDay"] = item["publishedDay"]
            matches.append(record)
    matches.sort(key=lambda item: item["publishedAt"], reverse=True)
    # Limit new candidates without shortening the lifetime of already collected posts.
    specialist = {"conditional", "moe", "early-exit", "audio", "loop"}
    featured = [item for item in matches if specialist.intersection(item["topics"])][:6]
    voice = [item for item in matches if "voice-agent" in item["topics"]][:6]
    models = [item for item in matches if "open-model" in item["topics"]]
    selected = {social_key(item["url"], source): item for item in models + featured + voice + matches[:6]}
    return list(selected.values())



def overseas_key(url):
    parts = urlsplit(canonical(url))
    return parts._replace(path=parts.path.rstrip("/")).geturl() if parts.hostname else ""


def overseas_items(source, now, known_urls=frozenset()):
    from reader_details import social_reading
    from reader_overseas import indexed_x_items, newsroom_items, x_profile_items

    discovery = source["group"] == "discovery"
    if discovery:
        from reader_discovery import hn_items

        configured_hosts = {urlsplit(entry["url"]).hostname.removeprefix("www.")
                            for entry in OVERSEAS if entry["group"] != "discovery"}
        items = hn_items(source, now, known_urls, configured_hosts, fetch=fetch, date=date,
                         clean=clean, canonical=canonical, key_for=overseas_key)
    elif source.get("feed"):
        items = feed_items(source)
    elif source.get("account"):
        try:
            document, _ = fetch(source["url"], {"x.com"})
            items = list(x_profile_items(source, document))
        except (OSError, ValueError):
            items = indexed_x_items(source, now, fetch, known_urls, OVERSEAS_RESEARCH.search)
    else:
        host = urlsplit(source["url"]).hostname
        document, _ = fetch(source["url"], {host})
        items = newsroom_items(source, document)

    matches = {}
    for item in items:
        url = item["url"]
        key = overseas_key(url)
        title = item["title"]
        if not key or not title or not within_week(item["published"], now):
            continue
        if source.get("categories") and not set(source["categories"]).intersection(item.get("categories", [])):
            continue
        description = clean(item.get("description"))
        if source.get("relevant") and not OVERSEAS_RESEARCH.search(title + " " + description):
            continue
        topics = overseas_topics(title, description)
        if discovery and "llm" not in topics:
            topics.append("llm")
        record = {
            "source": source["id"], "url": url, "title": title, "publishedAt": stamp(item["published"]),
            "topics": topics,
            "excerpt": excerpt(description),
            "reading": social_reading(url, item.get("description", ""), title=title, preview_kind="公开来源摘编"),
        }
        if item.get("publishedDay"):
            record["publishedDay"] = item["publishedDay"]
        if discovery:
            record["discussionId"] = item["discussionId"]
        matches.setdefault(key, record)
    return sorted(matches.values(), key=lambda item: item["publishedAt"], reverse=True)


def overseas_topics(title, description, previous=()):
    material = title + " " + description
    return list(dict.fromkeys([
        *previous, *matching_topics(title, description),
        *(term for term, topic in OVERSEAS_TOPICS.items() if re.search(topic["pattern"], material, re.I)),
    ]))


def refresh_overseas_feed(source, previous, now):
    """Refresh one public RSS feed without recollecting the other sections."""
    from reader_details import merge_reading, with_related_images

    entries = {overseas_key(item["url"]): item for item in previous.get("overseas", [])}
    fresh = overseas_items(source, now)
    for item in fresh:
        key = overseas_key(item["url"])
        saved = entries.get(key)
        item["firstSeenAt"] = saved["firstSeenAt"] if saved else stamp(now)
        if saved:
            if not saved.get("discussionId"):
                item["source"] = saved["source"]
            item["topics"] = list(dict.fromkeys(saved["topics"] + item["topics"]))
            item["reading"] = merge_reading(saved.get("reading"), item.get("reading"))
        entries[key] = with_related_images(item)

    checks = {**previous.get("checks", {}), source["id"]: {
        "localDay": now.astimezone(ZoneInfo(source["zone"])).date().isoformat(),
        "checkedAt": stamp(now),
    }}
    print(f'{source["id"]}: {len(fresh)} items', flush=True)
    return {
        **previous,
        "checks": checks,
        "overseas": sorted(entries.values(), key=lambda item: item["publishedAt"], reverse=True),
    }


def due(source, section, checks, now, force):
    if force:
        return True
    check = checks.get(source["id"], {})
    if section in {"social", "overseas"}:
        checked_at = date(check.get("checkedAt"))
        return checked_at is None or now - checked_at >= NEWS_MIN_INTERVAL
    local_day = now.astimezone(ZoneInfo(source["zone"])).date().isoformat()
    return check.get("localDay") != local_day


def configured_sources(config):
    library = [(source, "library") for source in config["library"] if "zone" in source]
    papers = [(source, "stream") for source in config["stream"]]
    social = [(source, "social") for source in config.get("social", [])
              if source.get("feed") or source.get("posts") or source.get("modelAuthor")]
    return library + papers + social + [(source, "overseas") for source in OVERSEAS]


def enrich_articles(papers, social, checked_sources):
    if not checked_sources:
        return
    from reader_details import merge_reading, paper_reading, social_reading

    def enrich(item, section):
        url = item["url"]
        try:
            if section == "stream":
                html_url = url.replace("/abs/", "/html/")
                notes = {}
                try:
                    document, final = fetch(html_url, {"arxiv.org"})
                    if urlsplit(final).path.startswith("/html/"):
                        notes = paper_reading(url, html_url=final, document=document)
                except (OSError, ValueError):
                    pass
                if notes.get("points") or (item.get("reading") or {}).get("points"):
                    return notes
                document, _ = fetch(url, {"arxiv.org"})
                return merge_reading(notes, paper_reading(url, document=document))
            document, final = fetch(url, {"mp.weixin.qq.com", "www.xiaohongshu.com", "xiaohongshu.com"})
            if not social_key(final):
                return {}
            return social_reading(url, "", document, title=item["title"])
        except (OSError, ValueError):
            return {}

    article_tasks = []
    for section, items, count in (("stream", papers, 12), ("social", social, 18)):
        candidates = [item for item in items if item["source"] in checked_sources
                      and (item.get("reading") or {}).get("kind") != "公开正文摘编"
                      and (section == "social" or not (item.get("reading") or {}).get("images"))]
        candidates.sort(key=lambda item: (
            not (item.get("reading") or {}).get("points"), item["publishedAt"],
        ), reverse=True)
        article_tasks.extend((item, section) for item in candidates[:count])
    with ThreadPoolExecutor(max_workers=6) as pool:
        for (item, _), notes in zip(article_tasks, pool.map(lambda task: enrich(*task), article_tasks)):
            if notes:
                item["reading"] = merge_reading(item.get("reading"), notes)


def update(config, previous, now, force=False):
    from paper_authorship import enrich_paper_authorship
    from reader_details import with_related_images

    catalog = dict(previous.get("catalog", {}))
    sources = configured_sources(config)
    social_sources = {source["id"]: source for source in config.get("social", [])}
    active = {source["id"] for source, _ in sources}
    paper_sources = {source["id"] for source in config["stream"]}
    checks = {key: value for key, value in previous.get("checks", {}).items() if key in active}
    stream = {
        item["url"]: {**item, "publishedAt": stamp(date(item["publishedAt"]))}
        for item in previous.get("stream", [])
        if item["source"] in paper_sources and arxiv_paper(item["url"])
        and within_week(date(item["publishedAt"]), now) and within_week(date(item["firstSeenAt"]), now)
    }
    social = {
        key: item
        for item in previous.get("social", [])
        if item["source"] in social_sources and (key := social_key(item["url"], social_sources[item["source"]]))
        and within_week(date(item["firstSeenAt"]), now)
    }

    overseas_sources = {source["id"] for source in OVERSEAS}
    overseas = {
        key: {**item, "topics": overseas_topics(item["title"], item.get("excerpt", ""), item["topics"])}
        for item in previous.get("overseas", [])
        if item["source"] in overseas_sources and (key := overseas_key(item["url"]))
        and within_week(date(item["firstSeenAt"]), now)
    }

    seen_overseas = frozenset(overseas)

    def collect(task):
        source, section = task
        try:
            if section == "library":
                return source, section, library_items(source)
            if section == "social":
                return source, section, social_items(source, now)
            if section == "overseas":
                return source, section, overseas_items(source, now, seen_overseas)
            return source, section, stream_items(source, now, force or source["id"] not in checks)
        except (OSError, ValueError, ElementTree.ParseError) as exc:
            print(f'{source["id"]}: {exc}', flush=True)
            return source, section, None

    tasks = [(source, section) for source, section in sources if due(source, section, checks, now, force)]
    checked_sources = set()
    tables = {"stream": stream, "social": social, "overseas": overseas}
    with ThreadPoolExecutor(max_workers=10) as pool:
        for source, section, fresh in pool.map(collect, tasks):
            if fresh is None:
                continue
            sid = source["id"]
            checks[sid] = {
                "localDay": now.astimezone(ZoneInfo(source["zone"])).date().isoformat(),
                "checkedAt": stamp(now),
            }
            if section == "library":
                if fresh:
                    catalog[sid] = fresh
            else:
                from reader_details import merge_reading

                checked_sources.add(sid)
                table = tables[section]
                for item in fresh:
                    if section == "social":
                        key = social_key(item["url"], source)
                    else:
                        key = overseas_key(item["url"]) if section == "overseas" else item["url"]
                    seen = table.get(key)
                    if seen:
                        if section == "overseas" and source["group"] == "discovery":
                            continue
                        item["firstSeenAt"] = seen["firstSeenAt"]
                        item["topics"] = list(dict.fromkeys(seen["topics"] + item["topics"]))
                        promoted = section == "overseas" and bool(seen.get("discussionId"))
                        if not promoted:
                            item["source"] = seen["source"]
                        if not promoted and seen["publishedAt"] < item["publishedAt"]:
                            item["publishedAt"] = seen["publishedAt"]
                            if seen.get("publishedDay"):
                                item["publishedDay"] = seen["publishedDay"]
                            else:
                                item.pop("publishedDay", None)
                        item["reading"] = merge_reading(seen.get("reading"), item.get("reading"))
                        if section == "stream":
                            for key_name in ("authorship", "authorshipChecked", "authorNames"):
                                if key_name in seen:
                                    item.setdefault(key_name, seen[key_name])
                    else:
                        item["firstSeenAt"] = stamp(now)
                    table[key] = item
            print(f"{sid}: {len(fresh)} items", flush=True)

    papers = limit_by_topic(stream.values())
    if find_spec("bs4") is not None:
        enrich_paper_authorship(papers, now, partial(fetch, timeout=5))
    public_posts = [item for item in social.values() if social_sources[item["source"]]["platform"] != "publisher"]
    enrich_articles(papers, public_posts, checked_sources)
    return {
        "catalog": catalog, "checks": checks,
        "stream": [with_related_images(item, paper=True) for item in papers],
        "social": [with_related_images(item) for item in sorted(social.values(), key=lambda item: item["publishedAt"], reverse=True)],
        "overseas": [with_related_images(item) for item in sorted(overseas.values(), key=lambda item: item["publishedAt"], reverse=True)],
    }


def main():
    from paper_authorship import pending_authorship

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--force", action="store_true", help="check all public sources now")
    parser.add_argument("--ci", action="store_true", help="stage the snapshot for the Pages workflow")
    feeds = {source["id"]: source for source in OVERSEAS if source.get("feed")}
    parser.add_argument("--overseas-feed", choices=feeds, help="refresh one overseas RSS feed now")
    args = parser.parse_args()
    path = DATA / "reader.json"
    config = json.loads((DATA / "reader-sources.json").read_text())
    previous = json.loads(path.read_text()) if path.exists() else {}
    now = datetime.now(timezone.utc)
    checks = previous.get("checks", {})
    collect = args.overseas_feed or any(
        due(source, section, checks, now, args.force) for source, section in configured_sources(config)
    )
    papers = [item for item in previous.get("stream", []) if within_week(date(item["publishedAt"]), now)
              and within_week(date(item["firstSeenAt"]), now)]
    with ExitStack() as resources:
        if args.ci and (collect or pending_authorship(papers, now)) and find_spec("bs4") is None:
            packages = resources.enter_context(TemporaryDirectory(prefix="reader-deps-"))
            subprocess.run(
                [sys.executable, "-m", "pip", "install", "--disable-pip-version-check",
                 "--no-input", "--target", packages, "beautifulsoup4==4.13.5"],
                check=True, timeout=50,
            )
            sys.path.insert(0, packages)
        updated = (refresh_overseas_feed(feeds[args.overseas_feed], previous, now)
                   if args.overseas_feed else update(config, previous, now, args.force))
    if updated != previous:
        temporary = path.with_suffix(".json.tmp")
        temporary.write_text(json.dumps(updated, ensure_ascii=False, indent=2) + "\n")
        temporary.replace(path)
        if args.ci:
            subprocess.run(["git", "add", "--", str(path)], cwd=DATA.parent, check=True)


if __name__ == "__main__":
    main()
