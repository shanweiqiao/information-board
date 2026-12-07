import argparse
import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from html import escape
from pathlib import Path

from sources import collect, web_url


ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT / "data" / "feed.json"
BEIJING = timezone(timedelta(hours=8))


def indexed(entries):
    result = {}
    for entry in entries:
        key = entry["id"]
        if not re.fullmatch(r"[a-z][a-z0-9_-]*", key) or key in result or key == "all":
            raise ValueError(f"invalid or repeated ID: {key}")
        result[key] = entry
    return result


def update(sources, snapshot):
    def read_source(source):
        key = source["id"]
        previous = snapshot.get(key, {}).get("items", [])
        try:
            records, state = collect(source)
        except Exception as error:
            print(f"{key}: {error}")
            return {"state": "error", "items": previous}
        merged = {entry["id"]: entry for entry in previous}
        for record in records:
            if record["id"] not in merged or record["at"] >= merged[record["id"]]["at"]:
                merged[record["id"]] = record
        items = sorted(merged.values(), key=lambda entry: (entry["at"], entry["id"]), reverse=True)
        retained = items[:source.get("max_items", 16)]
        print(f"{key}: {len(records)} incoming, {len(retained)} retained ({state})")
        return {"state": state, "items": retained}

    with ThreadPoolExecutor(max_workers=6) as pool:
        return dict(zip(sources, pool.map(read_source, sources.values())))


def time_tag(timestamp):
    at = datetime.fromisoformat(timestamp)
    date = at.astimezone(BEIJING).strftime("%Y-%m-%d %H:%M")
    return f'<time datetime="{escape(timestamp, quote=True)}">{date}</time>'


def anchor(url, label, css_class=None):
    css = f' class="{css_class}"' if css_class else ""
    return f'<a{css} href="{escape(web_url(url), quote=True)}">{escape(label)}</a>'


def entry_card(category, source, record):
    category_id = category["id"]
    label = escape(record.get("label", category["label"]))
    source_label = escape(source["label"])
    summary = f'<p>{escape(record["summary"])}</p>' if record["summary"] else ""
    return (f'<li class="entry" data-kind="{category_id}">'
            f'<div class="entry-time">{time_tag(record["at"])}</div>'
            f'<article><div class="entry-meta"><span class="chip">{label}</span><span>{source_label}</span></div>'
            f'<h3>{anchor(record["url"], record["title"])}</h3>{summary}</article></li>')


def render(config, categories, sources, snapshot):
    items = [(source["category"], source, entry) for key, source in sources.items()
             for entry in snapshot.get(key, {}).get("items", [])]
    items.sort(key=lambda pair: pair[2]["at"], reverse=True)
    rows = [entry_card(categories[category], source, record) for category, source, record in items]
    warnings = [source["label"] for key, source in sources.items() if snapshot.get(key, {}).get("state") in {"error", "stale"}]
    warning = (f'<p class="warning" role="status">{escape("、".join(warnings))} 暂未取得最新数据。页面保留此前抓取的记录。</p>'
               if warnings else "")
    featured_category = config.get("featured_category")
    front = next((record for category, _, record in items if featured_category is None or category == featured_category), None)
    if front is None and items:
        front = items[0][2]
    featured = '<p>等待公开来源更新。</p>'
    if front:
        link = anchor(front["url"], "查看原文", "source-link")
        featured = (f'<div class="feature-meta"><span class="feature-title">焦点动态</span>'
                    f'<span class="feature-date">{time_tag(front["at"])}</span></div>'
                    f'<h2>{escape(front["title"])}</h2><p>{escape(front["summary"])}</p>{link}')

    links = [anchor(link["url"], link["label"]) for link in config.get("links", [])]
    credits = [anchor(source["credit"]["url"], source["credit"]["label"]) for source in sources.values() if "credit" in source]
    tabs = [f'<button type="button" data-filter="{key}" aria-pressed="false">{escape(category["label"])}</button>'
            for key, category in categories.items()]
    fragments = {
        "TITLE": escape(config["title"]),
        "DESCRIPTION": escape(config["description"], quote=True),
        "FEATURED": featured,
        "WARNINGS": warning,
        "ENTRIES": "\n".join(rows),
        "FILTERS": "\n".join(tabs),
        "LINKS": " · ".join(links),
        "CREDITS": " · ".join(credits),
    }
    template = (ROOT / "src" / "index.html").read_text(encoding="utf-8")
    html = re.sub(r"%%([A-Z]+)%%", lambda match: fragments[match[1]], template)
    output = ROOT / "dist" / "index.html"
    output.parent.mkdir(exist_ok=True)
    output.write_text(html, encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description="Update and render the public information board.")
    parser.add_argument("--offline", action="store_true", help="render the last saved snapshot")
    args = parser.parse_args()
    config = json.loads((ROOT / "sources.json").read_text(encoding="utf-8"))
    categories, sources = indexed(config["categories"]), indexed(config["sources"])
    for source in sources.values():
        if source["category"] not in categories:
            raise ValueError(f"unknown category for {source['id']}: {source['category']}")
    snapshot = json.loads(SNAPSHOT.read_text(encoding="utf-8")) if SNAPSHOT.exists() else {}
    if not args.offline:
        snapshot = update(sources, snapshot)
        temp = SNAPSHOT.with_suffix(".tmp")
        temp.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        temp.replace(SNAPSHOT)
    render(config, categories, sources, snapshot)


if __name__ == "__main__":
    main()
