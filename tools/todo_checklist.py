#!/usr/bin/env python3
"""One checklist page of everything still pending in docs/TODO.md -> docs/CHECKLIST.html (open it in a browser; ticks are kept in that browser).

usage: python3 tools/todo_checklist.py
Reads the "Open" table (rows whose Status starts with Pending or Waiting) and the "Your checks" table (rows still Pending).
Sections: things only you can do (your checks, and open tasks owned by You), then Claude's open tasks. Re-run after editing TODO.md.
"""
import html, re
from datetime import date
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
lines = (ROOT / "docs/TODO.md").read_text().split("\n")
sec = None; you_open, claude_open, checks = [], [], []
cells = lambda l: [c.strip() for c in l.strip().strip("|").split(" | ")] if False else [c.strip() for c in re.split(r"(?<!\\)\|", l.strip())[1:-1]]
for l in lines:
    if l.startswith("## "): sec = "open" if l.startswith("## Open") else "checks" if l.startswith("## Your checks") else None; continue
    if not l.startswith("|") or sec is None: continue
    c = cells(l)
    if sec == "open" and len(c) >= 5 and c[0].isdigit() and re.match(r"(?i)(pending|waiting)", c[3]):
        row = dict(no=c[0], task=c[1], owner=c[2], status=c[3], notes=c[4])
        (you_open if re.search(r"(?i)\byou\b", c[2]) else claude_open).append(row)
    if sec == "checks" and len(c) >= 3 and re.match(r"(?i)(pending|waiting)", c[2]):
        checks.append(dict(date=c[0], task=c[1], status=c[2]))
E = html.escape
cut = lambda s, n=380: E(s if len(s) <= n else s[:n].rsplit(" ", 1)[0] + " …")
def li(key, title, extra=""):
    return f'<li><label><input type="checkbox" data-k="{E(key)}"><span><b>{title}</b>{extra}</span></label></li>'
out = []
out.append("<h2>1. Your checks (" + str(len(checks)) + ")</h2><p class=m>Things Claude asked you to look at or confirm; each row is in the “Your checks” table of docs/TODO.md.</p><ul>")
for r in checks: out.append(li("c:" + r["date"] + r["task"][:40], cut(r["task"]), f'<small> · asked {E(r["date"])}</small>'))
out.append("</ul><h2>2. Open tasks that need you (" + str(len(you_open)) + ")</h2><ul>")
for r in you_open: out.append(li("t:" + r["no"], f'#{r["no"]} ' + cut(r["task"]), f'<small> · {E(r["status"])}</small><br><small>{cut(r["notes"], 300)}</small>'))
out.append("</ul><h2>3. Claude's open tasks (" + str(len(claude_open)) + ")</h2><ul>")
for r in claude_open: out.append(li("t:" + r["no"], f'#{r["no"]} ' + cut(r["task"]), f'<small> · {E(r["status"])}</small><br><small>{cut(r["notes"], 300)}</small>'))
out.append("</ul>")
page = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Legal Databank checklist</title>
<style>:root{{--bg:#fff;--fg:#1a1a1a;--m:#666;--line:#ddd}}@media(prefers-color-scheme:dark){{:root{{--bg:#16181b;--fg:#e8e8e8;--m:#9aa;--line:#333}}}}
body{{background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,sans-serif;max-width:60rem;margin:0 auto;padding:1rem 16px 4rem}}h1{{font-size:1.4rem}}h2{{font-size:1.1rem;margin-top:2rem;border-bottom:1px solid var(--line)}}
ul{{list-style:none;padding:0}}li{{padding:.5rem 0;border-bottom:1px solid var(--line)}}label{{display:flex;gap:.7rem;align-items:flex-start;cursor:pointer}}input{{margin-top:.35rem;flex:none;width:1.1rem;height:1.1rem}}
.m,small{{color:var(--m)}}li.done span{{opacity:.45;text-decoration:line-through}}#n{{color:var(--m)}}</style></head><body>
<h1>Legal Databank: pending checklist</h1><p class="m">Made {date.today().isoformat()} from docs/TODO.md ({len(checks)+len(you_open)+len(claude_open)} items). Tick items as you go (kept in this browser only); tell Claude what you finished so TODO.md is updated. <span id="n"></span></p>
{''.join(out)}
<script>(function(){{var s={{}};try{{s=JSON.parse(localStorage.getItem('ldb-checklist')||'{{}}')}}catch(e){{}}
var boxes=document.querySelectorAll('input[data-k]');function count(){{var d=0;boxes.forEach(function(b){{if(b.checked)d++}});document.getElementById('n').textContent=d+' of '+boxes.length+' ticked'}}
boxes.forEach(function(b){{b.checked=!!s[b.dataset.k];b.closest('li').classList.toggle('done',b.checked);b.addEventListener('change',function(){{s[b.dataset.k]=b.checked;b.closest('li').classList.toggle('done',b.checked);try{{localStorage.setItem('ldb-checklist',JSON.stringify(s))}}catch(e){{}}count()}})}});count()}})();</script></body></html>"""
(ROOT / "docs/CHECKLIST.html").write_text(page)
print(len(checks), "checks;", len(you_open), "open tasks for you;", len(claude_open), "for Claude ->", "docs/CHECKLIST.html")
