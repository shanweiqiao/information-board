import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import ai_prices as prices
import update_ai_news as news


class ModelPrices(unittest.TestCase):
    def test_new_openai_flagship_uses_standard_text_rates(self):
        path = '/api/docs/models/gpt-6.4-astra'
        catalog = f"""<main><a href="{path}">GPT‑6.4 Astra</a>
            <a href="{path}/">Our flagship model for tough projects</a></main>"""
        detail = """GPT-6.4 Astra Text tokens Per 1M tokens Input $8.00
            Cached input $0.40 Cache writes $10 Output $40.00
            Long context Input $16.00 Output $60"""
        pages = {prices.OPENAI: catalog, 'https://developers.openai.com' + path: detail}
        model, = prices.openai(pages.__getitem__, set())
        self.assertEqual((model['model'], model['inputPrice'], model['outputPrice']),
                         ('GPT-6.4 Astra', 8, 40))
        pages[prices.OPENAI] = catalog.replace('Our flagship', 'A legacy')
        with self.assertRaises(ValueError):
            prices.openai(pages.__getitem__, set())

    def test_claude_includes_the_coding_leader(self):
        table = """## Latest models
| Feature | Claude Fable 5.2 | Claude Opus 5.5 |
| Model page | [Claude Fable 5.2](https://platform.claude.com/docs/en/models/fable-5-2/overview) | [Claude Opus 5.5](https://platform.claude.com/docs/en/models/opus-5-5/overview) |
| [Pricing](pricing) | $8 / input MTok, $40 / output MTok | $4 / input MTok, $20 / output MTok |
"""
        self.assertEqual(len(prices.claude(lambda _: table, set())), 1)
        models = prices.claude(lambda _: table, {'Claude Opus 5.5'})
        self.assertEqual([(m['model'], m['inputPrice'], m['outputPrice']) for m in models],
                         [('Claude Fable 5.2', 8, 40), ('Claude Opus 5.5', 4, 20)])

    def test_gemini_paid_standard_price_only(self):
        table = """<table><thead><tr><th></th><th>Free</th><th>Paid Tier, per 1M tokens in USD</th></tr></thead>
        <tbody><tr><td>Input price</td><td>Free</td><td>$4</td></tr>
        <tr><td>Output price (including thinking tokens)</td><td>Free</td><td>$20</td></tr></tbody></table>"""
        page = ('## Gemini 4 Carbon {#gemini-4-carbon}\nOur most capable reasoning model.\n'
                'Standard\n' + table + '\nBatch\n' + table.replace('$4', '$2') + '\n')
        model, = prices.gemini(lambda _: page, set())
        self.assertEqual((model['inputPrice'], model['outputPrice']), (4, 20))
        for invalid in (page + page, page.replace('Standard', 'Batch')):
            with self.assertRaises(ValueError):
                prices.gemini(lambda _: invalid, set())

    def test_only_failed_provider_retries_and_keeps_previous_verification(self):
        old = '2026-12-17T02:00:00+00:00'
        now = datetime(2026, 12, 18, 4, tzinfo=timezone.utc)
        cached = {'provider': 'openai', 'model': 'Previous', 'inputPrice': 1, 'outputPrice': 2}
        previous = {'models': [cached], 'checks': {'openai': old}}
        failed = Mock(side_effect=ValueError('changed layout'))
        ok = Mock(return_value=[{'model': 'New', 'inputPrice': 4, 'outputPrice': 20}])
        sources = {'openai': ('OpenAI', failed), 'gemini': ('Google', ok)}
        with patch.dict(prices.SOURCES, sources, clear=True), patch('builtins.print'):
            result = prices.usage_costs(None, {}, previous, now)
            self.assertEqual(result['checks'], {'openai': old, 'gemini': now.isoformat()})
            self.assertEqual(result['models'][0], cached)
            self.assertTrue(result['models'][1]['flagship'])
            self.assertEqual(prices.usage_costs(None, {}, result, now), result)
            self.assertEqual((failed.call_count, ok.call_count), (2, 1))


def rss_item(title, link, date='Mon, 14 Dec 2026 18:00:00 +0000'):
    return (f'<item><title>{title}</title><link>{link}</link><pubDate>{date}</pubDate>'
            '<category>Product</category></item>')


class OfficialReleases(unittest.TestCase):
    def test_product_and_nonbreaking_hyphen_model_are_distinct(self):
        feed = ('<rss><channel>' + rss_item('Meet Skydive', '/index/meet-skydive/')
                + rss_item('Introducing GPT‑6.3 Astra', '/index/introducing-gpt-6-3-astra/')
                + rss_item('Other site', 'https://example.org/index/fake')
                + rss_item('Bad date', '/index/invalid/', 'not a date') + '</channel></rss>')
        with patch.object(news, 'fetch', return_value=feed.encode()):
            result = news.openai_announcements()
        self.assertEqual([x['title'] for x in result['product']], ['Meet Skydive'])
        self.assertEqual([x['title'] for x in result['model']], ['Introducing GPT‑6.3 Astra'])

    def test_matched_translation_survives_expiry_but_not_a_changed_headline(self):
        url = 'https://openai.com/index/meet-skydive'
        original = {'url': url + '/', 'title': 'Meet Skydive'}
        translated = dict(original)
        first = {'openai-products': {'items': [translated]}}
        news.reuse_translations(first, {}, {url: {'sourceTitle': original['title'], 'titleZh': '认识 Skydive'}})
        self.assertEqual(translated['titleZh'], '认识 Skydive')
        next_items = [dict(original), dict(original, title='A correction')]
        news.reuse_translations({'openai-products': {'items': next_items}}, first, {})
        self.assertEqual(next_items[0], translated)
        self.assertNotIn('titleZh', next_items[1])

    def test_anthropic_and_claude_sources(self):
        article = '<article><time>Dec 17, 2026</time><a href="/news/new"><h2>Introducing Claude Conjectures</h2></a></article>'
        page = '<main>' + article + article.replace('Conjectures', 'Opus 5.5') + '</main>'
        feed = '<rss><channel>' + rss_item('New feature', '/resources/articles/feature') + '</channel></rss>'
        with patch.object(news, 'fetch', side_effect=[page, feed]):
            self.assertEqual([i['title'] for i in news.anthropic_launches()], ['Introducing Claude Conjectures'])
            self.assertEqual(news.claude_articles()[0]['url'], 'https://claude.com/resources/articles/feature')


if __name__ == '__main__':
    unittest.main()
