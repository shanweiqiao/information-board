"""Extract short reading notes and related media from public source material."""

import re
from urllib.parse import urljoin, urlsplit, urlunsplit

from bs4 import BeautifulSoup


SENTENCES = re.compile(r"(?<=[。！？])\s*|(?<=[.!?])\s+(?=[A-Z0-9“‘])")
CONTENT_ORDER = {"公开正文摘编": 3, "官方发布摘编": 3, "公开来源摘编": 3, "论文摘要摘编": 2, "公开索引摘编": 1}
ARXIV_LINKS = {"arxiv.org", "www.arxiv.org", "github.com", "huggingface.co", "doi.org", "aclanthology.org"}


def clip(text, size):
    text = " ".join((text or "").split())
    if len(text) <= size:
        return text
    return text[:size - 1].rstrip() + "…"


def points_from(text, limit=3, width=240):
    paragraphs = []
    for paragraph in text.splitlines():
        if len(paragraph.strip()) > 25:
            paragraphs.extend(SENTENCES.split(paragraph.strip()))
    sentences = [
        sentence for sentence in paragraphs
        if len(sentence.strip()) > 25 and not re.match(r"^(编辑[｜|：]|作者[｜|：]|关注公众号)", sentence)
    ]
    if len(sentences) > limit:
        selected = sorted(range(len(sentences)), key=lambda index: (
            -(2 if index == 0 else 0) - bool(re.search(
                r"we (?:propose|introduce|show|find|present)|results? (?:show|demonstrate)|"
                r"提出|发现|发布|结果表明|实验显示|实现|相比|提升", sentences[index], re.I,
            )), index,
        ))[:limit]
        sentences = [sentences[index] for index in sorted(selected)]
    return [clip(sentence, width) for sentence in sentences]


def https_url(base, value):
    if not value:
        return ""
    try:
        parts = urlsplit(urljoin(base, value.strip()))
        if parts.scheme != "https" or not parts.hostname or parts.username or parts.password or parts.port:
            return ""
    except ValueError:
        return ""
    return urlunsplit(parts._replace(fragment=""))


def media(root, url, kind):
    if root is None:
        return [], []
    if kind == "paper":
        image_nodes = root.select("figure img")
    else:
        image_nodes = root.select("img")
    images = {}
    for node in image_nodes:
        src = https_url(url, node.get("data-src") or node.get("src"))
        if not src or re.search(r"qrcode|avatar|share-icon|\.svg(?:\?|$)", src, re.I):
            continue
        if kind == "paper" and not urlsplit(src).path.startswith("/html/"):
            continue
        figure = node.find_parent("figure")
        caption = figure.find("figcaption") if figure else None
        images.setdefault(src, clip(caption.get_text(" ", strip=True) if caption else node.get("alt"), 105))
        if len(images) >= 2:
            break
    links = {}
    for node in root.select("a[href]"):
        href = https_url(url, node.get("href"))
        label = clip(node.get_text(" ", strip=True), 100)
        if not href or not label or href == https_url(url, url) or node["href"].startswith("#"):
            continue
        if kind == "paper" and urlsplit(href).hostname not in ARXIV_LINKS:
            continue
        if label in {"原文", "阅读原文", "阅读更多", "点击这里", "Read more"}:
            label = urlsplit(href).hostname
        links.setdefault(href, label)
        if len(links) >= 4:
            break
    return ([{"url": src, "caption": label} for src, label in images.items()],
            [{"url": href, "label": label} for href, label in links.items()])


def reading(text, kind, root=None, url="", paper=False):
    limit = 1 if kind == "公开索引摘编" else 3
    points = points_from(text, limit, 80 if kind == "公开索引摘编" else 210)
    images, links = media(root, url, "paper" if paper else "social")
    if not (points or images or links):
        return {}
    return {"kind": kind, "points": points, "images": images, "links": links}


def paper_reading(url, abstract="", html_url=None, document=None):
    links = [{"url": url.replace("/abs/", "/pdf/"), "label": "PDF"}]
    root = None
    if document:
        root = BeautifulSoup(document, "html.parser")
        body = root.select_one(".ltx_abstract, blockquote.abstract")
        if body:
            abstract = re.sub(r"^abstract\s*:?\s*", "", body.get_text(" ", strip=True), flags=re.I)
    if html_url:
        links.append({"url": html_url, "label": "arXiv HTML"})
    kind = "论文摘要摘编"
    notes = reading(abstract, kind, root, html_url or url, paper=True)
    return {
        "kind": kind, "points": notes.get("points", []), "images": notes.get("images", []),
        "links": links + [link for link in notes.get("links", []) if link["url"] not in {entry["url"] for entry in links}],
    }


def social_reading(url, description, document=None, *, publisher=False, preview_kind=None):
    if document:
        doc = BeautifulSoup(document, "html.parser")
        body = doc.select_one("#js_content, #detail-desc, .note-content")
        if body:
            for elem in body.select("script, style, iframe"):
                elem.decompose()
            blocks = [node.get_text(" ", strip=True) for node in body.select("p")]
            text = "\n".join(blocks) if any(blocks) else body.get_text(" ", strip=True)
            result = reading(text, "公开正文摘编", body, url)
            if result.get("points"):
                return result
        if "xiaohongshu.com" in urlsplit(url).netloc:
            tag = doc.select_one('meta[property="og:description"]')
            if tag:
                return reading(tag.get("content", ""), "公开索引摘编", url=url)
    preview = BeautifulSoup(description, "html.parser")
    if publisher or preview_kind:
        for element in preview.select("pre, script, style"):
            element.decompose()
        paragraphs = [node.get_text(" ", strip=True) for node in preview.select("p")]
        text = "\n".join(filter(None, paragraphs)) or preview.get_text(" ", strip=True)
        return reading(text, preview_kind or "官方发布摘编", preview, url)
    return reading(preview.get_text(" ", strip=True), "公开索引摘编", preview, url)


def merge_reading(existing, fresh):
    if not existing or not fresh:
        return fresh or existing
    old_score = (bool(existing["points"]), CONTENT_ORDER[existing["kind"]])
    new_score = (bool(fresh["points"]), CONTENT_ORDER[fresh["kind"]])
    selected = fresh if new_score >= old_score else existing
    return {
        **selected,
        "images": fresh["images"] or existing["images"],
        "links": list({link["url"]: link for link in existing["links"] + fresh["links"]}.values())[:6],
    }
