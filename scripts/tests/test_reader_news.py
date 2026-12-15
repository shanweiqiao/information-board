"""Regression checks for the public WeChat index and hourly news collection."""

from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import update_reader as reader


NOW = datetime(2026, 12, 15, 9, 23, tzinfo=timezone.utc)
SOURCE = {"id": "news", "account": "demo", "platform": "wechat", "feed": "https://example.org/rss"}


def post(title, idx=1, account="demo", age=timedelta(hours=1), description=""):
    return {
        "title": title, "published": NOW - age, "description": description,
        "url": f"https://mp.weixin.qq.com/s?__biz={account}&mid=1&idx={idx}&sn=test",
    }


class PublicNewsTest(unittest.TestCase):
    def collect(self, *posts):
        with patch.object(reader, "feed_items", return_value=posts):
            return reader.social_items(SOURCE, NOW)

    def test_all_items_in_one_issue_survive_chinese_word_boundaries(self):
        items = self.collect(post("中国AI视频生成进展"), post("数学家谈AI的未来", 2),
                             post("研究团队揭示Agent安全盲区", 3))
        self.assertEqual([i["topics"] for i in items], [["multimodal"], ["ai-news"], ["agents"]])
        self.assertEqual(len({i["url"] for i in items}), 3)
        self.assertTrue(all(i["publishedAt"] == "2026-12-15T08:23:00Z" for i in items))

    def test_new_topics_only_affect_verified_recent_posts(self):
        items = self.collect(post("普通活动通知"), post("AI视频", account="other"),
                             post("AI研究", age=timedelta(days=8)), post("AI研究", age=timedelta(minutes=-1)),
                             post("RAIL: Passenger Agentship"), post("新模型上线", description="研究智能体推理"))
        self.assertEqual([i["title"] for i in items], ["新模型上线"])
        self.assertNotIn("agents", reader.matching_topics("团队揭示Agent安全盲区"))

    def test_existing_specialist_topics_and_new_models(self):
        items = self.collect(post("全双工语音智能体", 1), post("商汤的SenseNova 6.9 Flash", 2))
        self.assertIn("voice-agent", items[0]["topics"])
        self.assertIn("llm", items[1]["topics"])
        self.assertNotIn("open-model", items[1]["topics"])

    def test_delayed_jobs_respect_recent_checks_and_manual_refresh(self):
        for section in ("social", "overseas"):
            for minutes, due in [(10, False), (48, True), (60, True)]:
                checks = {"news": {"checkedAt": reader.stamp(NOW - timedelta(minutes=minutes))}}
                self.assertEqual(reader.due(SOURCE, section, checks, NOW, False), due)
                self.assertTrue(reader.due(SOURCE, section, checks, NOW, True))


if __name__ == "__main__":
    unittest.main()
