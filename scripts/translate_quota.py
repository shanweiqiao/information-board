"""Reuse the hourly reading job's Hy-MT cache for new verified quota notices."""
import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import time

from update_overseas_briefs import DATA, inference, install, translate_text

OUTPUT = DATA / "ai-quota-translations.json"


def missing(notices, saved):
    for rows in notices.values():
        for item in rows:
            text = item.get("original")
            if not text or not item.get("autoSummary"):
                continue
            cached = saved.get(item["id"], {})
            if cached.get("original") != text or not cached.get("zh"):
                yield item["id"], text


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan", action="store_true")
    parser.add_argument("--cache", type=Path)
    args = parser.parse_args()
    notices = json.loads((DATA / "ai-quota.json").read_text())
    saved = json.loads(OUTPUT.read_text())
    pending = list(missing(notices, saved))
    if args.plan:
        print(len(pending))
        return
    if not pending:
        return
    if not args.cache:
        parser.error("--cache required to translate")
    deadline = time.monotonic() + 95
    with TemporaryDirectory() as directory:
        work = Path(directory)
        engine, _, model = install(args.cache.resolve(), work, deadline, need_summary=False)
        with inference(engine, model, work, 1) as address:
            for key, text in pending:
                zh = translate_text(address, text, deadline)
                if zh:
                    saved[key] = {"original": text, "zh": zh}
    ids = {row["id"] for rows in notices.values() for row in rows}
    keep = {key: value for key, value in saved.items() if key in ids}
    OUTPUT.write_text(json.dumps(keep, ensure_ascii=False, indent=2) + "\n")
    if any(missing(notices, saved)):
        print("::warning::Quota translations pending. Retaining the verified summaries.")


if __name__ == "__main__":
    main()
