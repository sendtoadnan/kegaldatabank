// Static audit of a built site: every internal link, anchor, asset, and basic HTML hygiene (title, description, lang, viewport, one h1,
// duplicate ids, images without alt, target=_blank without rel). Usage: node links.mjs <dist> [--json out.json]
import fs from 'node:fs';
import path from 'node:path';
const dist = path.resolve(process.argv[2] || '/tmp/ldb-test');
const out = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = walk(dist);
const html = files.filter((f) => f.endsWith('.html'));
const exists = new Set(files.map((f) => path.relative(dist, f)));
const idsOf = new Map();
const problems = { broken: [], badAnchor: [], dupId: [], noTitle: [], noDesc: [], noLang: [], noViewport: [], h1: [], altMissing: [], blank: [], emptyLink: [] };
const externals = new Map();
const pages = new Map();
for (const f of html) {
  const rel = path.relative(dist, f), s = fs.readFileSync(f, 'utf8');
  pages.set(rel, s);
  const ids = new Set(), dups = new Set();
  for (const m of s.matchAll(/\sid="([^"]+)"/g)) { if (ids.has(m[1])) dups.add(m[1]); ids.add(m[1]); }
  idsOf.set(rel, ids);
  if (dups.size) problems.dupId.push([rel, [...dups].slice(0, 5)]);
}
const resolve = (from, href) => {
  const base = path.posix.dirname(from);
  let p = href.startsWith('/') ? href.slice(1) : path.posix.normalize(path.posix.join(base, href));
  return p;
};
let linkCount = 0;
for (const [rel, s] of pages) {
  if (!/<title>[^<]{3,}/.test(s)) problems.noTitle.push(rel);
  if (!/name="description"/.test(s) && !rel.startsWith('sources/')) problems.noDesc.push(rel);
  if (!/<html[^>]*\slang=/.test(s)) problems.noLang.push(rel);
  if (!/name="viewport"/.test(s)) problems.noViewport.push(rel);
  const h1 = (s.match(/<h1[\s>]/g) || []).length;
  if (h1 !== 1) problems.h1.push([rel, h1]);
  for (const m of s.matchAll(/<img\b[^>]*>/g)) if (!/\salt=/.test(m[0])) problems.altMissing.push([rel, m[0].slice(0, 80)]);
  for (const m of s.matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)) if (!/rel="[^"]*noopener/.test(m[0])) problems.blank.push([rel, m[0].slice(0, 90)]);
  for (const m of s.matchAll(/<(a|link|script|img|source|iframe)\b[^>]*?\s(?:href|src)="([^"]*)"/g)) {
    let h = m[2].trim();
    if (!h) { if (m[1] === 'a') problems.emptyLink.push(rel); continue; }
    if (/^(mailto:|tel:|javascript:|data:|blob:)/.test(h)) continue;
    if (/^https?:\/\//.test(h)) { if (!externals.has(h)) externals.set(h, rel); continue; }
    linkCount++;
    const [pathPart, frag] = h.split('#');
    const noq = pathPart.split('?')[0];
    let target = noq ? resolve(rel, noq) : rel;
    target = decodeURIComponent(target);
    if (target === '' || target.endsWith('/')) target += 'index.html';
    if (!exists.has(target)) { if (exists.has(target + '.html')) { /* pretty URL */ target += '.html'; } else { problems.broken.push([rel, h]); continue; } }
    if (frag && target.endsWith('.html') && frag !== 'top') {
      const ids = idsOf.get(target);
      if (ids && !ids.has(decodeURIComponent(frag))) problems.badAnchor.push([rel, h]);
    }
  }
}
const sum = Object.fromEntries(Object.entries(problems).map(([k, v]) => [k, v.length]));
console.log(`pages ${pages.size}, internal links checked ${linkCount}, external urls ${externals.size}`);
console.log(sum);
for (const [k, v] of Object.entries(problems)) if (v.length) { console.log('--', k); for (const x of v.slice(0, 8)) console.log('  ', JSON.stringify(x)); }
if (out) fs.writeFileSync(out, JSON.stringify({ sum, problems, externals: [...externals] }, null, 1));
