#!/usr/bin/env python3
"""Checklist page for the forms, annexures, schedules and appendices that still have no name (step 6 of
docs/FORMS_NAMING_STRATEGY.md), and the count by state (`--report`).

usage: python3 tools/forms_names_sheet.py [--report]

Writes docs/FORMS_NAMES_CHECKLIST.html: one row per label-only item with no `name` and no `noName`, with a link to its
PDF page (open the page from the repository folder), what the instrument says it is for (`purpose`), the first lines of
its text, a box for the printed name and a "No heading" tick. The page keeps what is typed in the browser and has a
"Copy for Claude" button that gives the entries as JSON for tools/forms_names_manual.json (names) or `noName` (ticks).
"""
import html, json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LABEL = re.compile(r"^\s*\[?\s*(?:THE\s+)?(?:(?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH)\s+SCHEDULE|(?:FORM|ANNEXURE|ANNEX|APPENDIX|SCHEDULE)[\s\-–:.]*(?:NO\.?\s*)?[A-Za-z0-9\-–.]*)", re.I)

def bare(title):
    return re.sub(r"[\[(][^\])]*[\])]?", "", LABEL.sub("", title or "")).strip(" -–—:.")

rows, state = [], {"named": 0, "purpose only": 0, "no heading (accepted)": 0, "nothing yet": 0}
for p in sorted((ROOT / "data/acts").glob("*.json")):
    a = json.loads(p.read_text())
    for x in a.get("schedules") or []:
        if len(bare(x.get("title"))) >= 6 and not re.search(r"—\s*Form\s+\w+$", x.get("title") or ""): continue   # also "Appendix V — Form 4"
        if x.get("name"): state["named"] += 1; continue
        if x.get("noName"): state["no heading (accepted)"] += 1; continue
        state["purpose only" if x.get("purpose") else "nothing yet"] += 1
        pdf = x.get("pdf") or a.get("sourcePdf") or ""
        rows.append((p.stem, a.get("title", p.stem), x.get("title", ""), x.get("page"), pdf, x.get("purpose"), [str(t) for t in (x.get("text") or [])[:3]]))
print("label-only items:", sum(state.values()), state)
if "--report" in sys.argv: sys.exit()
tr = []
for iid, lt, t, pg, pdf, pur, tx in rows:
    link = f'<a href="../sources/pdf/{html.escape(pdf)}#page={pg}">PDF page {pg}</a>' if pdf and pg else "no page"
    key = html.escape(f"{iid}|{t}" + (f"|{pg}" if pg else ""), quote=True)
    tr.append(f'<tr data-k="{key}"><td>{html.escape(lt)}<br><b>{html.escape(t)}</b></td><td>{link}</td><td>{html.escape(pur["text"] + " (" + pur["from"] + ")") if pur else "—"}<br><span class="tx">{html.escape(" / ".join(tx))[:220]}</span></td>'
              f'<td><input aria-label="Printed name of {html.escape(t, quote=True)}"><label><input type="checkbox"> No heading</label></td></tr>')
page = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Form names checklist</title>
<style>body{{font:15px/1.45 system-ui,sans-serif;margin:16px;color:#1b1b1b;background:#fff}}table{{border-collapse:collapse;width:100%}}td,th{{border:1px solid #ccc;padding:6px;vertical-align:top}}
input:not([type]){{width:100%;box-sizing:border-box}}.tx{{color:#666;font-size:13px}}button{{margin:8px 0;padding:6px 12px}}</style></head><body>
<h1>Form names checklist</h1><p>{len(rows)} forms, annexures, schedules and appendices have no printed name in the library (made by <code>tools/forms_names_sheet.py</code>).
Open the PDF page, type the heading exactly as printed, or tick <i>No heading</i> when the page has none. What you type stays in this browser. When done, press <b>Copy for Claude</b> and paste the result into a Claude session.</p>
<button id="copy">Copy for Claude</button><table><thead><tr><th>Instrument and item</th><th>Page</th><th>Used for · first lines</th><th>Printed name</th></tr></thead><tbody>{''.join(tr)}</tbody></table>
<script>
var K='ldb-form-names';var s={{}};try{{s=JSON.parse(localStorage.getItem(K)||'{{}}')}}catch(e){{}}
document.querySelectorAll('tr[data-k]').forEach(function(r){{var k=r.dataset.k,i=r.querySelector('input:not([type])'),c=r.querySelector('input[type=checkbox]');var v=s[k]||{{}};i.value=v.n||'';c.checked=!!v.x;
function save(){{s[k]={{n:i.value.trim(),x:c.checked}};try{{localStorage.setItem(K,JSON.stringify(s))}}catch(e){{}}}}i.addEventListener('input',save);c.addEventListener('change',save);}});
document.getElementById('copy').addEventListener('click',function(){{var o={{names:{{}},noName:[]}};Object.keys(s).forEach(function(k){{if(s[k].n)o.names[k]=s[k].n;else if(s[k].x)o.noName.push(k);}});var t=JSON.stringify(o,null,1);
if(navigator.clipboard)navigator.clipboard.writeText(t);else prompt('Copy',t);}});
</script></body></html>
"""
(ROOT / "docs/FORMS_NAMES_CHECKLIST.html").write_text(page)
print("written docs/FORMS_NAMES_CHECKLIST.html with", len(rows), "rows")
