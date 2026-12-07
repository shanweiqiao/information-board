import json
import re
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen
from xml.etree import ElementTree


ATOM = "{http://www.w3.org/2005/Atom}"


def web_url(value, base=""):
    url = urljoin(base, str(value or ""))
    parsed = urlsplit(url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username:
        raise ValueError("expected a public HTTP(S) URL")
    return url


def fetch(url):
    request = Request(web_url(url), headers={"User-Agent": "PublicInfoBoard/1.0"})
    with urlopen(request, timeout=15) as response:
        data = response.read(4_000_001)
    if len(data) > 4_000_000:
        raise ValueError("response is too large")
    return data


class TextContent(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []

    def handle_data(self, data):
        self.parts.append(data)


def excerpt(value, limit=115):
    parser = TextContent()
    parser.feed(str(value or ""))
    text = " ".join(re.sub(r"https?://\S+", "", " ".join(parser.parts)).split())
    if len(text) > limit:
        boundary = text.rfind(" ", 0, limit)
        return text[:boundary if boundary > limit // 2 else limit] + "…"
    return text


def utc_date(value):
    if isinstance(value, (int, float)):
        return datetime.fromtimestamp(value, timezone.utc)
    if not value:
        raise ValueError("item has no date")
    try:
        date = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        date = parsedate_to_datetime(value)
    if date.tzinfo is None:
        raise ValueError("item date has no time zone")
    return date.astimezone(timezone.utc)


def subscription_entries(data, source):
    root = ElementTree.fromstring(data)
    if source["type"] == "rss" and root.tag == "rss":
        entries = root.findall("./channel/item")
        for entry in entries:
            yield {"id": entry.findtext("guid"), "url": entry.findtext("link"),
                   "date": entry.findtext("pubDate"), "title": entry.findtext("title"),
                   "summary": entry.findtext("description")}
    elif source["type"] == "atom" and root.tag == f"{ATOM}feed":
        for entry in root.findall(f"{ATOM}entry"):
            links = entry.findall(f"{ATOM}link")
            url = next((link.get("href") for link in links if link.get("rel", "alternate") == "alternate"), None)
            yield {"id": entry.findtext(f"{ATOM}id"), "url": url,
                   "date": entry.findtext(f"{ATOM}published") or entry.findtext(f"{ATOM}updated"),
                   "title": entry.findtext(f"{ATOM}title"),
                   "summary": entry.findtext(f"{ATOM}summary") or entry.findtext(f"{ATOM}content")}
    else:
        raise ValueError("feed format does not match the source configuration")


def json_field(value, path):
    for field in path.split(".") if path else []:
        if not isinstance(value, dict):
            return None
        value = value.get(field)
    return value


def json_entries(data, source):
    entries = json_field(json.loads(data), source.get("items", ""))
    if not isinstance(entries, list):
        raise ValueError("JSON items path does not point to an array")
    fields = {"id": "id", "url": "url", "date": "date", "title": "title", "summary": "summary"}
    fields.update(source.get("fields", {}))
    return [{key: json_field(entry, path) for key, path in fields.items()} for entry in entries]


def codex_posts(feed):
    for post in feed["tweets"]:
        post_id = str(post["id"])
        if not re.fullmatch(r"[0-9]{15,23}", post_id):
            continue
        link = f"https://x.com/thsottiaux/status/{post_id}"
        if post.get("url") != link:
            continue
        body = post["text"]
        if post.get("tibo_lane") != "reset_related" and not re.search(r"\b(reset|quota|usage limits?)\b", body, re.IGNORECASE):
            continue
        title = "Codex 额度动态"
        if re.search(r"\bbanked reset\b", body, re.IGNORECASE):
            title = "预存重置动态"
        elif re.search(r"\bglobal reset\b", body, re.IGNORECASE):
            title = "全局重置动态"
        yield {"id": post_id, "url": link, "date": post["at"], "title": title, "summary": body}


def openai_incidents(feed):
    states = {"investigating": "调查中", "identified": "已定位", "monitoring": "监控中", "resolved": "已解决"}
    for incident in feed["incidents"]:
        updates = incident.get("incident_updates", [])
        latest = max(updates, key=lambda update: update["created_at"], default={})
        details = " ".join([incident["name"], *(entry.get("body", "") for entry in updates)])
        incident_id = incident["id"]
        if not re.search(r"\bcodex\b", details, re.IGNORECASE) or not re.fullmatch(r"[A-Za-z0-9]+", incident_id):
            continue
        yield {"id": incident_id, "url": f"https://status.openai.com/incidents/{incident_id}",
               "date": incident["updated_at"], "title": incident["name"],
               "summary": latest.get("body", ""), "label": states.get(incident["status"], "状态更新")}


def collect(source):
    data = fetch(source["url"])
    kind = source["type"]
    state = "ok"
    if kind in {"rss", "atom"}:
        entries = subscription_entries(data, source)
    elif kind == "json":
        entries = json_entries(data, source)
    elif kind == "codex_reset":
        feed = json.loads(data)
        entries = codex_posts(feed)
        if feed.get("stale"):
            state = "stale"
    elif kind == "openai_status":
        entries = openai_incidents(json.loads(data))
    else:
        raise ValueError(f"unknown source type: {kind}")

    rule = source.get("filter")
    pattern = re.compile(rule["pattern"], re.IGNORECASE) if rule else None
    records = []
    for entry in entries:
        if pattern and not pattern.search(str(entry.get(rule["field"], ""))):
            continue
        try:
            if not entry.get("url") or not entry.get("title"):
                raise ValueError("item has no title or link")
            link = web_url(entry["url"], source["url"])
            date = utc_date(entry["date"])
        except (ValueError, TypeError, OverflowError) as error:
            print(f"{source['id']}: skipped item ({error})")
            continue
        record = {
            "id": str(entry.get("id") or link), "url": link,
            "at": date.isoformat(timespec="seconds"),
            "title": source.get("title_prefix", "") + excerpt(entry["title"], 180),
            "summary": excerpt(entry.get("summary")) if source.get("show_summary", True) else "",
        }
        if entry.get("label"):
            record["label"] = str(entry["label"])
        records.append(record)
    return records, state
