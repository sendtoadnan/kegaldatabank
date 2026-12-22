#!/usr/bin/env python3
"""Write docs/BROWSER_BUTTON.html: the "Save for Legal Databank" bookmark (tools/browser/save-listing.js as a bookmarklet).
usage: python3 tools/browser/make_button.py"""
import html, urllib.parse
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
src = "\n".join(l for l in (ROOT / "tools/browser/save-listing.js").read_text().splitlines() if not l.lstrip().startswith("//"))
href = "javascript:" + urllib.parse.quote(src, safe="")
page = f"""<!doctype html><meta charset="utf-8"><title>Save for Legal Databank: browser button</title>
<style>body{{font:16px/1.5 system-ui;max-width:720px;margin:2rem auto;padding:0 1rem}}a.btn{{display:inline-block;padding:.6rem 1rem;border-radius:8px;background:#0b5;color:#fff;text-decoration:none;font-weight:600}}li{{margin:.3rem 0}}</style>
<h1>Save for Legal Databank</h1>
<p>SECP, CDC and the State Bank refuse automated reading, and the library never gets round that. This button lets you save their listing pages from your own Chrome in one click.</p>
<p><a class="btn" href="{html.escape(href)}">Save for Legal Databank</a> &larr; drag this to your bookmarks bar (show it with Cmd+Shift+B).</p>
<h2>Each week (or whenever you like)</h2>
<ol>
<li>Open each page in Chrome as usual:
<ul><li><a href="https://www.secp.gov.pk/laws/notifications/">SECP notifications</a>, <a href="https://www.secp.gov.pk/laws/circulars/">circulars</a>, <a href="https://www.secp.gov.pk/laws/directives/">directives</a></li>
<li><a href="https://www.cdcpakistan.com/">CDC</a> (its notices list)</li>
<li><a href="https://www.sbp.org.pk/circulars">State Bank circulars</a>, <a href="https://www.sbp.org.pk/notification">notifications</a></li></ul></li>
<li>Click <strong>Save for Legal Databank</strong>. It saves the list to Downloads; say OK to also save the newest PDFs, so their wording can be read.</li>
<li>That is all: the job on your Mac moves the files to <code>~/Documents/notification-pages</code> and reads them on its next run (or run <code>tools/local_notifications_job.sh</code>).</li>
</ol>
<p>If a page shows a "checking your browser" screen, just let it finish as you normally would; the button only reads what the page shows you.</p>
"""
(ROOT / "docs/BROWSER_BUTTON.html").write_text(page)
print("wrote docs/BROWSER_BUTTON.html", len(href), "characters")
