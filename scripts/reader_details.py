"""Extract short reading notes and related media from public source material."""

import re
from urllib.parse import urljoin, urlsplit, urlunsplit


SENTENCES = re.compile(r"(?<=[。！？])\s*|(?<=[.!?])\s+(?=[A-Z0-9“‘])")
CONTENT_ORDER = {
    "技术要点 · 原帖与官方资料": 4,
    "公开正文摘编": 3, "官方发布摘编": 3, "公开来源摘编": 3, "论文摘要摘编": 2, "公开索引摘编": 1,
}
ARXIV_LINKS = {"arxiv.org", "www.arxiv.org", "github.com", "huggingface.co", "doi.org", "aclanthology.org"}
ARXIV_REFERENCE = re.compile(
    r"https?://(?:(?:www\.)?arxiv\.org/(?:abs|html|pdf)/|doi\.org/10\.48550/arxiv\.)"
    r"(\d{4}\.\d{4,5})(?:v\d+)?(?:\.pdf)?(?![a-z0-9])", re.I,
)

UNRELATED_IMAGE = re.compile(
    r"二维码|关注公众号|作者(?:照片|头像)|本文作者|嘉宾照片|宣传海报|广告|"
    r"qr[\s-]*code|qrcode|avatar|headshot|author photo|banner|share[- ]icon|sponsor(?:ed)?|\blogo\b",
    re.I,
)
GENERIC_CAPTION = re.compile(r"(?:(?:an? )?image|thumbnail|picture|photo|refer to caption|配图|图片|封面图|插图)[.!。]?", re.I)
TECHNICAL_FIGURE = re.compile(r"^\s*(?:fig(?:ure)?\.?|图)\s*[a-z]?\d+.{0,120}(?:架构|流程|模块|性能|实验|消融|对比|评估|结果|architecture|pipeline|benchmark|experiment|ablation|performance|results?)", re.I)
IMAGE_STOP_WORDS = {"article", "could", "image", "model", "models", "paper", "post", "research", "showing", "their", "these", "using", "video", "which", "would"}

IMAGE_WORDS = re.compile(r"[a-z0-9][a-z0-9.-]{4,}")
TECHNICAL_DETAIL = re.compile(
    r"参数|上下文|架构|路由|稀疏注意力|推理|训练|量化|解码|显存|缓存|并行|"
    r"实测|评测|基准|测试结果|实验结果|准确率|错误率|吞吐|延迟|耗时|复现|空间音频|3D\s*声场|"
    r"(?:生成|输出|实现).{0,10}(?:声场|前端|界面)|"
    r"\b(?:benchmark|latency|throughput|parameters|inference|training|accuracy)\b", re.I,
)
MEASURED_RESULT = re.compile(r"\d+(?:\.\d+)?\s*(?:%|[×倍分秒亿万]|小时|毫秒|ms\b|tokens?\b)", re.I)

def clip(text, size):
    text = " ".join((text or "").split())
    if len(text) <= size:
        return text
    return text[:size - 1].rstrip() + "…"


def points_from(text, limit=3, width=240, *, technical=False):
    minimum_length = 12 if technical else 25
    paragraphs = []
    for paragraph in text.splitlines():
        if len(paragraph.strip()) > minimum_length:
            paragraphs.extend(SENTENCES.split(paragraph.strip()))
    sentences = [
        sentence.strip() for sentence in paragraphs
        if len(sentence.strip()) > minimum_length and not re.match(r"^(编辑[｜|：]|作者[｜|：]|关注公众号)", sentence)
    ]
    if technical:
        sentences = [sentence for sentence in sentences if TECHNICAL_DETAIL.search(sentence)]
        sentences = sorted(dict.fromkeys(sentences), key=lambda sentence: bool(MEASURED_RESULT.search(sentence)), reverse=True)[:limit]
    elif len(sentences) > limit:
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


def related_caption(title, caption, paper=False):
    if len(caption) < 6 or GENERIC_CAPTION.fullmatch(caption) or UNRELATED_IMAGE.search(caption):
        return False
    if paper or TECHNICAL_FIGURE.search(caption):
        return True
    title_words = set(IMAGE_WORDS.findall(title.lower())) - IMAGE_STOP_WORDS
    if title_words.intersection(IMAGE_WORDS.findall(caption.lower())):
        return True
    fragments = (word[i:i + 4] for word in re.findall(r"[\u3400-\u9fff]{4,}", title) for i in range(len(word) - 3))
    return any(fragment in caption for fragment in fragments)


def with_related_images(item, paper=False):
    entry = item.get("reading")
    if not entry or not entry.get("images"):
        return item
    images = [
        image for image in entry["images"]
        if entry["kind"] != "公开索引摘编"
        and related_caption(item["title"], image.get("caption", ""), paper)
    ]
    return {**item, "reading": {**entry, "images": images}} if images != entry["images"] else item


def media(root, url, kind, title, show_images):
    if root is None:
        return [], []
    selector = "figure img" if kind == "paper" else "img"
    image_nodes = root.select(selector) if show_images else ()
    images = {}
    for node in image_nodes:
        src = https_url(url, node.get("data-src") or node.get("src"))
        if not src or UNRELATED_IMAGE.search(urlsplit(src).path) or re.search(r"\.svg(?:\?|$)", src, re.I):
            continue
        if kind == "paper" and not urlsplit(src).path.startswith("/html/"):
            continue
        figure = node.find_parent("figure")
        caption = figure.find("figcaption") if figure else None
        label = clip(caption.get_text(" ", strip=True) if caption else node.get("alt"), 105)
        if not related_caption(title, label, kind == "paper"):
            continue
        images.setdefault(src, label)
        if len(images) >= 2:
            break
    links = {}
    if kind == "social":
        paper_ids = list(dict.fromkeys(ARXIV_REFERENCE.findall(root.get_text(" ", strip=True))))
        links.update((f"https://arxiv.org/abs/{paper_id}", "arXiv") for paper_id in paper_ids[:2])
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


def reading(text, kind, root=None, url="", paper=False, title="", *, technical=False):
    limit = 1 if kind == "公开索引摘编" else 3
    width = 80 if kind == "公开索引摘编" and not technical else 210
    points = points_from(text, limit, width, technical=technical)
    images, links = media(root, url, "paper" if paper else "social", title, kind != "公开索引摘编")
    if not (points or images or links):
        return {}
    return {"kind": kind, "points": points, "images": images, "links": links}


def paper_reading(url, abstract="", html_url=None, document=None):
    links = [{"url": url.replace("/abs/", "/pdf/"), "label": "PDF"}]
    root = None
    if document:
        from bs4 import BeautifulSoup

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


def social_reading(url, description, document=None, *, title="", publisher=False, preview_kind=None):
    from bs4 import BeautifulSoup

    technical = urlsplit(url).hostname in {"mp.weixin.qq.com", "www.xiaohongshu.com", "xiaohongshu.com"}
    if document:
        doc = BeautifulSoup(document, "html.parser")
        body = doc.select_one("#js_content, #detail-desc, .note-content")
        if body:
            for elem in body.select("script, style, iframe"):
                elem.decompose()
            blocks = [node.get_text(" ", strip=True) for node in body.select("p")]
            text = "\n".join(blocks) if any(blocks) else body.get_text(" ", strip=True)
            result = reading(text, "公开正文摘编", body, url, title=title, technical=technical)
            if result.get("points"):
                return result
        if "xiaohongshu.com" in urlsplit(url).netloc:
            tag = doc.select_one('meta[property="og:description"]')
            if tag:
                return reading(tag.get("content", ""), "公开索引摘编", url=url, technical=technical)
    preview = BeautifulSoup(description, "html.parser")
    if publisher or preview_kind:
        for element in preview.select("pre, script, style"):
            element.decompose()
        paragraphs = [node.get_text(" ", strip=True) for node in preview.select("p")]
        text = "\n".join(filter(None, paragraphs)) or preview.get_text(" ", strip=True)
        return reading(text, preview_kind or "官方发布摘编", preview, url, title=title)
    return reading(preview.get_text(" ", strip=True), "公开索引摘编", preview, url, technical=technical)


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
