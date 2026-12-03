"""Refresh the free model directory from the providers' official public sources."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from html import unescape
import json
from pathlib import Path
import re
import subprocess
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo


DATA = Path(__file__).resolve().parents[1] / "data"
MODEL_ID = re.compile(r"[a-z0-9_.-]+/[a-z0-9_.-]+:free", re.I)


def zero_price(value):
    try:
        return value is not None and Decimal(value) == 0
    except (InvalidOperation, TypeError, ValueError):
        return False


def free_openrouter_models(content):
    result = []
    for model in json.loads(content)["data"]:
        identifier = model.get("id", "")
        pricing = model.get("pricing") or {}
        outputs = model.get("architecture", {}).get("output_modalities", [])
        if (MODEL_ID.fullmatch(identifier) and "text" in outputs
                and all(zero_price(pricing.get(key)) for key in ("prompt", "completion"))):
            result.append({"id": identifier, "name": model.get("name") or identifier})
    return sorted(result, key=lambda model: model["id"])


def verify(provider):
    request = Request(provider["check"], headers={"User-Agent": "PersonalReadingBoard/1.0"})
    with urlopen(request, timeout=12) as response:
        content = response.read(3_000_001)
    if len(content) > 3_000_000:
        raise ValueError("official response exceeds 3 MB")
    if provider["id"] == "openrouter":
        return {"models": free_openrouter_models(content)}
    text = unescape(re.sub(r"<[^>]+>", " ", content.decode(errors="replace")))
    text = " ".join(text.casefold().split())
    if not all(marker.casefold() in text for marker in provider["markers"]):
        raise ValueError("free-plan terms could not be verified in the official page")
    return {}


def update(previous, providers, now, force=False):
    current = {provider["id"]: previous[provider["id"]] for provider in providers if provider["id"] in previous}

    def refresh(provider):
        key = provider["id"]
        day = now.astimezone(ZoneInfo(provider["zone"])).date().isoformat()
        if not force and current.get(key, {}).get("localDay") == day:
            return None
        try:
            value = verify(provider)
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
            print(f'{key}: {error}', flush=True)
            return None
        print(f"{key}: official free offering checked", flush=True)
        return key, {
            "localDay": day,
            "checkedAt": now.isoformat(timespec="seconds").replace("+00:00", "Z"),
            **value,
        }

    with ThreadPoolExecutor(max_workers=4) as pool:
        checked = list(pool.map(refresh, providers))
    current.update(result for result in checked if result is not None)
    return current


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--force", action="store_true", help="check all official sources now")
    parser.add_argument("--ci", action="store_true", help="stage the snapshot for the Pages workflow")
    args = parser.parse_args()
    path = DATA / "models.json"
    previous = json.loads(path.read_text()) if path.exists() else {}
    providers = json.loads((DATA / "model-providers.json").read_text())
    current = update(previous, providers, datetime.now(timezone.utc), args.force)
    if current != previous:
        temporary = path.with_suffix(".json.tmp")
        temporary.write_text(json.dumps(current, ensure_ascii=False, indent=2) + "\n")
        temporary.replace(path)
        if args.ci:
            subprocess.run(["git", "add", "--", str(path)], cwd=DATA.parent, check=True)


if __name__ == "__main__":
    main()
