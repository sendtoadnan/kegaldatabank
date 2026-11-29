#!/usr/bin/env python3
"""Make a review sheet of the Urdu interface text for a native reader, and merge the reader's corrections back.

usage: python3 tools/urdu_review.py                 -> docs/URDU_REVIEW.html (English | Urdu | OK / change; notes saved in the browser; Export gives a JSON file)
       python3 tools/urdu_review.py --merge file.json   -> applies the corrections in an exported file to src/assets/i18n-ur.js
The sheet lists every translated interface string (src/assets/i18n-ur.js) and, from a scan of the pages in Urdu mode, the short
interface strings still shown in English (ur_left.json next to this script's scratch run, optional). The law's own text is never translated.
"""
import html, json, re, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
JS = ROOT / "src/assets/i18n-ur.js"
src = JS.read_text()
pairs = re.findall(r"^\s*'((?:[^'\\]|\\.)*)':\s*'((?:[^'\\]|\\.)*)',?\s*$", src, re.M)
dic = {k.replace("\\'", "'"): v.replace("\\'", "'") for k, v in pairs}

if "--merge" in sys.argv:
    fixes = json.loads(Path(sys.argv[sys.argv.index("--merge") + 1]).read_text())
    n = 0
    for en, ur in fixes.items():
        if not ur.strip(): continue
        e = en.replace("'", "\\'"); u = ur.replace("'", "\\'")
        if en in dic:
            src = re.sub(r"(^\s*'" + re.escape(e) + r"':\s*')(?:[^'\\]|\\.)*(',?\s*$)", lambda m: m.group(1) + u + m.group(2), src, count=1, flags=re.M)
        else:
            src = src.replace("  // display menu and dynamic strings", f"  '{e}': '{u}',\n  // display menu and dynamic strings", 1)
        n += 1
    JS.write_text(src); print(n, "corrections merged"); sys.exit()

missing = []
left = Path(sys.argv[sys.argv.index("--left") + 1]) if "--left" in sys.argv else None
if left and left.exists():
    for t, pages in json.loads(left.read_text()):
        if len(t) <= 70 and t not in dic and not re.search(r"\d{3}|S\.R\.O|Ordinance|Act,|Rules|Regulations|\d{4}", t): missing.append((t, len(pages)))
rows = "".join(f'<tr data-en="{html.escape(en, quote=True)}"><td lang="en">{html.escape(en)}</td><td><textarea dir="rtl" lang="ur" aria-label="Urdu for: {html.escape(en, quote=True)}">{html.escape(ur)}</textarea></td><td><select aria-label="Verdict"><option value="">?</option><option>OK</option><option>Changed</option></select></td></tr>' for en, ur in dic.items())
miss = "".join(f'<tr data-en="{html.escape(t, quote=True)}"><td lang="en">{html.escape(t)} <small>({n} pages)</small></td><td><textarea dir="rtl" lang="ur" aria-label="Urdu for: {html.escape(t, quote=True)}"></textarea></td><td></td></tr>' for t, n in sorted(missing))
page = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Urdu interface review</title>
<style>body{{font:16px/1.5 system-ui,sans-serif;max-width:60rem;margin:0 auto;padding:16px}}table{{width:100%;border-collapse:collapse}}td{{border-bottom:1px solid #ccc;padding:6px;vertical-align:top}}textarea{{width:100%;min-height:2.6em;font:18px/1.8 'Noto Naskh Arabic','Geeza Pro',serif}}select{{min-height:36px}}h2{{margin-top:2rem}}button{{min-height:44px;padding:0 16px}}</style></head><body>
<h1>Urdu interface review</h1>
<p>For a native Urdu reader. The left column is the English text of a button, label or notice on the Legal Databank website; the middle column is the Urdu now shown (a first draft by Claude). Edit any Urdu you would change and mark OK or Changed. The law's own text is not translated. Your work is kept in this browser; press <b>Export</b> and send the file back.</p>
<p><button id="export">Export my changes</button> <span id="n"></span></p>
<h2>Translated now ({len(dic)})</h2><table>{rows}</table>
<h2>Still in English ({len(missing)}): please add Urdu if it should be translated</h2><table>{miss}</table>
<script>(function(){{var K='ldb-urdu-review',s={{}};try{{s=JSON.parse(localStorage.getItem(K)||'{{}}')}}catch(e){{}}
document.querySelectorAll('tr[data-en]').forEach(function(r){{var en=r.dataset.en,t=r.querySelector('textarea'),v=r.querySelector('select');if(s[en]){{t.value=s[en].u;if(v)v.value=s[en].v||''}}
function save(){{s[en]={{u:t.value,v:v?v.value:''}};try{{localStorage.setItem(K,JSON.stringify(s))}}catch(e){{}};document.getElementById('n').textContent=Object.keys(s).length+' rows touched'}}
t.addEventListener('input',save);if(v)v.addEventListener('change',save)}});
document.getElementById('export').addEventListener('click',function(){{var o={{}};document.querySelectorAll('tr[data-en]').forEach(function(r){{var t=r.querySelector('textarea');var orig=r.dataset.en;o[orig]=t.value}});var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(o,null,1)],{{type:'application/json'}}));a.download='urdu-review.json';a.click()}})}})();</script></body></html>"""
(ROOT / "docs/URDU_REVIEW.html").write_text(page)
print(len(dic), "translated strings;", len(missing), "short strings still in English ->", "docs/URDU_REVIEW.html")
