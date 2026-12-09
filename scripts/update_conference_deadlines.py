"""Build the public AI deadline snapshot from CCF Deadlines."""
import argparse
from datetime import datetime, timedelta, timezone
from io import BytesIO
import json
from pathlib import Path
import re
import tarfile
from urllib.parse import urlparse
from urllib.request import urlopen
from zoneinfo import ZoneInfo

import yaml

UPSTREAM = "https://github.com/ccfddl/ccf-deadlines"
ARCHIVE = "https://codeload.github.com/ccfddl/ccf-deadlines/tar.gz/refs/heads/main"
DATA = Path(__file__).resolve().parents[1] / "data" / "conference-deadlines.json"


def deadline_time(value, zone):
    if not value or ":" not in str(value):
        return None
    match = re.fullmatch(r"UTC([+-]\d+)", zone)
    if match:
        tz = timezone(timedelta(hours=int(match[1])))
    else:
        tz = {"AoE": timezone(timedelta(hours=-12)), "PT": ZoneInfo("America/Los_Angeles")}[zone]
    try:
        parsed = datetime.fromisoformat(str(value))
    except ValueError:
        try:
            parsed = datetime.strptime(str(value), "%B %d, %Y, %H:%M UTC-12")
            tz = timezone(timedelta(hours=-12))
        except ValueError:
            return None
    return parsed.replace(tzinfo=parsed.tzinfo or tz).astimezone(timezone.utc).isoformat()


def snapshot(archive):
    entries = []
    files = 0
    with tarfile.open(fileobj=BytesIO(archive), mode="r:gz") as bundle:
        for member in bundle:
            if not member.isfile() or not re.fullmatch(r"[^/]+/conference/AI/[^/]+\.ya?ml", member.name):
                continue
            files += 1
            filename = member.name.rsplit("/", 1)[1]
            for conference in yaml.safe_load(bundle.extractfile(member)):
                for edition in conference["confs"]:
                    url = edition.get("link", "")
                    if urlparse(url).scheme not in ("https", "http") or not urlparse(url).netloc:
                        continue
                    for slot in edition.get("timeline", []):
                        abstract = deadline_time(slot.get("abstract_deadline"), edition["timezone"])
                        paper = deadline_time(slot.get("deadline"), edition["timezone"])
                        for kind, cutoff, paired_cutoff in (("abstract", abstract, paper), ("paper", paper, abstract)):
                            if cutoff:
                                entries.append({
                                    "conference": conference["title"],
                                    "year": int(edition["year"]),
                                    "rank": conference["rank"].get("ccf"),
                                    "kind": kind,
                                    "comment": slot.get("comment") or "",
                                    "cutoff": cutoff,
                                    **({"pairedCutoff": paired_cutoff} if paired_cutoff else {}),
                                    "url": url,
                                    "source": f"{UPSTREAM}/blob/main/conference/AI/{filename}",
                                })
    if files < 30 or len(entries) < 100:
        raise ValueError("CCF AI archive is incomplete")
    unique = {json.dumps(entry, sort_keys=True): entry for entry in entries}
    return sorted(unique.values(), key=lambda entry: (entry["cutoff"], entry["conference"], entry["kind"], entry["comment"]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, help="Read a local copy of the upstream archive")
    args = parser.parse_args()
    if args.archive:
        entries = snapshot(args.archive.read_bytes())
    else:
        with urlopen(ARCHIVE, timeout=40) as response:
            entries = snapshot(response.read())
    previous = json.loads(DATA.read_text()) if DATA.exists() else {}
    if entries != previous.get("deadlines"):
        data = {"deadlines": entries}
        temporary = DATA.with_suffix(".tmp")
        temporary.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        temporary.replace(DATA)
    print(f"{len(entries)} timed deadlines from CCF Deadlines AI")


if __name__ == "__main__":
    main()
