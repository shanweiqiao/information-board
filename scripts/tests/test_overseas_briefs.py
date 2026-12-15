"""Regression tests for hourly overseas translation and summary generation."""

from pathlib import Path
import json
import sys
import tempfile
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

    @patch.object(briefs, "generate")
    def test_retry_english_product_name_without_losing_summary(self, generate):
        generate.side_effect = [{**BRIEF, "titleZh": ITEM["title"]}, {"titleZh": BRIEF["titleZh"]}]
        result = briefs.translate("", ITEM, articles.material(ITEM), 0)
        self.assertEqual(result["summaryZh"], BRIEF["summaryZh"])
        self.assertEqual(result["titleZh"], BRIEF["titleZh"])
        self.assertEqual(generate.call_count, 2)

    @patch.object(briefs, "generate")
    def test_output_limit_retries_with_a_shorter_description(self, generate):
        short = {field: BRIEF[field] for field in ("titleZh", "summaryZh")}
        generate.side_effect = [ValueError("output limit"), short]
        source = "First sentence. Second sentence. Additional material. " * 30
        result = briefs.translate("", ITEM, (source, "excerpt"), 0)
        self.assertTrue(briefs.validated(result))
        self.assertEqual(result["summaryEn"], "First sentence. Second sentence.")
        self.assertNotIn("Additional material", generate.call_args.args[2]["description"])

    @patch.object(briefs, "generate")
    def test_distinguish_hosted_from_self_hosted(self, generate):
        for headline, prefix in (("Hosted inference", "托管"), ("Self-hosted inference", "自托管")):
            generate.return_value = {**BRIEF, "titleZh": "自托管推理服务"}
            result = briefs.translate("", {**ITEM, "title": headline}, articles.material(ITEM), 0)
            self.assertEqual(result["titleZh"], prefix + "推理服务")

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

    @patch.object(briefs, "generate", side_effect=TimeoutError)
    def test_generation_failure_does_not_cache_placeholders(self, generate):
        self.assertIsNone(briefs.translate("", ITEM, articles.material(ITEM), 0))
        self.assertEqual(generate.call_count, 2)


if __name__ == "__main__":
    unittest.main()
