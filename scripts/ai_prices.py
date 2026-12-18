"""Discover flagship text models and verify per-million USD rates from first-party pages."""

from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from html import unescape
from http.client import HTTPException
import re
from urllib.parse import urljoin

from bs4 import BeautifulSoup


OPENAI = "https://developers.openai.com/api/docs/models"
CLAUDE = "https://platform.claude.com/docs/en/models/overview.md"
GEMINI = "https://aistudio.google.com/docs/pricing.md"
USD = r"\$(\d+(?:\.\d+)?)"


def price(name, url, values):
    if not values or len(values) != 2 or not all(0 < Decimal(x) < 1000 for x in values):
        raise ValueError(f"{name}: no verified input/output prices")
    return {"model": name, "url": url, "inputPrice": float(values[0]), "outputPrice": float(values[1])}


def openai(fetch, leaders):
    # The catalog describes the current flagship; the model page supplies the rates.
    main = BeautifulSoup(fetch(OPENAI), "html.parser").find("main")
    catalog = {}
    flagships = set()
    for tag in main.select('a[href]') if main else ():
        path = tag["href"].rstrip("/")
        if not re.fullmatch(r"/api/docs/models/gpt-[a-z0-9.-]+", path):
            continue
        label = re.sub(r"[‐‑‒–—−]", "-", tag.get_text(" ", strip=True))
        if label.lower().replace(" ", "-") == path.split("/")[-1]:
            catalog[path] = label
        if re.search(r"\bour flagship model\b", label, re.I):
            flagships.add(path)
    if len(flagships) != 1 or not flagships.issubset(catalog):
        raise ValueError("OpenAI flagship was not identified in the current catalog")
    flagship = flagships.pop()
    results = []
    for path in [flagship] + [p for p, name in catalog.items() if p != flagship and name in leaders]:
        url = urljoin(OPENAI, path)
        block = " ".join(unescape(re.sub(r"<[^>]+>", " ", fetch(url))).split())
        match = re.search(rf"Text tokens Per 1M tokens Input {USD} Cached input {USD}"
                          rf"(?: Cache writes {USD})? Output {USD}(?![.\d])", block)
        if catalog[path] not in re.sub(r"[‐‑‒–—−]", "-", block) or not match:
            raise ValueError(f"{catalog[path]}: missing standard text rates")
        results.append(price(catalog[path], url, (match[1], match[4])))
    return results


def claude(fetch, leaders):
    # Column order in the official latest-model table is capacity first.
    section = re.search(r"(?ms)^## Latest models\s+(.+?)(?=^## |\Z)", fetch(CLAUDE))
    if not section:
        raise ValueError("Claude latest models table missing")
    rows = [[v.strip() for v in line.strip("|").split("|")]
            for line in section[1].splitlines() if line.startswith("|")]
    def row(label):
        return next((cells[1:] for cells in rows if cells[0].startswith(label)), [])
    names, pages, rates = row("Feature"), row("Model page"), row("[Pricing]")
    if not names or len(names) != len(pages) or len(names) != len(rates):
        raise ValueError("Incomplete Claude model table")
    results = []
    for i, (name, link, rate) in enumerate(zip(names, pages, rates)):
        if i and name not in leaders:
            continue
        page = re.fullmatch(rf"\[{re.escape(name)}\]\((https://platform\.claude\.com/docs/en/models/[a-z0-9-]+/overview)\)", link)
        match = re.fullmatch(rf"{USD} / input MTok, {USD} / output MTok", rate)
        if not name.startswith("Claude ") or not page or not match:
            raise ValueError(f"{name}: unrecognized Claude pricing column")
        results.append(price(name, page[1], match.groups()))
    return results


def gemini(fetch, leaders):
    sections = re.findall(r"(?ms)^## (Gemini [^\n{]+?) \{#(gemini-[a-z0-9.-]+)\}\s+(.*?)(?=^## |\Z)", fetch(GEMINI))
    frontier = [name for name, _, section in sections
                if re.search(r"\bour (?:most capable|strongest) (?:reasoning )?model\b",
                             section.split("\nStandard\n")[0], re.I)]
    if len(frontier) != 1:
        raise ValueError("Ambiguous Gemini reasoning flagship")
    results = []
    for name, slug, section in sections:
        if name not in frontier and name not in leaders:
            continue
        standard = re.search(r"(?ms)^Standard\s*(<table>.*?</table>)", section)
        if not standard or name.lower().replace(" ", "-") != slug:
            raise ValueError(f"{name}: no standard pricing table")
        table = BeautifulSoup(standard[1], "html.parser")
        headers = [cell.get_text(" ", strip=True) for cell in table.select("thead th")]
        column = headers.index("Paid Tier, per 1M tokens in USD")
        rates = {}
        for tr in table.select("tbody tr"):
            cells = [" ".join(cell.stripped_strings) for cell in tr.find_all(["th", "td"], recursive=False)]
            if len(cells) != len(headers):
                continue
            if cells[0] in ("Input price", "Output price", "Output price (including thinking tokens)"):
                match = re.fullmatch(USD, cells[column])
                if match:
                    rates[cells[0].split()[0]] = match[1]
        results.append(price(name, f"{GEMINI.removesuffix('.md')}#{slug}", (rates["Input"], rates["Output"])))
    return sorted(results, key=lambda item: item["model"] != frontier[0])


SOURCES = {"openai": ("OpenAI", openai), "claude": ("Anthropic", claude), "gemini": ("Google", gemini)}


def usage_costs(fetch, benchmarks, previous, now, force=False):
    """Isolate outages and preserve each provider's own verification time."""
    stamp = now.isoformat(timespec="seconds")
    day = now.date().isoformat()
    def refresh(provider):
        brand, collect = SOURCES[provider]
        cached = [item for item in previous.get("models", []) if item["provider"] == provider]
        checked = previous.get("checks", {}).get(provider, previous.get("checkedAt") if cached else None)
        if not force and cached and checked and checked[:10] == day:
            return cached, checked
        names = {entry[k]["name"] for entry in benchmarks.get("providers", [])
                 if entry["provider"] == brand for k in ("overall", "coding")}
        try:
            models = collect(fetch, names)
            if not models:
                raise ValueError("empty price list")
            print(f"{brand}: verified {', '.join(m['model'] for m in models)}", flush=True)
            return [{"provider": provider, **m, "flagship": i == 0} for i, m in enumerate(models)], stamp
        except (OSError, HTTPException, ValueError, ArithmeticError, KeyError, TypeError) as error:
            print(f"::warning::{brand}: {error}. Keeping previous rates.", flush=True)
            return cached, checked

    with ThreadPoolExecutor(max_workers=3) as pool:
        records = dict(zip(SOURCES, pool.map(refresh, SOURCES)))
    models = [item for entries, _ in records.values() for item in entries]
    checks = {key: at for key, (_, at) in records.items() if at}
    if not models:
        return previous
    return {"models": models, "checks": checks, "checkedAt": min(checks.values()) if checks else None,
            "changedAt": previous.get("changedAt") if models == previous.get("models") else stamp}
