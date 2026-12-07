"""Refresh publicly listed books, blogs, and courses at each source's local midnight."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from html import unescape
import json
from pathlib import Path
import re
from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit, urlunsplit
from urllib.request import Request, urlopen
from xml.etree import ElementTree
from zoneinfo import ZoneInfo

LIBRARY = Path(__file__).resolve().parents[1] / "data" / "library.json"
ATOM = "{http://www.w3.org/2005/Atom}"


def clean(value):
    text = value or ""
    if "<" in text:
        from bs4 import BeautifulSoup

        text = BeautifulSoup(text, "html.parser").get_text(" ", strip=True)
    return " ".join(unescape(text).split())


def fetch(url):
    request = Request(url, headers={"User-Agent": "PersonalReadingBoard/1.0"})
    with urlopen(request, timeout=12) as response:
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
        }
    for entry in root.findall(f"{ATOM}entry"):
        link = next((link.get("href") for link in entry.findall(f"{ATOM}link")
                     if link.get("rel", "alternate") == "alternate"), "")
        yield {
            "title": clean(entry.findtext(f"{ATOM}title")),
            "url": feed_link(final_url, link),
            "published": date(entry.findtext(f"{ATOM}published") or entry.findtext(f"{ATOM}updated")),
        }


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


def due(source, checks, now, force):
    local_day = now.astimezone(ZoneInfo(source["zone"])).date().isoformat()
    return force or checks.get(source["id"], {}).get("localDay") != local_day


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--force", action="store_true", help="refresh all public library sources")
    args = parser.parse_args()
    now = datetime.now(timezone.utc)
    previous = LIBRARY.read_text()
    data = json.loads(previous)
    checks = data.setdefault("checks", {})

    def collect(source):
        try:
            return library_items(source)
        except (OSError, ValueError, ElementTree.ParseError) as error:
            print(f"{source['id']}: {error}", flush=True)
            return None

    sources = [source for source in data["library"] if "zone" in source and due(source, checks, now, args.force)]
    if not sources:
        return
    with ThreadPoolExecutor(max_workers=8) as pool:
        for source, items in zip(sources, pool.map(collect, sources)):
            if items is None:
                continue
            source_id = source["id"]
            checks[source_id] = {"localDay": now.astimezone(ZoneInfo(source["zone"])).date().isoformat()}
            if items:
                data["catalog"][source_id] = items
    payload = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    if payload != previous:
        temporary = LIBRARY.with_suffix(".json.tmp")
        temporary.write_text(payload)
        temporary.replace(LIBRARY)


if __name__ == "__main__":
    main()
