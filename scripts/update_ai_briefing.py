"""Refresh the official Claude region policy and the public LiveBench comparison."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import csv
from datetime import date, datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from html import unescape
from html.parser import HTMLParser
import io
import json
from pathlib import Path
import re
import subprocess
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo


ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT / "data" / "ai-briefing.json"
REGIONS = "https://www.anthropic.com/legal/supported-regions"
LIVEBENCH = "https://livebench.ai/"
REGION_LIST_HEADING = "Countries and regions where we currently offer access to our products and services:"
MAINLAND_NAMES = {"china", "mainland china", "china (mainland)", "people's republic of china", "prc", "中国大陆"}
PROVIDERS = {"OpenAI": "gpt-", "Google": "gemini-", "Anthropic": "claude-"}
SUITES = {
    "Coding": "coding", "Long Agentic": "agentic", "Reasoning": "reasoning", "Research": "research",
    "Data Analysis": "dataAnalysis", "Browser": "browser", "Design": "design",
}


def fetch(url):
    request = Request(url, headers={"User-Agent": "PersonalReadingBoard/1.0", "Cache-Control": "no-cache"})
    with urlopen(request, timeout=10) as response:
        if urlsplit(response.url).hostname != urlsplit(url).hostname:
            raise ValueError("public source redirected to another host")
        data = response.read(4_000_001)
    if len(data) > 4_000_000:
        raise ValueError("public source exceeded 4 MB")
    return data.decode("utf-8-sig")


class ScriptPaths(HTMLParser):
    def __init__(self, document):
        super().__init__()
        self.paths = []
        self.feed(document)

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if tag == "script" and attributes.get("src"):
            self.paths.append(attributes["src"])


def text(html):
    return " ".join(unescape(re.sub(r"<[^>]+>", " ", html)).split())


def parse_regions(document):
    main = re.search(r"<main\b[^>]*>(.*?)</main>", document, re.I | re.S)
    if not main:
        raise ValueError("no official policy body")
    body = main[1]
    paragraphs = re.findall(r"<p\b[^>]*>(.*?)</p>", body, re.I | re.S)
    if not any("Claude Code" in text(p) and "authorized resellers" in text(p) for p in paragraphs):
        raise ValueError("policy wording about Claude Code and cloud channels changed")
    effective = re.search(r"<time\b[^>]*datetime=[\"'](\d{4}-\d{2}-\d{2})", body, re.I)
    if not effective:
        raise ValueError("no policy effective date")
    date.fromisoformat(effective[1])
    region_list = re.search(rf"{re.escape(REGION_LIST_HEADING)}</p>\s*<ul\b[^>]*>(.*?)</ul>", body, re.I | re.S)
    if not region_list:
        raise ValueError("no official region list")
    regions = {text(entry).casefold() for entry in re.findall(r"<li\b[^>]*>(.*?)</li>", region_list[1], re.I | re.S)}
    if len(regions) < 50 or not {"japan", "singapore", "canada"}.issubset(regions):
        raise ValueError("incomplete region list")
    return {"url": REGIONS, "effectiveOn": effective[1], "mainlandSupported": bool(MAINLAND_NAMES & regions)}


def claude_policy():
    return parse_regions(fetch(REGIONS))


def livebench_manifest(bundle):
    if "./data/" not in bundle or "/table.csv" not in bundle:
        raise ValueError("LiveBench data path changed")
    dates = [
        datetime.strptime(value, "%Y%m%d").date()
        for version_list in re.findall(r'\[(?:"20\d{6}",\s*)+"20\d{6}"\]', bundle)
        for value in re.findall(r"20\d{6}", version_list)
    ]
    cache_version = re.search(r'\?v=(\d{8,12})', bundle)
    if not dates or not cache_version:
        raise ValueError("no published LiveBench release manifest")
    release = max(day for day in dates if day <= datetime.now(timezone.utc).date())
    return release, cache_version[1]


def model_info(model, bundle):
    metadata = re.search(
        rf'"{re.escape(model)}":\{{displayName:"([^"]+)",organization:"([^"]+)"([^}}]*)\}}', bundle
    )
    if not metadata:
        return None
    name, provider, other = metadata.groups()
    if provider not in PROVIDERS or not model.startswith(PROVIDERS[provider]):
        return None
    effort = re.search(r'effort:"([^"]+)"', other)
    setting = effort[1] if effort else ""
    name = name.removesuffix(f" ({setting})")
    return {"id": model, "name": name, "provider": provider, "effort": setting}


def rounded(value):
    return float(value.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


def parse_scores(table, categories, bundle):
    weights = categories.get("_overall_weights")
    if not isinstance(weights, dict) or not set(weights).issubset(SUITES):
        raise ValueError("LiveBench score weighting metadata changed")
    suites = {category: categories[category] for category in SUITES}
    if not all(isinstance(fields, list) and fields for fields in suites.values()):
        raise ValueError("LiveBench score suites changed")
    factors = {category: Decimal(str(weights.get(category, 1))) for category in suites}
    if not all(value.is_finite() and 0 < value <= 10 for value in factors.values()):
        raise ValueError("invalid LiveBench weights")
    reader = csv.DictReader(io.StringIO(table))
    required = {"model"} | {field for fields in suites.values() for field in fields}
    if not required.issubset(reader.fieldnames or []):
        raise ValueError("LiveBench CSV has missing score columns")
    options = {provider: [] for provider in PROVIDERS}
    for row in reader:
        model = model_info(row["model"], bundle)
        if not model:
            continue
        try:
            scores = {field: Decimal(row[field]) for field in required - {"model"}}
        except (ArithmeticError, TypeError):
            continue
        if not all(value.is_finite() and 0 <= value <= 100 for value in scores.values()):
            continue
        per_suite = {category: sum(scores[field] for field in fields) / len(fields)
                     for category, fields in suites.items()}
        overall = sum(per_suite[key] * factors[key] for key in per_suite) / sum(factors.values())
        model["scores"] = {"overall": rounded(overall), **{SUITES[key]: rounded(value) for key, value in per_suite.items()}}
        options[model["provider"]].append(model)
    if not all(options.values()):
        raise ValueError("LiveBench did not provide complete scores for all three model families")
    providers = []
    for provider, models in options.items():
        overall = max(models, key=lambda model: (model["scores"]["overall"], model["scores"]["coding"]))
        coding = max(models, key=lambda model: (model["scores"]["coding"], model["scores"]["overall"]))
        providers.append({"provider": provider, "overall": overall,
                          "coding": {key: coding[key] for key in ("id", "name", "effort")} | {"score": coding["scores"]["coding"]}})
    return providers


def livebench():
    scripts = (urlsplit(urljoin(LIVEBENCH, path)) for path in ScriptPaths(fetch(LIVEBENCH)).paths)
    script = next((parts.geturl() for parts in scripts
                   if parts.netloc == "livebench.ai" and parts.scheme == "https"
                   and re.fullmatch(r"/static/js/main\.[\da-f]+\.js", parts.path)), None)
    if not script:
        raise ValueError("LiveBench public app bundle was not found")
    bundle = fetch(script)
    release, version = livebench_manifest(bundle)
    folder = f"{LIVEBENCH}data/{release:%Y%m%d}/"
    table = fetch(f"{folder}table.csv?v={version}")
    categories = json.loads(fetch(f"{folder}categories.json?v={version}"))
    return {"url": LIVEBENCH, "dataset": f"{folder}table.csv?v={version}", "release": release.isoformat(),
            "providers": parse_scores(table, categories, bundle)}



COST_SOURCES = {
    "openai": ("GPT-6.2 Astra", "https://developers.openai.com/api/docs/models/gpt-6.2-astra"),
    "claude": ("Claude Fable 5.2", "https://platform.claude.com/docs/en/models/fable-5-2/overview.md"),
    "gemini": ("Gemini 4 Neon", "https://aistudio.google.com/docs/pricing.md"),
}
USD = r"\$(\d+(?:\.\d+)?)"


def api_price(entry):
    provider, (model, url) = entry
    document = fetch(url)
    if provider == "openai":
        block = text(document)
        price = re.search(
            rf"Text tokens\s+Per 1M tokens\s+Input\s+{USD}\s+Cached input\s+{USD}"
            rf".{{0,130}}?\s+Output\s+{USD}", block
        )
        values = (price[1], price[3]) if price else ()
    elif provider == "claude":
        price = re.search(
            rf"Input pricing:\s*{USD}\s*/\s*MTok\s*·\s*Output pricing:\s*{USD}\s*/\s*MTok", document
        )
        values = price.groups() if price else ()
    else:
        model_section = re.search(r"(?ms)^## Gemini 4 Neon\b.*?(?=^## |\Z)", document)
        standard = re.search(r'(?s)\{% tab title="Standard" %\}(.*?)\{% /tab %\}', model_section[0]) if model_section else None
        if standard and "per 1M tokens in USD" in standard[1]:
            blocks = re.split(r"(?m)^\s*---\s*$", standard[1])
            rows = [next((block for block in blocks if re.search(rf"(?m)^\s*\* {feature}\b", block)), "")
                    for feature in ("Input price", "Output price")]
            values = tuple(match[1] for block in rows
                           if (match := re.search(rf"(?m)^\s*\* {USD}\s*$", block)))
        else:
            values = ()
    if len(values) != 2 or not all(0 < Decimal(value) < 1000 for value in values):
        raise ValueError(f"{model}: could not verify standard USD prices for one million tokens")
    return {"provider": provider, "model": model, "inputPrice": float(values[0]),
            "outputPrice": float(values[1]), "url": url.removesuffix(".md")}


def usage_costs():
    with ThreadPoolExecutor(max_workers=3) as pool:
        return {"models": list(pool.map(api_price, COST_SOURCES.items()))}


def update(previous, now, force=False):
    sources = (("claude", "America/Los_Angeles", "effectiveOn", claude_policy),
               ("benchmarks", "UTC", "release", livebench),
               ("apiCosts", "UTC", None, usage_costs))

    def refresh(source):
        key, zone, date_key, collect = source
        cached = previous.get(key, {})
        day = now.astimezone(ZoneInfo(zone)).date().isoformat()
        if not force and cached.get("localDay") == day:
            return key, cached
        try:
            record = collect()
            if date_key and record[date_key] < cached.get(date_key, ""):
                raise ValueError("source returned an older release than the saved snapshot")
        except (OSError, ValueError, ArithmeticError, KeyError, TypeError) as error:
            print(f"{key}: {error}. Kept the last verified snapshot.", flush=True)
            return key, cached
        if {k: v for k, v in cached.items() if k not in {"checkedAt", "localDay", "changedAt"}} == record:
            changed = cached.get("changedAt")
        else:
            changed = now.isoformat(timespec="seconds")
        print(f"{key}: verified {record[date_key] if date_key else day}", flush=True)
        return key, {**record, "changedAt": changed, "checkedAt": now.isoformat(timespec="seconds"), "localDay": day}

    with ThreadPoolExecutor(max_workers=len(sources)) as pool:
        return dict(pool.map(refresh, sources))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--force", action="store_true", help="check the sources now")
    parser.add_argument("--ci", action="store_true", help="stage the updated snapshot")
    args = parser.parse_args()
    previous = json.loads(SNAPSHOT.read_text()) if SNAPSHOT.exists() else {}
    current = update(previous, datetime.now(timezone.utc), args.force)
    if current != previous:
        temporary = SNAPSHOT.with_suffix(".json.tmp")
        temporary.write_text(json.dumps(current, ensure_ascii=False, indent=2) + "\n")
        temporary.replace(SNAPSHOT)
        if args.ci:
            subprocess.run(["git", "add", "--", str(SNAPSHOT)], cwd=ROOT, check=True)


if __name__ == "__main__":
    main()
