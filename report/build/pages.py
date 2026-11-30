"""Finds the printed page number of every heading, figure and table in the rendered report.

  python report/build/pages.py <report.pdf> <index.json> <pages.json>

Body pages are numbered from 1 at "Chapter 1: Introduction" (the front matter uses roman numerals), so a
heading's page number is its PDF page index minus the body's first index, plus one. Only body pages are
searched, so the contents and lists of figures/tables cannot match.
"""
import json
import sys

from pypdf import PdfReader

pdf, index_file, out_file = sys.argv[1:4]
pages = [p.extract_text() or "" for p in PdfReader(pdf).pages]
lines = [[ln.strip() for ln in t.splitlines()] for t in pages]

start = next(i for i, ls in enumerate(lines) if any(ln.startswith("Chapter 1: Introduction") for ln in ls))
index = json.load(open(index_file, encoding="utf8"))
found, missing = {}, []
for item in index:
    key = item["find"]
    hit = next((i for i in range(start, len(lines)) if any(ln.startswith(key) for ln in lines[i])), None)
    if hit is None:
        missing.append(key)
    else:
        found[item["key"]] = hit - start + 1
json.dump(found, open(out_file, "w", encoding="utf8"), indent=1)
print(f"pdf pages: {len(pages)} (front matter {start}, body {len(pages) - start}); located {len(found)}/{len(index)}")
if missing:
    print("not found:", missing)
