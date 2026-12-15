"""Regression tests for hourly overseas translation and summary generation."""

from contextlib import contextmanager
from pathlib import Path
import json
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import reader_article as articles
import update_overseas_briefs as briefs


ITEM = {"title": "Meet Skydive", "url": "https://example.org/post", "source": "demo",
        "excerpt": "Skydive lets ChatGPT operate a Mac in real time."}
BRIEF = {"sourceTitle": ITEM["title"], "scope": "excerpt", "titleZh": "用 Skydive 操作电脑",
         "summaryZh": "Skydive 让用户借助 ChatGPT 实时操作自己的电脑。",
         "summaryEn": "Skydive lets ChatGPT operate a Mac."}


class OverseasTest(unittest.TestCase):
    def setUp(self):
        # Simulated failures must not emit annotations in GitHub Actions.
        silence = patch("builtins.print")
        silence.start()
        self.addCleanup(silence.stop)

    def test_queue_includes_new_stale_and_untranslated_items(self):
        entry = {ITEM["url"]: BRIEF}
        self.assertFalse(list(briefs.missing([ITEM], entry)))
        self.assertEqual(list(briefs.missing([ITEM], {})), [ITEM])
        for change in [{"sourceTitle": "Previous title"}, {"titleZh": ITEM["title"]},
                       {"summaryZh": ""}, {"summaryZh": "English summary only."},
                       {"scope": "headline"}, {"titleZh": "中文标题待更新"}]:
            with self.subTest(change=change):
                self.assertEqual(list(briefs.missing([ITEM], {ITEM["url"]: {**BRIEF, **change}})), [ITEM])

    @patch.object(briefs, "complete")
    def test_summary_and_translation_use_different_servers(self, complete):
        complete.side_effect = [BRIEF["summaryEn"], BRIEF["titleZh"], BRIEF["summaryZh"]]
        servers = []

        @contextmanager
        def inference(engine, weights, directory, workers):
            self.assertFalse(servers, "only one model should be loaded")
            servers.append(weights)
            yield weights
            servers.pop()

        with patch.object(briefs, "install", return_value=("engine", "qwen", "hymt")), \
                patch.object(briefs, "inference", inference):
            records = {}
            briefs.refresh([ITEM], records, Path("."), time.monotonic() + 60)

        self.assertEqual(records[ITEM["url"]], {**BRIEF, "model": "Hy-MT3-7B", "summaryModel": "Qwen3-1.7B"})
        self.assertEqual([call.args[0] for call in complete.call_args_list], ["qwen", "hymt", "hymt"])
        for call, text in zip(complete.call_args_list[1:], [ITEM["title"], BRIEF["summaryEn"]]):
            messages = call.args[1]
            self.assertEqual([msg["role"] for msg in messages], ["user"])
            self.assertTrue(messages[0]["content"].endswith(text))

    def test_technical_glossary_only_includes_nonoverlapping_matches(self):
        prompt = briefs.translation_prompt("Self-hosted LLMs and coding agents with UI Smells")
        self.assertIn("Self-hosted 翻译成 自托管", prompt)
        self.assertNotIn("hosted 翻译成 托管", prompt)
        self.assertIn("LLMs 翻译成 大语言模型", prompt)
        self.assertIn("UI Smells 翻译成 界面设计中的常见问题", prompt)
        self.assertIn("coding agents 翻译成 编程智能体", prompt)
        self.assertNotIn("agents 翻译成 智能体", prompt)
        self.assertNotIn("KV 缓存", prompt)

    def test_headline_style_and_context_dependent_terms(self):
        title = briefs.translation_prompt("Coding agents and reviews", title=True)
        self.assertIn("科技新闻标题", title)
        self.assertIn("reviews 翻译成 代码审查", title)
        self.assertNotIn("代码审查", briefs.translation_prompt("A collection of book reviews"))
        self.assertNotIn("科技新闻标题", briefs.translation_prompt("A summary of the research."))

    @patch.object(briefs, "complete")
    def test_retry_english_title_with_same_english_summary(self, complete):
        complete.side_effect = [ITEM["title"], BRIEF["titleZh"], BRIEF["summaryZh"]]
        record = briefs.translate("hy", ITEM, BRIEF["summaryEn"], "excerpt", 0)
        self.assertEqual(record["summaryEn"], BRIEF["summaryEn"])
        self.assertEqual(record["titleZh"], BRIEF["titleZh"])
        self.assertEqual(complete.call_count, 3)

    @patch.object(briefs, "complete")
    def test_summary_retries_with_a_shorter_description(self, complete):
        complete.side_effect = [ValueError("output limit"), BRIEF["summaryEn"]]
        result = briefs.summarize("qwen", ITEM, "Example. " * 200, 0)
        self.assertEqual(result, BRIEF["summaryEn"])
        lengths = [len(json.loads(call.args[1][1]["content"])["excerpt"]) for call in complete.call_args_list]
        self.assertEqual(lengths, [1000, 450])

    @patch.object(briefs, "complete")
    def test_hn_headline_echo_retries_using_only_the_excerpt(self, complete):
        title = "A collaborative editor for musicians"
        item = {**ITEM, "title": "Show HN: " + title}
        complete.side_effect = [title, "The editor lets musicians add notes and rests."]
        summary = briefs.summarize("qwen", item, "Musicians can add notes and rests.", 0)
        self.assertIn("notes and rests", summary)
        prompts = [json.loads(call.args[1][1]["content"]) for call in complete.call_args_list]
        self.assertEqual(prompts[0]["headline"], title)
        self.assertNotIn("headline", prompts[1])

    @patch.object(briefs, "complete")
    def test_product_name_remains_intact(self, complete):
        complete.side_effect = ["认识跳伞", BRIEF["summaryZh"]]
        result = briefs.translate("hy", ITEM, BRIEF["summaryEn"], "excerpt", 0)
        self.assertIn("Skydive", result["titleZh"])
        for call in complete.call_args_list:
            self.assertIn("Skydive 翻译成 Skydive", call.args[1][0]["content"])

    @patch.object(briefs, "complete")
    def test_distinguish_hosted_from_self_hosted(self, complete):
        for headline, prefix in (("Hosted inference", "托管"), ("Self-hosted inference", "自托管")):
            complete.return_value = "自托管推理服务"
            result = briefs.translate_text("hy", headline, 0, title=True)
            self.assertEqual(result, prefix + "推理服务")

    @patch.object(briefs, "complete")
    def test_title_only_is_labeled_and_never_invents_an_abstract(self, complete):
        complete.return_value = "大语言模型的新进展"
        record = briefs.translate("hy", ITEM, None, "headline", 0)
        self.assertEqual(complete.call_count, 1)
        self.assertNotIn("summaryModel", record)
        self.assertEqual(record["scope"], "headline")
        self.assertEqual(record["summaryEn"], ITEM["title"])
        self.assertIn(record["titleZh"], record["summaryZh"])

    @patch.object(briefs, "complete")
    def test_missing_summary_translation_never_commits_half_a_brief(self, complete):
        complete.side_effect = [BRIEF["titleZh"], "English text", TimeoutError]
        self.assertIsNone(briefs.translate("hy", ITEM, BRIEF["summaryEn"], "excerpt", 0))
        self.assertEqual(complete.call_count, 3)

    @patch.object(briefs, "refresh")
    def test_existing_reviewed_translations_do_not_load_models(self, refresh):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)
            (path / "reader.json").write_text(json.dumps({"overseas": [ITEM]}))
            output = path / "reader-overseas-briefs.json"
            snapshot = {"items": {ITEM["url"]: {**BRIEF, "model": "人工核对"}}}
            output.write_text(json.dumps(snapshot))
            with patch.object(briefs, "DATA", path), patch.object(briefs, "SNAPSHOT", output), \
                    patch.object(sys, "argv", ["update"]):
                briefs.main()
            refresh.assert_not_called()
            self.assertEqual(json.loads(output.read_text()), snapshot)

    @patch.object(articles, "article_text")
    def test_fetch_an_excerpt_only_if_needed(self, fetch):
        self.assertEqual(articles.material(ITEM), (ITEM["excerpt"], "excerpt"))
        fetch.assert_not_called()
        empty = {**ITEM, "excerpt": ITEM["title"]}
        fetch.return_value = "A description from the public article."
        self.assertEqual(articles.material(empty), (fetch.return_value, "excerpt"))
        fetch.side_effect = TimeoutError
        self.assertEqual(articles.material(empty), ("", "headline"))

    def test_watch_page_uses_public_video_description(self):
        description = 'A talk on voice agents.\nLatency and "streaming".'
        page = json.dumps({"attributedDescription": {"content": description}})
        self.assertEqual(articles.video_description(page), description.replace("\n", " "))
        self.assertEqual(articles.video_description(page[:50]), "")
        self.assertEqual(articles.video_description("<title>YouTube</title>"), "")

    def test_article_reader_rejects_non_public_addresses(self):
        for host in ["127.0.0.1", "10.1.2.3", "169.254.169.254", "::1"]:
            with self.assertRaises(ValueError):
                articles.public_address(host)

    def test_incomplete_run_keeps_successes_for_the_next_refresh(self):
        other = {**ITEM, "url": "https://example.org/follow-up"}
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)
            data = path / "reader.json"
            data.write_text(json.dumps({"overseas": [ITEM, other]}))
            output = path / "reader-overseas-briefs.json"
            output.write_text('{"items": {}}')

            def partially_complete(items, cache, *_):
                self.assertEqual(items, [ITEM, other])
                cache[ITEM["url"]] = BRIEF

            with patch.object(briefs, "DATA", path), patch.object(briefs, "SNAPSHOT", output), \
                    patch.object(briefs, "refresh", partially_complete), patch.object(sys, "argv", ["update"]):
                with self.assertRaises(SystemExit):
                    briefs.main()
                saved = json.loads(output.read_text())["items"]
                self.assertEqual(list(briefs.missing(json.loads(data.read_text())["overseas"], saved)), [other])
                with patch.object(sys, "argv", ["update", "--stage-site"]):
                    briefs.main()
                staged = json.loads(data.read_text())
                self.assertEqual(staged["overseasPending"], [other])
                self.assertEqual(staged["overseas"], [ITEM])


if __name__ == "__main__":
    unittest.main()
