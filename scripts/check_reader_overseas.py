"""Check the actual bilingual Pages output before publishing it."""

from datetime import datetime, timedelta, timezone
import json
from pathlib import Path

from bs4 import BeautifulSoup


ROOT = Path(__file__).resolve().parents[1]


def normalized(text):
    return " ".join(text.split())


def check(page, items, pending, briefs, english):
    soup = BeautifulSoup(page.read_text(), "html.parser")
    rows = soup.select("[data-overseas-id]")
    part = soup.select_one('[data-defer="overseas"][data-part]')
    if part:
        file = ROOT / "site/dist/data/parts" / Path(part["data-part"]).name
        more = BeautifulSoup(json.loads(file.read_text())["html"], "html.parser")
        rows.extend(more.select("[data-overseas-id]"))
    visible = {row["data-overseas-id"] for row in rows}
    links = {a["href"] for a in soup.select("[data-overseas-pending] a[href]")}
    if not items.keys() <= visible or not pending <= links or visible & links:
        raise SystemExit(f"::error::{page.name} does not account for all current overseas articles")
    for row in rows:
        url = row["data-overseas-id"]
        brief = briefs.get(url, {})
        headline = row.select_one("[data-article-details] > summary")
        preview = row.select_one("[data-overseas-summary]")
        title = brief.get("sourceTitle" if english else "titleZh")
        summary = brief.get("summaryEn" if english else "summaryZh")
        if not (title and headline and normalized(headline.get_text()).startswith(normalized(title))
                and summary and preview and normalized(summary) in normalized(preview.get_text())):
            raise SystemExit(f"::error::Rendered overseas headline or summary missing in {page}")
    print(f"{page.relative_to(ROOT)}: {len(rows)} complete, {len(links)} pending")


def main():
    data = json.loads((ROOT / "data/reader.json").read_text())
    briefs = json.loads((ROOT / "data/reader-overseas-briefs.json").read_text())["items"]
    sources = {item["id"] for item in json.loads((ROOT / "data/reader-overseas-sources.json").read_text())}
    cutoff = datetime.now(timezone.utc) - timedelta(days=7)

    def active(key):
        return {item["url"]: item for item in data.get(key, []) if item["source"] in sources
                and datetime.fromisoformat(item["firstSeenAt"].replace("Z", "+00:00")) > cutoff}

    for lang in ("", "en"):
        check(ROOT / "site/dist" / lang / "reading/index.html", active("overseas"),
              set(active("overseasPending")), briefs, bool(lang))


if __name__ == "__main__":
    main()
