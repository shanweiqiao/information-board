import argparse
import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen
from xml.etree import ElementTree
from zoneinfo import ZoneInfo

from bs4 import BeautifulSoup


ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT / 'data' / 'ai-news.json'
PACIFIC = ZoneInfo('America/Los_Angeles')
OPENAI_RESEARCH = 'https://openai.com/news/research/'
OPENAI_FEED = 'https://openai.com/news/rss.xml'
ANTHROPIC_RESEARCH = 'https://www.anthropic.com/research'
ANTHROPIC_MODELS = 'https://www.anthropic.com/news/models'
ANTHROPIC_NEWS = 'https://www.anthropic.com/news'
CLAUDE_FEED = 'https://claude.com/resources/articles/rss.xml'
HEADERS = {'User-Agent': 'Mozilla/5.0 (compatible; PublicAIResearchBoard/1.0)', 'Accept': '*/*'}


def fetch(url):
    with urlopen(Request(url, headers=HEADERS), timeout=18) as response:
        content = response.read(5_000_001)
        if len(content) > 5_000_000:
            raise ValueError('source exceeded the response limit')
        return content


def record(title, url, published, kind):
    # Use the official canonical path for each site and avoid redirecting every Claude link.
    canonical = url.rstrip('/') + ('/' if urlsplit(url).hostname == 'openai.com' else '')
    return {'title': title, 'url': canonical, 'date': published, 'kind': kind}


def normalized_title(value):
    return ' '.join(value.split())


def link_on(source, href):
    parsed = urlsplit(urljoin(source, href))
    if parsed.netloc != urlsplit(source).netloc or parsed.scheme != 'https':
        return None
    return f'{parsed.scheme}://{parsed.netloc}{parsed.path}'


def unique_latest(items):
    unique = {item['url']: item for item in items}
    return sorted(unique.values(), key=lambda item: item['date'], reverse=True)[:14]


def openai_research():
    page = BeautifulSoup(fetch(OPENAI_RESEARCH), 'html.parser')
    results = []
    for link in page.select('main a[href]'):
        date = link.find('time')
        title_node = link.select_one('h2, h3, h4, .text-h5')
        label = link.get('aria-label', '')
        title = title_node.get_text(' ', strip=True) if title_node else label.rsplit(' - ', 2)[0]
        url = link_on(OPENAI_RESEARCH, link['href'])
        if not date or not title or not url or '/index/' not in url:
            continue
        day = date.get('datetime', '')[:10]
        if re.fullmatch(r'\d{4}-\d{2}-\d{2}', day):
            results.append(record(normalized_title(title), url, day, 'research'))
    return unique_latest(results)


# Some official headlines use a nonbreaking hyphen, e.g. GPT‑6.3.
MODEL = re.compile(
    r'^(?:(?:introducing|announcing|meet|previewing|releasing|launching) )?(?:openai )?'
    r'(?:GPT[- ]\d|o[134](?:\b|-)|Sora\b)', re.I
)
PREVIEW = re.compile(r'\b(?:preview|early access|coming soon)\b', re.I)


def feed_records(url):
    feed = ElementTree.fromstring(fetch(url))
    for item in feed.findall('./channel/item'):
        title = normalized_title(item.findtext('title') or '')
        link = link_on(url, item.findtext('link') or '')
        if not title or not link:
            continue
        try:
            day = parsedate_to_datetime(item.findtext('pubDate') or '').astimezone(PACIFIC).date().isoformat()
        except (TypeError, ValueError, OverflowError):
            continue
        yield title, link, day, {tag.text for tag in item.findall('category')}


def openai_announcements():
    groups = {'model': [], 'product': []}
    for title, url, day, categories in feed_records(OPENAI_FEED):
        if not urlsplit(url).path.startswith('/index/'):
            continue
        normalized = re.sub(r'[‐‑‒–—−]', '-', title)
        if MODEL.search(normalized) and not categories.intersection({'Research', 'Science', 'Safety', 'Engineering'}):
            groups['model'].append(record(title, url, day, 'preview' if PREVIEW.search(title) else 'model'))
        elif 'Product' in categories:
            groups['product'].append(record(title, url, day, 'product'))
    return {kind: unique_latest(rows) for kind, rows in groups.items()}


def claude_articles():
    return unique_latest([
        record(title, url, day, 'product') for title, url, day, _ in feed_records(CLAUDE_FEED)
        if urlsplit(url).path.startswith('/resources/articles/')
    ])


def anthropic_launches():
    # The main newsroom also links to releases outside /news/product.
    from reader_overseas import newsroom_items
    source = {'index': 'anthropic', 'url': ANTHROPIC_NEWS, 'zone': 'America/Los_Angeles'}
    return unique_latest([
        record(item['title'], url, item['publishedDay'], 'product')
        for item in newsroom_items(source, fetch(ANTHROPIC_NEWS))
        if (url := link_on(ANTHROPIC_NEWS, item['url']))
        and re.match(r'(?:introducing|announcing|meet|launching|releasing)\b', item['title'], re.I)
        and not re.search(r'Claude (?:Opus|Fable|Haiku|Sonnet|Mythos)\s+\d', item['title'], re.I)
    ])


def anthropic_index(source, kind):
    page = BeautifulSoup(fetch(source), 'html.parser')
    results = []
    for element in page.select('main time'):
        value = element.get('datetime') or element.get_text(' ', strip=True)
        try:
            day = (datetime.fromisoformat(value[:10]) if re.match(r'\d{4}-\d{2}-\d{2}', value)
                   else datetime.strptime(value, '%b %d, %Y')).date().isoformat()
        except ValueError:
            continue
        for parent in list(element.parents)[:5]:
            if len(parent.find_all('time')) > 1:
                break
            candidates = []
            if parent.name == 'a' and parent.get('href'):
                candidates.append(parent)
            candidates.extend(parent.select('a[href]'))
            for anchor in candidates:
                href = anchor['href']
                url = link_on(source, href)
                if not url:
                    continue
                path = urlsplit(url).path.strip('/')
                if kind == 'research' and not re.fullmatch(r'research/[^/]+', path):
                    continue
                if kind == 'model' and not re.fullmatch(r'(?:news/)?[^/]+', path):
                    continue
                heading = anchor.find(['h2', 'h3', 'h4'])
                title = normalized_title((heading or anchor).get_text(' ', strip=True))
                title = normalized_title(title.replace(value, '').removeprefix('Read more '))
                if len(title) < 8 or title.lower() in {'read more', 'learn more', 'read the article'}:
                    continue
                variant = 'preview' if kind == 'model' and re.search(r'\b(?:preview|early access|coming soon)\b', title, re.I) else kind
                results.append(record(title, url, day, variant))
                break
            else:
                continue
            break
    return unique_latest(results)


SOURCES = {
    'openai-research': ('openai', OPENAI_RESEARCH, openai_research),
    'claude-articles': ('anthropic', CLAUDE_FEED, claude_articles),
    'anthropic-launches': ('anthropic', ANTHROPIC_NEWS, anthropic_launches),
    'anthropic-research': ('anthropic', ANTHROPIC_RESEARCH, lambda: anthropic_index(ANTHROPIC_RESEARCH, 'research')),
    'anthropic-models': ('anthropic', ANTHROPIC_MODELS, lambda: anthropic_index(ANTHROPIC_MODELS, 'model')),
}


def reuse_translations(sources, previous, briefs):
    # Keep a matched translation when the article ages out of the seven-day reader.
    saved = {(item['url'].rstrip('/'), item['title']): item['titleZh']
             for feed in previous.values() for item in feed['items'] if item.get('titleZh')}
    saved.update({(url.rstrip('/'), brief['sourceTitle']): brief['titleZh']
                  for url, brief in briefs.items() if brief.get('titleZh') and brief.get('sourceTitle')})
    for feed in sources.values():
        for item in feed['items']:
            title = saved.get((item['url'].rstrip('/'), item['title']))
            if title:
                item['titleZh'] = title


def update_news():
    previous = json.loads(SNAPSHOT.read_text(encoding='utf-8')) if SNAPSHOT.exists() else {}
    current = datetime.now(timezone.utc).isoformat(timespec='seconds')

    def refresh(entry):
        key, (provider, url, collect) = entry
        cached = previous.get('sources', {}).get(key, {})
        try:
            items = collect()
            if not items:
                raise ValueError('no articles matched the official source')
            print(f'{key}: {len(items)} records', flush=True)
            return key, {'provider': provider, 'url': url, 'checkedAt': current, 'items': items}
        except Exception as error:
            print(f'::warning::{key}: {error}. Keeping previous items.', flush=True)
            return key, {'provider': provider, 'url': url, 'checkedAt': cached.get('checkedAt'), 'items': cached.get('items', [])}

    with ThreadPoolExecutor(max_workers=len(SOURCES) + 1) as pool:
        # Submit the shared feed first; each category retains its own last good snapshot.
        announcements = pool.submit(openai_announcements)
        feeds = {**SOURCES,
                 'openai-models': ('openai', OPENAI_FEED, lambda: announcements.result()['model']),
                 'openai-products': ('openai', OPENAI_FEED, lambda: announcements.result()['product'])}
        sources = dict(pool.map(refresh, feeds.items()))
    if not any(feed['items'] for feed in sources.values()):
        raise SystemExit('No verified news available.')
    translations = ROOT / 'data' / 'reader-overseas-briefs.json'
    briefs = json.loads(translations.read_text(encoding='utf-8'))['items'] if translations.exists() else {}
    reuse_translations(sources, previous.get('sources', {}), briefs)
    result = {'schema': 1, 'sources': sources}
    temporary = SNAPSHOT.with_suffix('.tmp')
    temporary.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    temporary.replace(SNAPSHOT)


if __name__ == '__main__':
    argparse.ArgumentParser(description='Collect the official OpenAI and Anthropic research, model and product news.').parse_args()
    update_news()
