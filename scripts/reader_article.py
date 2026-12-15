"""Short public excerpts for overseas articles whose feeds provide no description."""

from http.client import HTTPSConnection, HTTPException
from ipaddress import ip_address
import json
import re
import zlib
import socket
from urllib.parse import urlsplit


def public_address(host):
    # HN links are user-submitted. Pin a public address for the connection, keep
    # TLS verification against the original hostname and never follow redirects.
    for family, _, _, _, addr in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM):
        address = ip_address(addr[0])
        if family == socket.AF_INET and address.is_global and not address.is_multicast:
            return str(address)
    raise ValueError("no public IPv4 address")


class ArticleConnection(HTTPSConnection):
    def connect(self):
        self.sock = socket.create_connection((public_address(self.host), 443), self.timeout)
        self.sock = self._context.wrap_socket(self.sock, server_hostname=self.host)


def video_description(document):
    # The generic YouTube meta description describes the platform. The actual
    # public description is a JSON string embedded in the watch page.
    match = re.search(r'"attributedDescription"\s*:\s*\{\s*"content"\s*:\s*(?=")', document)
    if not match:
        return ""
    try:
        description, _ = json.JSONDecoder().raw_decode(document, match.end())
    except ValueError:
        return ""
    return " ".join(description.split())[:1600]


def article_text(url):
    from bs4 import BeautifulSoup

    parts = urlsplit(url)
    if (parts.scheme != "https" or not parts.hostname or parts.username is not None
            or parts.password is not None or parts.port not in (None, 443)):
        return ""
    connection = ArticleConnection(parts.hostname, timeout=5)
    try:
        path = parts.path or "/"
        if parts.query:
            path += "?" + parts.query
        connection.request("GET", path, headers={"User-Agent": "PersonalReadingBoard/1.0", "Accept": "text/html"})
        response = connection.getresponse()
        if response.status != 200 or response.headers.get_content_type() != "text/html":
            return ""
        data = response.read(1_500_000)
        if response.headers.get("Content-Encoding", "").lower() == "gzip":
            data = zlib.decompressobj(16 + zlib.MAX_WBITS).decompress(data, 1_500_000)
        document = data.decode("utf-8", errors="replace")
    finally:
        connection.close()
    if parts.hostname in {"youtube.com", "www.youtube.com", "m.youtube.com"} and parts.path == "/watch":
        return video_description(document)
    soup = BeautifulSoup(document, "html.parser")
    description = soup.select_one('meta[property="og:description"][content], meta[name="description"][content]')
    segments = [description["content"]] if description else []
    for element in soup.select("aside, nav, footer, header, form, script, style"):
        element.decompose()
    body = soup.select_one("article") or soup.select_one("main")
    if body:
        segments.extend(p.get_text(" ", strip=True) for p in body.select("p")[:12])
    lines = [" ".join(line.split()) for line in segments]
    return " ".join(dict.fromkeys(
        line for line in lines if len(line) > 35 and not re.search(
            r"enable javascript|accept (all )?cookies|^sign (in|up)|^subscribe|^skip to|^we use cookies|"
            r"^a blog post by .* on hugging face$|^we.re on a journey to advance|enjoy the videos and music|just a moment|access denied|^verify you are human|^you need to enable", line, re.I)
    ))[:1600]


def feed_text(item):
    reading = item.get("reading") or {}
    text = " ".join(reading.get("points", [])).strip() or item.get("excerpt", "").strip()
    return "" if text == item["title"] else text


def material(item):
    text = feed_text(item)
    if not text and not item["url"].startswith("https://x.com/"):
        try:
            text = article_text(item["url"])
        except (HTTPException, OSError, ValueError, zlib.error):
            pass
    return (text[:1600], "excerpt") if text else ("", "headline")
