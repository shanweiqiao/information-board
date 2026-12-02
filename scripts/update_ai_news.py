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
HEADERS = {'User-Agent': 'Mozilla/5.0 (compatible; PublicAIResearchBoard/1.0)', 'Accept': '*/*'}


def fetch(url):
    with urlopen(Request(url, headers=HEADERS), timeout=18) as response:
        content = response.read(5_000_001)
        if len(content) > 5_000_000:
            raise ValueError('source exceeded the response limit')
        return content


def record(title, url, published, kind):
    return {'title': title, 'url': url.rstrip('/') + '/', 'date': published, 'kind': kind}


def normalized_title(value):
    return ' '.join(value.split())


def link_on(source, href):
    parsed = urlsplit(urljoin(source, href))
    if parsed.hostname != urlsplit(source).hostname or parsed.scheme != 'https':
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


def openai_models():
    feed = ElementTree.fromstring(fetch(OPENAI_FEED))
    results = []
    announcement = re.compile(
        r'^(?:introducing |announcing |meet |previewing |releasing |launching )?(?:openai )?(?:GPT[-– ]|o[134](?:\b|[-–])|Sora\b)', re.I
    )
    preview = re.compile(r'\b(?:preview|early access|coming soon)\b', re.I)
    for item in feed.findall('./channel/item'):
        title = normalized_title(item.findtext('title', ''))
        url = link_on(OPENAI_FEED, item.findtext('link', ''))
        date = item.findtext('pubDate')
        if not url or '/index/' not in url or not date:
            continue
        categories = {tag.text for tag in item.findall('category')}
        if categories.intersection({'Science', 'Research', 'Engineering', 'Safety'}):
            continue
        if not announcement.search(title) and not re.search(r'\b(?:introducing|announcing|releasing) (?:openai )?(?:GPT[-– ]|o[134]\b|Sora\b)', title, re.I):
            continue
        day = parsedate_to_datetime(date).astimezone(PACIFIC).date().isoformat()
        results.append(record(title, url, day, 'preview' if preview.search(title) else 'model'))
    return unique_latest(results)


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
    'openai-models': ('openai', OPENAI_FEED, openai_models),
    'anthropic-research': ('anthropic', ANTHROPIC_RESEARCH, lambda: anthropic_index(ANTHROPIC_RESEARCH, 'research')),
    'anthropic-models': ('anthropic', ANTHROPIC_MODELS, lambda: anthropic_index(ANTHROPIC_MODELS, 'model')),
}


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
            print(f'{key}: {error}', flush=True)
            return key, {'provider': provider, 'url': url, 'checkedAt': cached.get('checkedAt'), 'items': cached.get('items', [])}

    with ThreadPoolExecutor(max_workers=len(SOURCES)) as pool:
        sources = dict(pool.map(refresh, SOURCES.items()))
    if not any(feed['items'] for feed in sources.values()):
        raise SystemExit('No verified news available.')
    result = {'schema': 1, 'sources': sources}
    temporary = SNAPSHOT.with_suffix('.tmp')
    temporary.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    temporary.replace(SNAPSHOT)


if __name__ == '__main__':
    argparse.ArgumentParser(description='Collect the official OpenAI and Anthropic research and model news.').parse_args()
    update_news()
