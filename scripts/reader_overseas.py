"""Read public newsroom indexes and visible posts on X profiles."""

from datetime import datetime, timedelta, timezone
import json
import re
from urllib.parse import urlencode, urljoin, urlsplit
from xml.etree import ElementTree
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


def x_status(path):
    return re.fullmatch(r"/([a-z0-9_]+)/status/(\d{16,19})/?", path, re.I)


def x_post_date(identifier):
    # The leading bits of an X post ID encode its UTC creation time.
    return datetime.fromtimestamp(((int(identifier) >> 22) + 1288834974657) / 1000, timezone.utc)


def x_post(source, identifier, body):
    from reader_details import SENTENCES

    for button in body.find_all("button"):
        button.decompose()
    text = body.get_text(" ", strip=True)
    headline = re.sub(r"https?://\S+", "", text).strip()
    if not headline:
        return None
    return {
        "url": f"https://x.com/{source['account']}/status/{identifier}",
        "title": SENTENCES.split(headline, maxsplit=1)[0],
        "published": x_post_date(identifier),
        "description": str(body),
    }


def x_profile_items(source, document):
    soup = BeautifulSoup(document, "html.parser")
    articles = soup.select("article")
    if not articles:
        raise ValueError("X did not expose the public timeline")
    for article in articles:
        body = article.select_one('[data-testid="tweetText"], div[lang]')
        if not body:
            continue
        for anchor in article.select('a[href*="/status/"]'):
            parts = urlsplit(urljoin(source["url"], anchor["href"]))
            status = x_status(parts.path)
            if status and parts.hostname in {"x.com", "twitter.com"}:
                break
        else:
            continue
        if status[1].lower() == source["account"].lower() and (post := x_post(source, status[2], body)):
            yield post


def indexed_x_items(source, now, fetch, known_urls, relevant):
    # Use the public index for discovery only. Read post text and authorship from X.
    index = "shitter.thepixora.com"
    account = source["account"]
    raw, _ = fetch(f"https://{index}/{account}/rss", {index})
    items = ElementTree.fromstring(raw).findall("./channel/item")
    identifiers = set()
    for item in items:
        if len(identifiers) >= 5:
            break
        parts = urlsplit(item.findtext("link") or "")
        status = x_status(parts.path)
        if not status or status[1].lower() != account.lower() or parts.hostname != index:
            continue
        identifier = status[2]
        url = f"https://x.com/{account}/status/{identifier}"
        published = x_post_date(identifier)
        if url in known_urls or identifier in identifiers or not now - timedelta(days=7) < published <= now:
            continue
        if not relevant(item.findtext("title") or ""):
            continue
        identifiers.add(identifier)
        params = urlencode({"url": url, "omit_script": "true", "dnt": "true"})
        try:
            raw, _ = fetch(f"https://publish.x.com/oembed?{params}", {"publish.x.com"})
            embed = json.loads(raw)
        except (OSError, ValueError) as error:
            print(f"{source['id']} post {identifier}: {error}", flush=True)
            continue
        published_url = urlsplit(embed.get("url", ""))
        author = urlsplit(embed.get("author_url", ""))
        verified = x_status(published_url.path)
        if (not verified or verified[1].lower() != account.lower() or verified[2] != identifier
                or published_url.hostname not in {"x.com", "twitter.com"}
                or author.hostname not in {"x.com", "twitter.com"}
                or author.path.rstrip("/").lower() != f"/{account.lower()}"):
            continue
        body = BeautifulSoup(embed.get("html", ""), "html.parser").select_one("blockquote p")
        if body and (post := x_post(source, identifier, body)):
            yield post
