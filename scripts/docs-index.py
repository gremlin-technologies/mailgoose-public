#!/usr/bin/env python3
"""Write the help center's search index, site/docs/search-index.json.

The help center is plain HTML: one folder per article under
site/docs/<section>/<article>/index.html. This reads every article (its
title, summary, headings and text) and writes the index that
site/docs/search.js searches in the browser. Run it after adding or changing
an article, and commit the result:

    python3 scripts/docs-index.py           # rewrite the index
    python3 scripts/docs-index.py --check   # fail if it's out of date, or a
                                            # link or listing is wrong

Standard library only; Python 3.8 or later.
"""
import json
import os
import re
import sys
from html.parser import HTMLParser

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "site")
DOCS = os.path.join(ROOT, "docs")
INDEX = os.path.join(DOCS, "search-index.json")


class Article(HTMLParser):
    """Pulls the searchable parts out of one article page."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.section = None
        self.title = ""
        self.summary = ""
        self.headings = []
        self.body = []
        self.links = []
        self._in = []  # open tags we care about
        self._article = 0
        self._body = 0
        self._skip = 0

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "a" and a.get("href"):
            self.links.append(a["href"])
        if tag == "article" and "docs-article" in (a.get("class") or ""):
            self._article = 1
            self.section = a.get("data-section-title")
        if not self._article:
            return
        if tag == "nav":
            self._skip += 1
        if self._body and tag in ("p", "li", "ul", "ol", "h2", "pre", "td", "th", "tr", "aside"):
            self.body.append(" ")
        if tag == "div" and "docs-body" in (a.get("class") or ""):
            self._body = 1
        elif self._body and tag == "div":
            self._body += 1
        if tag == "h1" or tag == "h2" or (tag == "p" and "docs-summary" in (a.get("class") or "")):
            self._in.append(tag)
            if tag == "h2":
                self.headings.append("")

    def handle_endtag(self, tag):
        if tag == "nav" and self._skip:
            self._skip -= 1
        if tag == "article":
            self._article = 0
        if tag == "div" and self._body:
            self._body -= 1
        if self._in and tag == self._in[-1]:
            self._in.pop()
        if self._body and tag in ("p", "li", "h2", "pre", "td", "th", "tr"):
            self.body.append(" ")

    def handle_data(self, data):
        if not self._article or self._skip:
            return
        where = self._in[-1] if self._in else None
        if where == "h1":
            self.title += data
        elif where == "p":
            self.summary += data
        elif where == "h2":
            self.headings[-1] += data
        if self._body:
            self.body.append(data)


def tidy(s):
    return re.sub(r"\s+", " ", s).strip()


def articles():
    out = []
    for section in sorted(os.listdir(DOCS)):
        sdir = os.path.join(DOCS, section)
        if not os.path.isdir(sdir):
            continue
        for slug in sorted(os.listdir(sdir)):
            path = os.path.join(sdir, slug, "index.html")
            if not os.path.isfile(path):
                continue
            p = Article()
            with open(path, encoding="utf-8") as f:
                p.feed(f.read())
            if not p.section or not p.title:
                sys.exit(f"{path}: no <article class=\"docs-article\" data-section-title> or <h1>")
            out.append({
                "url": f"/docs/{section}/{slug}/",
                "section": tidy(p.section),
                "title": tidy(p.title),
                "summary": tidy(p.summary),
                "headings": [tidy(h) for h in p.headings],
                "body": tidy("".join(p.body)),
                "_links": p.links,
            })
    return out


def problems(arts):
    """Links between help pages that go nowhere, and articles the home page misses."""
    found = []
    pages = {a["url"] for a in arts} | {"/docs/"} | {
        f"/docs/{d}/" for d in os.listdir(DOCS) if os.path.isdir(os.path.join(DOCS, d))}
    for a in arts:
        for href in a["_links"]:
            path = href.split("#")[0]
            if path.startswith("/docs/") and path not in pages:
                found.append(f"{a['url']} links to {href}, which isn't a help page")
    with open(os.path.join(DOCS, "index.html"), encoding="utf-8") as f:
        home = f.read()
    for a in arts:
        if f'href="{a["url"]}"' not in home:
            found.append(f"{a['url']} isn't listed on the help center's home page")
    return found


def render(arts):
    clean = [{k: v for k, v in a.items() if not k.startswith("_")} for a in arts]
    return json.dumps({"version": 1, "articles": clean}, ensure_ascii=False, separators=(",", ":")) + "\n"


def main():
    check = "--check" in sys.argv[1:]
    arts = articles()
    bad = problems(arts)
    text = render(arts)
    if check:
        try:
            with open(INDEX, encoding="utf-8") as f:
                current = f.read()
        except FileNotFoundError:
            current = ""
        if current != text:
            bad.append("site/docs/search-index.json is out of date: run python3 scripts/docs-index.py")
        for b in bad:
            print(b, file=sys.stderr)
        if bad:
            sys.exit(1)
        print(f"ok: {len(arts)} articles")
        return
    for b in bad:
        print("warning:", b, file=sys.stderr)
    with open(INDEX, "w", encoding="utf-8") as f:
        f.write(text)
    print(f"wrote site/docs/search-index.json: {len(arts)} articles, {len(text) // 1024} KB")


if __name__ == "__main__":
    main()
