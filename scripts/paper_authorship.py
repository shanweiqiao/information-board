"""Collect paper bylines from arXiv and its DOI records."""

from concurrent.futures import ThreadPoolExecutor
from copy import copy
from datetime import timedelta
from http.client import HTTPException
import json
import re
import unicodedata
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit


NOTE_PREFIX = re.compile(r"^[\s*†‡]*(?:thanks\s*:\s*)?", re.I)
CORRESPONDENCE = re.compile(r"^(?:corresponding authors?\b|correspondence(?:\s+to\b|\s*:))", re.I)


def compact(text):
    return " ".join((text or "").split())


def name_key(text):
    return "".join(letter for letter in unicodedata.normalize("NFKD", text.casefold()) if letter.isalnum())


def affiliations(values):
    return list(dict.fromkeys(name for value in values
                              if (name := compact(value).rstrip(" ,;")) and "@" not in name
                              and any(letter.isalpha() for letter in name)))


def roles(authors, source):
    if not authors:
        return {}

    def credit(author):
        return {"name": author["name"], "institutions": author["institutions"]}

    return {
        "first": credit(authors[0]), "last": credit(authors[-1]), "source": source,
        "corresponding": [credit(author) for author in authors if author.get("corresponding")],
    }


def doi_authors(papers, fetch):
    records = {}
    for start in range(0, len(papers), 40):
        batch = papers[start:start + 40]
        ids = [item["url"].rsplit("/", 1)[-1] for item in batch]
        query = ' OR '.join(f'doi:"10.48550/arxiv.{paper_id}"' for paper_id in ids)
        url = "https://api.datacite.org/dois?" + urlencode({
            "query": f"({query})", "page[size]": len(ids), "fields[dois]": "creators",
        })
        try:
            raw, _ = fetch(url, {"api.datacite.org"})
            results = json.loads(raw)["data"]
        except (OSError, HTTPException, ValueError, KeyError):
            continue
        for record in results:
            authors = []
            for person in record["attributes"].get("creators", []):
                name = compact(" ".join(filter(None, (person.get("givenName"), person.get("familyName")))))
                name = name or compact(person.get("name"))
                if name:
                    institutions = affiliations(entry.get("name") if isinstance(entry, dict) else entry
                                                for entry in person.get("affiliation", []))
                    authors.append({"name": name, "institutions": institutions})
            if authors:
                records[record["id"].lower().removeprefix("10.48550/arxiv.")] = authors
    return records


def html_authors(document):
    from bs4 import BeautifulSoup, SoupStrainer

    soup = BeautifulSoup(document, "html.parser", parse_only=SoupStrainer(class_="ltx_authors"))
    authors = []
    for node in soup.select(".ltx_authors .ltx_creator.ltx_role_author"):
        person = node.select_one(".ltx_personname")
        if not person:
            continue
        person = copy(person)
        for marker in person.select("sup, .ltx_note, .ltx_tag"):
            marker.decompose()
        name = compact(person.get_text(" ", strip=True))
        if not name:
            continue
        institutions = []
        corresponding = False
        for note in node.select(".ltx_contact.ltx_role_affiliation, .ltx_contact.ltx_role_note, .ltx_note_content"):
            for label in note.select(".ltx_contact_name, .ltx_tag"):
                label.decompose()
            detail = NOTE_PREFIX.sub("", compact(note.get_text(" ", strip=True)), count=1)
            match = CORRESPONDENCE.match(detail)
            if match:
                remainder = detail[match.end():].strip(" :.*†‡")
                # A note can name someone other than the author it is attached to.
                corresponding |= not remainder or name_key(name) in name_key(remainder) or bool(
                    re.fullmatch(r"[^\s@]+@[^\s@]+", remainder))
            elif "ltx_role_affiliation" in note.get("class", []):
                institutions.append(detail)
        authors.append({"name": name, "institutions": affiliations(institutions), "corresponding": corresponding})
    return authors


def pending_authorship(papers, now):
    cutoff = (now - timedelta(days=1)).date().isoformat()
    return [item for item in papers if item.get("authorshipChecked", "") <= cutoff
            and not item.get("authorship", {}).get("source", "").startswith("https://arxiv.org/html/")]


def enrich_paper_authorship(papers, now, fetch, limit=16):
    pending = sorted(pending_authorship(papers, now), key=lambda item: item.get("authorshipChecked", ""))[:limit]
    if not pending:
        return
    indexed = doi_authors(pending, fetch)

    def enrich(item):
        paper_id = item["url"].rsplit("/", 1)[-1]
        fallback = indexed.get(paper_id) or [
            {"name": name, "institutions": []} for name in item.get("authorNames", [])
        ]
        source = item["url"]
        authors = fallback
        try:
            raw, final = fetch(f"https://arxiv.org/html/{paper_id}", {"arxiv.org"})
            if re.fullmatch(rf"/html/{re.escape(paper_id)}(?:v\d+)?", urlsplit(final).path):
                html = html_authors(raw)
                if html and (not fallback or len(html) == len(fallback)
                             and all(name_key(a["name"]) == name_key(b["name"]) for a, b in zip(html, fallback))):
                    for author, registered in zip(html, fallback):
                        author["institutions"] = author["institutions"] or registered["institutions"]
                    authors, source = html, final
        except (OSError, HTTPException, ValueError) as exc:
            if not (isinstance(exc, HTTPError) and exc.code in (404, 410)):
                return roles(authors, source), False
        return roles(authors, source), True

    with ThreadPoolExecutor(max_workers=4) as pool:
        for item, (credit, checked) in zip(pending, pool.map(enrich, pending)):
            previous = item.get("authorship", {})
            if credit and (not previous.get("source", "").startswith("https://arxiv.org/html/")
                           or credit["source"].startswith("https://arxiv.org/html/")):
                item["authorship"] = credit
            if checked:
                item["authorshipChecked"] = now.date().isoformat()
