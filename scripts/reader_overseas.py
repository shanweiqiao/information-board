"""Read public newsroom indexes and visible posts on X profiles."""

from datetime import datetime, timezone
import re
from urllib.parse import urljoin, urlsplit
from zoneinfo import ZoneInfo

from bs4 import BeautifulSoup


def calendar_date(text, format_string, zone):
    try:
        day = datetime.strptime(text.strip(), format_string)
    except ValueError:
        return None
    return day.replace(tzinfo=ZoneInfo(zone)).astimezone(timezone.utc)


def newsroom_items(source, document):
    soup = BeautifulSoup(document, "html.parser")
    if source["index"] == "anthropic":
        cards = soup.select("main article")
    else:
        cards = soup.select("main a[href]")
    found = False
    for card in cards:
        heading = card.select_one("h2, h3, h4")
        if not heading:
            continue
        if source["index"] == "anthropic":
            time = card.find("time")
            anchor = heading.find_parent("a", href=True)
            if not time or not anchor:
                continue
            published = calendar_date(time.get_text(" ", strip=True), "%b %d, %Y", source["zone"])
        else:
            anchor = card
            paragraph = card.find("p")
            if not paragraph:
                continue
            day = next((text for text in paragraph.find_all(string=True, recursive=False) if text.strip()), "")
            published = calendar_date(day, "%B %d, %Y", source["zone"])
        if not published:
            continue
        found = True
        paragraphs = heading.parent.find_all("p", recursive=False)
        content = "".join(map(str, paragraphs))
        image = card.find("img")
        if image:
            content = str(image) + content
        yield {
            "url": urljoin(source["url"], anchor["href"]),
            "title": heading.get_text(" ", strip=True),
            "published": published,
            "publishedDay": published.astimezone(ZoneInfo(source["zone"])).date().isoformat(),
            "description": content,
        }
    if not found:
        raise ValueError("no dated cards in the public index")


def x_profile_items(source, document, now):
    from reader_details import clip

    soup = BeautifulSoup(document, "html.parser")
    status_path = re.compile(rf"/{re.escape(source['account'])}/status/(\d{{16,19}})/?", re.I)
    articles = soup.select("article")
    if not articles:
        raise ValueError("X did not expose the public timeline")
    for article in articles:
        body = article.select_one('[data-testid="tweetText"], div[lang]')
        if not body:
            continue
        for anchor in article.select('a[href*="/status/"]'):
            parts = urlsplit(urljoin(source["url"], anchor["href"]))
            status = status_path.fullmatch(parts.path)
            if status and parts.hostname in {"x.com", "twitter.com"}:
                break
        else:
            continue
        identifier = status[1]
        # The leading bits of an X post ID encode its UTC creation time.
        posted = datetime.fromtimestamp(((int(identifier) >> 22) + 1288834974657) / 1000, timezone.utc)
        if posted > now:
            continue
        for button in body.find_all("button"):
            button.decompose()
        text = body.get_text(" ", strip=True)
        if not text:
            continue
        yield {
            "url": f"https://x.com/{source['account']}/status/{identifier}",
            "title": clip(text, 112),
            "published": posted,
            "description": str(body),
        }
