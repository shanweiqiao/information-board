"""Refresh the public academic events snapshot from organizers' schedules."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import date, datetime, timedelta, timezone
from importlib.util import find_spec
import json
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
from tempfile import TemporaryDirectory
from urllib.parse import urljoin, urlsplit
from zoneinfo import ZoneInfo

from update_reader import DATA, fetch, stamp


SOURCES = DATA / "academic-event-sources.json"
SNAPSHOT = DATA / "academic-events.json"
PUBLIC_DETAILS = re.compile(r"(?:register|rsvp|reservation|报名|预约)", re.I)
RECORDING = re.compile(r"(?:recording|replay|回放|录像|watch (?:the|this) (?:talk|seminar))", re.I)
LIVESTREAM = re.compile(r"(?:live ?stream|watch live|观看直播|直播入口)", re.I)


def public_url(base, value):
    if not value or value.startswith(("#", "mailto:", "javascript:")):
        return ""
    url = urljoin(base, value)
    parts = urlsplit(url)
    return url if parts.scheme == "https" and parts.hostname and not parts.username and not parts.password else ""


def soup_at(url):
    from bs4 import BeautifulSoup

    raw, _ = fetch(url, {urlsplit(url).hostname}, timeout=8)
    return BeautifulSoup(raw, "html.parser")


def text(node):
    return " ".join(node.get_text(" ", strip=True).split()) if node else ""


def link_details(root, base):
    result = {}
    for anchor in root.select("a[href]"):
        label = text(anchor)
        url = public_url(base, anchor["href"])
        if not label or not url or url == base:
            continue
        if LIVESTREAM.search(label):
            result.setdefault("live", url)
        elif RECORDING.search(label):
            result.setdefault("replay", url)
        elif PUBLIC_DETAILS.search(label):
            result.setdefault("register", url)
    return result


def clock_fields(start, end=None):
    fields = {"startDay": start.date().isoformat(), "startAt": stamp(start)}
    if end and end > start:
        fields["endDay"] = end.date().isoformat()
        fields["endAt"] = stamp(end)
    return fields


def mlnlp(source, now):
    from bs4 import BeautifulSoup

    origin = source["url"]
    # This is the same public read-only database used by the community's own event browser.
    db_script = soup_at(origin).find("script", src=re.compile(r"/db/db\.js"))
    if not db_script:
        raise ValueError("MLNLP catalogue no longer exposes a database script")
    script_url = public_url(origin, db_script["src"])
    host = urlsplit(origin).hostname
    if urlsplit(script_url).hostname != host:
        raise ValueError("MLNLP database script moved to a different host")
    script, _ = fetch(script_url, {host}, timeout=8)
    match = re.search(rb"\bDB_PATH\s*=\s*['\"](db/mlnlp\.sqlite[^'\"]*)", script)
    if not match:
        raise ValueError("MLNLP database path changed")
    raw, _ = fetch(urljoin(origin, match[1].decode()), {host}, timeout=8)
    if not raw.startswith(b"SQLite format 3\x00"):
        raise ValueError("Unexpected MLNLP database response")
    zone = ZoneInfo(source["zone"])
    with TemporaryDirectory(prefix="public-academic-events-") as directory:
        path = Path(directory) / "mlnlp.sqlite"
        path.write_bytes(raw)
        with closing(sqlite3.connect(f"{path.as_uri()}?mode=ro&immutable=1", uri=True)) as db:
            db.execute("PRAGMA trusted_schema=OFF")
            records = db.execute("""
                SELECT type, time, title, description, html_url, video_url FROM activity
                WHERE time >= ? ORDER BY time DESC LIMIT 35
            """, ((now - timedelta(days=180)).date().isoformat(),)).fetchall()
    if not records:
        raise ValueError("MLNLP activity database returned no recent records")
    for activity_type, start, title, description, href, video in records:
        url = public_url(origin, href)
        if not (url and title and start):
            continue
        event_start = datetime.fromisoformat(start).replace(tzinfo=zone)
        item = {"title": title, "url": url, "kind": {1: "conference", 2: "workshop"}.get(activity_type, "talk"),
                **clock_fields(event_start)}
        topic = re.search(r"“([^”]{5,120})”", text(BeautifulSoup(description or "", "html.parser")))
        if topic:
            item["topic"] = topic[1]
        replay = public_url(origin, video)
        if replay and event_start < now:
            item["replay"] = replay
        yield item

    for conference in source["conferences"]:
        doc = soup_at(conference["url"])
        dates = re.search(r"(20\d\d)\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[-–—至]\s*(\d{1,2})\s*日", text(doc))
        if not dates or not text(doc.title):
            raise ValueError("MLNLP conference dates missing")
        year, month, first, last = map(int, dates.groups())
        sessions = [text(tab) for tab in doc.select('#schedule button[role="tab"]') if text(tab)]
        yield {**conference, "title": text(doc.title), "kind": "conference",
               "startDay": date(year, month, first).isoformat(), "endDay": date(year, month, last).isoformat(),
               **({"topic": " · ".join(sessions)} if sessions else {})}


def ellis(source, now):
    origin = source["url"]
    doc = soup_at(origin)
    entries = doc.select('a[href^="/events/"][class*="font-serif"]')
    if not entries:
        raise ValueError("No event cards in the ELLIS calendar")
    for index, anchor in enumerate(entries[:35]):
        meta = anchor.find_previous_sibling("div")
        if not meta:
            continue
        dates = re.findall(r"\b\d{2}/\d{2}/\d{2}\b", text(meta))
        if not dates:
            continue
        url = public_url(origin, anchor.get("href"))
        title = text(anchor)
        if not url or not title:
            continue
        first, last = [datetime.strptime(d, "%d/%m/%y").date().isoformat() for d in (dates[0], dates[-1])]
        location = text(meta).partition("•")[2].strip()
        label = text(anchor.parent.find_next_sibling("div"))
        kind = "talk" if re.search(r"webinar|lecture|seminar", label, re.I) else (
            "conference" if re.search(r"conference|fest|symposium", label, re.I) else "workshop")
        item = {"title": title, "url": url, "kind": kind, "startDay": first, "endDay": last}
        if location:
            item["location"] = location
        if re.search(r"\bonline\b", location, re.I):
            item["mode"] = "online" if location.lower() == "online" else "hybrid"
        if index < 8 and first <= (now + timedelta(days=45)).date().isoformat():
            try:
                root = soup_at(url).select_one("main")
                if root:
                    item.update(link_details(root, url))
            except (OSError, ValueError):
                pass
        yield item


def stanford(source, _now):
    origin = source["url"]
    doc = soup_at(origin)
    entries = doc.select('a[href^="/events/"][class*="ContentItem_titleLink"]')
    if not entries:
        raise ValueError("No event cards in Stanford HAI calendar")
    zone = ZoneInfo(source["zone"])
    for anchor in entries:
        header = anchor.find_parent("div", class_=re.compile("ContentItem_headerText"))
        meta = header.select_one('[class*="EventContentMeta_root"]') if header else None
        url = public_url(origin, anchor.get("href"))
        if not meta or not url or not text(anchor):
            continue
        match = re.search(r"\b([A-Za-z]{3} \d{1,2}, 20\d{2})\b", text(meta))
        if not match:
            continue
        day = datetime.strptime(match[1], "%b %d, %Y").date()
        label = text(meta.select_one('[class*="EventContentMeta_type"]'))
        item = {"title": text(anchor), "url": url, "startDay": day.isoformat(),
                "kind": "conference" if label == "Conference" else "workshop" if label == "Workshop" else "talk"}
        if label == "Webinar":
            item["mode"] = "online"
        times = re.findall(r"\b(\d{1,2}:\d{2}\s*[AP]M)\b", text(meta))
        if len(times) == 2:
            start, end = [datetime.combine(day, datetime.strptime(value.replace(" ", ""), "%I:%M%p").time(), zone) for value in times]
            item.update(clock_fields(start, end))
        yield item


ADAPTERS = {"mlnlp": mlnlp, "ellis": ellis, "stanford": stanford}


def in_window(item, now):
    first = date.fromisoformat(item["startDay"])
    last = date.fromisoformat(item.get("endDay", item["startDay"]))
    age = 180 if item.get("replay") else 30
    return now.date() - timedelta(days=age) <= last and first <= now.date() + timedelta(days=365)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--force", action="store_true", help="check all schedules now")
    args = parser.parse_args()
    now = datetime.now(timezone.utc)
    sources = json.loads(SOURCES.read_text())
    previous = json.loads(SNAPSHOT.read_text())
    checks = {source["id"]: previous["checks"][source["id"]] for source in sources
              if source["id"] in previous["checks"] and source["adapter"] in ADAPTERS}
    by_source = {source["id"]: {} for source in sources}
    for item in previous["events"]:
        if item["source"] in by_source:
            by_source[item["source"]][item["url"]] = item
    pending = []
    for source in sources:
        sid, adapter = source["id"], source["adapter"]
        if adapter == "verified":
            by_source[sid] = {item["url"]: {**item, "source": sid} for item in source["events"]}
        local_day = now.astimezone(ZoneInfo(source["zone"])).date().isoformat()
        if adapter in ADAPTERS and (args.force or checks.get(sid, {}).get("localDay") != local_day):
            pending.append((source, local_day))

    def collect(entry):
        source, _ = entry
        try:
            records = list(ADAPTERS[source["adapter"]](source, now))
            if not records:
                raise ValueError("no usable event dates")
            return records
        except (OSError, ValueError, sqlite3.Error) as exc:
            print(f'{source["name"]}: {exc}', flush=True)
            return None

    if pending:
        with TemporaryDirectory(prefix="academic-event-deps-") as deps:
            if find_spec("bs4") is None:
                subprocess.run([sys.executable, "-m", "pip", "install", "--disable-pip-version-check",
                                "--no-input", "--target", deps, "beautifulsoup4==4.13.5"], check=True, timeout=45)
                sys.path.insert(0, deps)
            with ThreadPoolExecutor(max_workers=3) as pool:
                for (source, local_day), records in zip(pending, pool.map(collect, pending)):
                    if records is None:
                        continue
                    sid = source["id"]
                    fresh = {item["url"]: {**item, "source": sid} for item in records}
                    # Preserve past events that have rolled off the organizer's upcoming list.
                    history = {url: item for url, item in by_source[sid].items() if item.get("endDay", item["startDay"]) < local_day}
                    by_source[sid] = {**history, **fresh}
                    checks[sid] = {"localDay": local_day, "checkedAt": stamp(now)}
                    print(f'{source["name"]}: {len(records)} dated activities', flush=True)

    events = {item["url"]: item for bucket in by_source.values() for item in bucket.values() if in_window(item, now)}
    result = {"checks": checks, "events": sorted(events.values(), key=lambda item: (item["startDay"], item["url"]))}
    if result != previous:
        temporary = SNAPSHOT.with_suffix(".tmp")
        temporary.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
        temporary.replace(SNAPSHOT)


if __name__ == "__main__":
    main()
