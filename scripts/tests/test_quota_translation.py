"""Translation is optional and cannot override the source or the schedule."""
from contextlib import nullcontext
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import translate_quota as quota


class QuotaTranslations(unittest.TestCase):
    def test_reuse_only_exact_text_and_skip_curated_entries(self):
        post = {"id": "123", "original": "Reset tomorrow.", "autoSummary": True}
        notices = {"codex": [post, {"id": "456", "original": "Reset today."}]}
        saved = {"123": {"original": post["original"], "zh": "明天重置。"}}
        self.assertEqual(list(quota.missing(notices, saved)), [])
        post["original"] = "Updated."
        self.assertEqual(list(quota.missing(notices, saved)), [("123", "Updated.")])

    def test_only_translations_are_written_and_failed_items_retry(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            source = root / "ai-quota.json"
            output = root / "ai-quota-translations.json"
            notices = {"codex": [
                {"id": "1", "original": "Reset confirmed.", "autoSummary": True},
                {"id": "2", "original": "Another tomorrow.", "autoSummary": True},
            ]}
            source.write_text(json.dumps(notices))
            output.write_text("{}")
            with (patch.object(quota, "DATA", root), patch.object(quota, "OUTPUT", output),
                  patch.object(quota, "install", return_value=("engine", None, "weights")),
                  patch.object(quota, "inference", return_value=nullcontext("local")),
                  patch.object(quota, "translate_text", side_effect=["额度已重置。", None]),
                  patch.object(sys, "argv", ["translate_quota.py", "--cache", d]),
                  patch("builtins.print")):
                quota.main()
            self.assertEqual(json.loads(source.read_text()), notices)
            saved = json.loads(output.read_text())
            self.assertEqual(saved["1"]["zh"], "额度已重置。")
            self.assertEqual(list(quota.missing(notices, saved)), [("2", "Another tomorrow.")])
