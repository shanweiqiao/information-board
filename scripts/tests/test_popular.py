from copy import deepcopy
from datetime import datetime, timedelta
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

from bs4 import BeautifulSoup

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import update_popular as popular

NOW = datetime.fromisoformat("2026-12-30T11:00:00+08:00")


def example(key, platform="hn", score=300, form="thread"):
    url = f"https://example.org/{key}"
    return popular.candidate(platform, form, "Ask HN: Favorite niche books " + key,
                             url, url, NOW, score, 70)


class DiscoveryTests(unittest.TestCase):
    def test_exclude_tech_sales_and_personal_details(self):
        for title in ["AI agents read fiction books", "New video coding workshop",
                      "Road trip sale", "游记 加微信", "联系 123456789"]:
            self.assertIsNone(popular.topic(title))
        self.assertEqual(popular.topic("Ask HN: what fiction books are you reading?"), "arts")
        self.assertEqual(popular.topic("在云南骑车的一周游记"), "travel")

    def test_distinct_scores_alternate_and_expire(self):
        expired = example("expired", score=5000)
        expired["date"] = (NOW - timedelta(days=30)).date().isoformat()
        a, b = example("a"), example("b", score=600)
        c = example("c", "dev", 8, "reply")
        rows = popular.select([a, expired, c, a, b, example("d", "v2ex", 29)], NOW)
        self.assertEqual(rows, [b, c, a])

    def test_collapse_series_and_prefer_individual_comment(self):
        comment = example("a", "dev", 11, "reply")
        post = example("a", "dev", 150)
        comment["url"] += "/comments/xyz"
        duplicate = example("b", "dev", 190)
        comment["title"] = post["title"] = "Show us your pets #11"
        duplicate["title"] = "Show us your pets #12"
        self.assertEqual(popular.select([post, duplicate, comment], NOW), [comment])

    def test_only_the_comments_own_score_counts(self):
        parent = example("d", "dev", 500)
        parent["thread"] = "https://dev.to/test/story"
        page = BeautifulSoup('''
          <div class="comment root" data-path="/test/story/comments/abc">
            <a class="comment-date"><time datetime="2026-12-28T03:00:00Z"></time></a>
            <div class="comment__body">In my reading group we swap novels for the holidays and tell each other
            what we thought about them when we meet up again in the spring.</div>
            <div class="comment"><span class="reaction-like"><span class="reactions-count">900</span></span></div>
          </div>''', "html.parser")
        self.assertIsNone(popular.top_reply(parent, page))
        page.select_one(".comment .comment").unwrap()
        score = page.select_one(".reactions-count")
        score.string = "7"
        self.assertIsNone(popular.top_reply(parent, page))
        score.string = "8"
        item = popular.top_reply(parent, page)
        self.assertEqual(item["url"], "https://dev.to/test/story/comments/abc")
        self.assertEqual(item["score"], 8)
        self.assertTrue(item["text"].endswith("…"))

    def test_v2ex_thanks_not_floor_number(self):
        parent = example("t", "v2ex", 60)
        page = BeautifulSoup('''
          <div id="r_789"><span class="no">93</span>
            <span class="ago" title="2026-12-29 16:51:11 +08:00"></span>
            <span class="small"><img alt="❤️">5</span>
            <div class="reply_content">每年去不同的地方旅行，回来后把路上看到的事都整理在同一本相册里。</div>
          </div>''', "html.parser")
        item = popular.top_reply(parent, page)
        self.assertEqual(item["score"], 5)
        self.assertEqual(item["url"], parent["thread"] + "?p=1#r_789")
        self.assertEqual(item["date"], "2026-12-29")

    def test_popular_submissions_do_not_determine_blog_authorship(self):
        row = dict(title="A solo trip along the coast", objectID="7321", points=770,
                   num_comments=22, created_at=NOW.isoformat(), url="https://example.org/journal")
        with patch.object(popular, "get", return_value={"hits": [
                row, dict(row, url="javascript:alert(1)"), dict(row, num_comments=19), dict(row, points=149)]}):
            [item] = popular.hacker_news(NOW)
            self.assertEqual(item["url"], row["url"])
            self.assertTrue(item["thread"].endswith("7321"))

    def test_translation_cache_and_feed_failure(self):
        source = example("a")
        fetch = {"hn": lambda now: [deepcopy(source)]}
        [old] = popular.collect(NOW, [], fetch)
        with patch.object(popular, "translate_text", return_value="最喜欢的冷门书"):
            popular.localize("local", old, 100)
        self.assertNotIn("text", old)
        source["score"] += 10
        [updated] = popular.collect(NOW, [old], fetch)
        self.assertEqual(updated["zh"], old["zh"])
        self.assertEqual(updated["score"], 310)
        source["title"] += " and essays"
        [changed] = popular.collect(NOW, [old], fetch)
        self.assertNotIn("zh", changed)

        def closed(now):
            raise TimeoutError()

        self.assertEqual(popular.collect(NOW, [old], {"hn": closed}), [old])

    def test_snapshot_has_both_languages_and_distinct_destinations(self):
        seen = set()
        for row in json.loads(popular.SNAPSHOT.read_text()):
            self.assertIn(row["platform"], popular.SOURCES)
            self.assertTrue(popular.public_link(row["url"]))
            self.assertTrue(popular.public_link(row["thread"]))
            self.assertNotIn(row["url"].split("#")[0], seen)
            seen.add(row["url"].split("#")[0])
            self.assertTrue(row["en"]["title"] and row["zh"]["title"])
            if row["form"] == "reply":
                self.assertNotEqual(row["url"], row["thread"])
                self.assertTrue(row["en"]["body"] and row["zh"]["body"])
