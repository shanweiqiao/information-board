from copy import deepcopy
from datetime import datetime
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import update_people as people


DID = "did:plc:example"
NOW = datetime.fromisoformat("2026-12-30T10:00:00+08:00")
KEY = "3nabcdefghijk"
CATALOG = {"people": {"sam": {"did": DID}}, "items": []}


def post(key=KEY):
    return {"post": {
        "uri": f"at://{DID}/app.bsky.feed.post/{key}",
        "author": {"did": DID},
        "record": {
            "$type": "app.bsky.feed.post", "langs": ["en"], "createdAt": "2026-12-29T21:32:21Z",
            "text": "I spent the morning learning how to make pottery. My first attempt at a teapot still leaks.",
            "embed": {"$type": "app.bsky.embed.images"},
        },
    }}


class PublicNotesTest(unittest.TestCase):
    def test_source_time_media_and_excerpt(self):
        result = people.note(post(), "sam", DID, NOW)
        self.assertEqual(result, {
            "person": "sam", "key": KEY, "topic": "making", "date": "2026-12-30",
            "media": "images", "en": "I spent the morning learning how to make pottery. …",
        })

    def test_reject_unrelated_or_unavailable_posts(self):
        for section, changes in [
            ("entry", {"reason": {"$type": "app.bsky.feed.defs#reasonRepost"}}),
            ("record", {"reply": {"root": {}}}),
            ("record", {"embed": {"$type": "app.bsky.embed.record"}}),
            ("author", {"did": DID + "other"}),
            ("author", {"labels": [{"val": "!no-unauthenticated"}]}),
            ("post", {"uri": f"at://other/app.bsky.feed.post/{KEY}"}),
            ("post", {"labels": [{"val": "warn"}]}),
            ("record", {"createdAt": "2027-01-01T00:00:00Z"}),
            ("record", {"createdAt": "2025-12-25T00:00:00Z"}),
            ("record", {"text": "I wrote a paper about robots that make pottery. Find our technical report in the thread."}),
            ("record", {"text": "I love pottery!"}),
            ("record", {"text": "I just came home from the amazing pottery class that we started taking in the fall"}),
        ]:
            with self.subTest(changes=changes):
                entry = post()
                target = {"entry": entry, "post": entry["post"], **entry["post"]}[section]
                target.update(changes)
                self.assertIsNone(people.note(entry, "sam", DID, NOW))

    def test_curated_priority_deduplication_and_limit(self):
        catalog = deepcopy(CATALOG)
        catalog["items"].append({"person": "sam", "key": KEY})
        feed = [post()] + [post(KEY[:-1] + ch) for ch in "mmno"]
        rows = people.collect(catalog, [], NOW, lambda did: feed)
        self.assertEqual([r["key"][-1] for r in rows], ["o", "n"])

    def test_reuse_translations_only_for_matching_excerpts(self):
        row = people.note(post(), "sam", DID, NOW)
        saved = [{**row, "zh": "早上我花了不少时间学做陶器。", "machine": True}]
        self.assertEqual(people.collect(CATALOG, saved, NOW, lambda did: [post()]), saved)
        saved[0]["en"] = "Old text"
        self.assertNotIn("zh", people.collect(CATALOG, saved, NOW, lambda did: [post()])[0])

    def test_failed_feed_keeps_old_entries_successful_empty_feed_removes_them(self):
        saved = [people.note(post(), "sam", DID, NOW)]

        def unavailable(_):
            raise TimeoutError()

        self.assertEqual(people.collect(CATALOG, saved, NOW, unavailable), saved)
        self.assertEqual(people.collect(CATALOG, saved, NOW, lambda did: []), [])
