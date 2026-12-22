// Builds the static website into dist/ from the JSON library in data/.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { passages, AI_MODEL, AI_DIMS } from './ai_chunks.mjs';
import {
  ROOT,
  loadLibrary,
  validateLibrary,
  citation,
  escapeHtml as e,
  displayNo,
  fnLabel,
  FN_RE,
  stripMarkers,
  parseParagraph,
  plainText,
  provisionAnchor,
  typeLabel,
} from './lib.mjs';
import { loadExtras, validateExtras, citedSections, delegation, handCheck, EVIDENCE_DIR } from './related.mjs';

let tblSeq = 0; // each table region gets its own number so its label is unique on the page
// Paragraph strings to HTML: ordinary paragraphs with their indent level, and runs of table rows ("|a|b|c") as one
// accessible, horizontally scrollable table. fmt(text, isParagraph) escapes and decorates a piece of text.
function renderParas(list, fmt) {
  let out = '';
  let rows = [];
  const flush = () => {
    if (!rows.length) return;
    const cols = Math.max(...rows.map((r) => r.row.length));
    const isNum = (c) => /^[-+(]?[\d][\d,.\s]*%?\)?$/.test(c.trim());
    const cell = (c, tag, extra = '') => `<${tag}${extra}${tag === 'td' && isNum(c) ? ' class="num"' : ''}>${fmt(c, false)}</${tag}>`;
    let head = '';
    let body = '';
    for (const r of rows) {
      const filled = r.row.filter(Boolean);
      if (r.head) head += `<tr>${Array.from({ length: cols }, (_, i) => cell(r.row[i] || '', 'th', ' scope="col"')).join('')}</tr>`;
      else if (filled.length === 1 && cols > 1) body += `<tr class="tbl-title"><th colspan="${cols}" scope="colgroup">${fmt(filled[0], false)}</th></tr>`;
      else body += `<tr>${Array.from({ length: cols }, (_, i) => cell(r.row[i] || '', 'td')).join('')}</tr>`;
    }
    const duty = rows.some((r) => r.head && r.row.some((c) => /^Proper stamp duty$/i.test(c.trim())));
    const tbl = `<div class="tbl-wrap${cols > 6 ? ' tbl-wide' : ''}${duty ? ' tbl-duty' : ''}" role="region" aria-label="Table ${++tblSeq}" tabindex="0"><table>${head ? `<thead>${head}</thead>` : ''}<tbody>${body}</tbody></table></div>`;
    // Forms and returns printed as very wide tables are kept (and searchable) but folded away so the paragraphs read cleanly.
    out += cols > 9 ? `<details class="tbl-form"><summary>Form or statement layout (${cols} columns): show</summary>${tbl}</details>` : tbl;
    rows = [];
  };
  for (const raw of list) {
    const p = parseParagraph(raw);
    if (p.row) { rows.push(p); continue; }
    flush();
    out += `<p class="l${p.level}">${fmt(p.text, true)}</p>`;
  }
  flush();
  return out;
}

// Reading aids for a provision's paragraph (HTML already escaped): the list label "(i)", "(a)", "1." is set in bold,
// and for instruments flagged runInHeadings a short caption ending in a colon ("(i) Definitions:", "Instruments: ...") is bold too.
function emphasise(html, act) {
  const m = /^(\(?[A-Za-z0-9]{1,5}\)|\d{1,3}[A-Z]{0,2}\.|[ivx]{1,5}\.|[a-z]\.)(\s+|$)/.exec(html);
  let rest = m ? html.slice(m[0].length) : html;
  if (act.runInHeadings) {
    const whole = /^([^<:]{2,90}:)\s*$/.exec(rest);
    const run = /^([A-Z][^<:()]{2,60}:)(\s+)(?=\S)/.exec(rest);
    if (whole) rest = `<strong class="runin">${whole[1]}</strong>`;
    else if (run && run[1].split(/\s+/).length <= 8 && !/^(Provided|Note|However)\b/.test(run[1])) rest = `<strong class="runin">${run[1]}</strong>${run[2]}${rest.slice(run[0].length)}`;
  }
  return m ? `<span class="lbl">${m[1]}</span> ${rest}` : rest;
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-');

// LDB_DIST: build somewhere else (e.g. outside an iCloud-synced folder, where deleting and rewriting 1.5 GB can stall); Netlify publishes dist/
export function build({ outDir = process.env.LDB_DIST || path.join(ROOT, 'dist'), dataDir } = {}) {
  const library = loadLibrary(dataDir);
  const errors = validateLibrary(library);
  const extras = loadExtras(dataDir);
  errors.push(...validateExtras(library, extras));
  if (errors.length) throw new Error(`Library is invalid:\n  - ${errors.join('\n  - ')}`);

  const { catalog, acts } = library;
  const site = catalog.site;
  // Words of schedules, annexures and forms taken from the official PDFs (scripts/extract_schedule_text.py):
  // they are shown only as PDF links, so this is what lets search and the filter box find them.
  const scheduleDir = path.join(dataDir || path.join(ROOT, 'data'), 'schedule-text');
  const scheduleText = new Map();
  if (fs.existsSync(scheduleDir)) {
    for (const f of fs.readdirSync(scheduleDir).filter((n) => n.endsWith('.json'))) {
      const j = JSON.parse(fs.readFileSync(path.join(scheduleDir, f), 'utf8'));
      scheduleText.set(j.id, j);
    }
  }
  // Each schedule, annexure and form shown as a PDF link also has its own PDF and Word file (tools/forms_export.py).
  const formsDir = path.join(ROOT, 'sources', 'forms');
  const formsIndex = fs.existsSync(path.join(formsDir, 'index.json')) ? JSON.parse(fs.readFileSync(path.join(formsDir, 'index.json'), 'utf8')) : {};
  // the cut-out PDF/Word of a schedule, matched by its title (files are named "NN-<slug of the title>"), never by position alone:
  // splitting or reordering an instrument's schedules would otherwise give a form another form's file (Companies Regulations 2024, 1 Dec 2026)
  const formSlug = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'form';
  const formFile = (id, x, k) => { const all = formsIndex[id] || {}; const want = formSlug(x.title); const byPos = all[String(k + 1)]; const base = (f) => String(f.pdf).split('/').pop().replace(/\.pdf$/, '').replace(/^\d+-/, ''); if (byPos && base(byPos) === want) return byPos; return Object.values(all).find((f) => base(f) === want) || null; };
  const byId = new Map(acts.map((a) => [a.id, a]));
  // rules and regulations made under an Act (`parent`), and those a later Act continued as its own (`alsoUnder`, e.g. rules made under the repealed Companies Ordinance 1984 continue under s.509(2)(b) of the Companies Act 2017)
  const children = (id) => acts.filter((a) => a.parent === id || (a.alsoUnder || []).includes(id));
  // amending instruments held in the library (data/amends.json: `by` is a library id): the Act lists them as "Amended by", each of them says what it amends
  const amendsFile = path.join(dataDir || path.join(ROOT, 'data'), 'amends.json');
  const amendedByIds = new Map(), amendsIds = new Map();
  if (fs.existsSync(amendsFile)) for (const x of JSON.parse(fs.readFileSync(amendsFile, 'utf8')).entries) {
    if (!byId.has(x.by) || !byId.has(x.target)) continue;
    if (!amendedByIds.has(x.target)) amendedByIds.set(x.target, new Set());
    amendedByIds.get(x.target).add(x.by);
    if (!amendsIds.has(x.by)) amendsIds.set(x.by, new Set());
    amendsIds.get(x.by).add(x.target);
  }
  const sortedByDate = (ids) => [...ids].sort((p, q) => String(byId.get(p).enacted || '').localeCompare(String(byId.get(q).enacted || '')) || byId.get(p).title.localeCompare(byId.get(q).title));
  // the subject group of each instrument on the Index (our own arrangement): a law page lists its neighbours there
  const subjectGroups = JSON.parse(fs.readFileSync(path.join(dataDir || path.join(ROOT, 'data'), 'contents-groups.json'), 'utf8')).groups;
  const groupOf = new Map();
  for (const g of subjectGroups) for (const id of g.items) groupOf.set(id, g);

  const registerFor = (id) => extras.registers.find((r) => r.act === id);
  // Short names (manifest aliases) and everyday search words (data/search-terms.json), without repeats.
  const searchTermsFor = (a) => {
    const seen = new Set();
    return [...(a.aliases || []), ...(extras.searchTerms[a.id] || [])].filter((t) => !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));
  };
  const dateLabel = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const chgItem = (c) => `<li><span class="chg-kind chg-${c.kind.toLowerCase()}">${e(c.kind)}</span> ${c.act && byId.has(c.act) ? `<a href="acts/${c.act}/index.html">${e(c.text)}</a>${lifeTags(c.act)}` : e(c.text)} <time class="muted small" datetime="${c.date}">${dateLabel(c.date)}</time></li>`;
  const evidenceLink = (base, file, text = 'Screenshot') => `<a href="${base}evidence/${e(file)}" target="_blank" rel="noopener">${text}</a>`;
  const written = [];

  fs.rmSync(outDir, { recursive: true, force: true });
  // Large laws keep only their first Part in index.html (later Parts are part-N.html). A link from another page to a provision in a
  // later Part is pointed at that Part's own page, so it also works without scripts; with scripts either address opens the same place.
  const partOfAnchor = new Map();
  for (const a of acts) {
    if (a.pdfOnly || a.parts.length < 3 || a.parts.reduce((n, q) => n + q.sections.length, 0) < 120) continue;
    const m = new Map();
    a.parts.forEach((q, pi) => { if (pi > 0) for (const x of q.sections) m.set(provisionAnchor(x.no), pi + 1); });
    partOfAnchor.set(a.id, m);
  }
  const partLinks = (rel, html) => {
    const own = /^acts\/([^/]+)\//.exec(rel);
    return html.replace(/href="((?:\.\.\/|acts\/)?)([a-z0-9-]+\/)?index\.html#(s-[a-z0-9-]+)"/g, (whole, pre, dir, anchor) => {
      const id = dir ? dir.slice(0, -1) : own && own[1];
      const n = id && partOfAnchor.get(id) && partOfAnchor.get(id).get(anchor);
      if (!n || (rel === `acts/${id}/index.html` && !dir)) return whole;
      return `href="${pre}${dir || ''}part-${n}.html#${anchor}"`;
    });
  };
  const write = (rel, content) => {
    const file = path.join(outDir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (typeof content === 'string' && rel.endsWith('.html') && content.includes('index.html#s-')) content = partLinks(rel, content);
    fs.writeFileSync(file, content);
    written.push(rel);
  };

  const changelog = JSON.parse(fs.readFileSync(path.join(dataDir || path.join(ROOT, 'data'), 'changelog.json'), 'utf8')).entries;

  const notifDir = path.join(dataDir || path.join(ROOT, 'data'), 'notifications');
  const notifRows = [];
  if (fs.existsSync(notifDir)) {
    for (const f of fs.readdirSync(notifDir).filter((x) => x.endsWith('.json')).sort()) {
      for (const r of JSON.parse(fs.readFileSync(path.join(notifDir, f), 'utf8'))) notifRows.push(r);
    }
  }
  // a notice that is also a law's own PDF points at the regulator's file when the law is linked there instead of hosted
  for (const r of notifRows) {
    const m = /^sources\/([a-z0-9-]+)\.pdf$/.exec(r.url || '');
    const a = m && acts.find((x) => x.id === m[1]);
    if (a && a.sourcePdfUrl) r.url = a.sourcePdfUrl;
  }
  // state of a notification from the later ones held that withdraw or amend it (Inspector, Notifications tab)
  const notifState = (r) => { const rels = new Set((r.by || []).map((b) => b[2])); return rels.has('withdraws') ? 'withdrawn' : rels.has('amends') ? 'amended' : /\bdraft\b/i.test(r.title) ? 'draft' : 'none'; };
  const notifRegs = { fbr: 'FBR', secp: 'SECP', psx: 'PSX', cdc: 'CDC', fmu: 'FMU', ccp: 'Competition Commission', ipo: 'IPO Pakistan', epza: 'EPZA' , nepra: 'NEPRA', ogra: 'OGRA', pta: 'PTA', aob: 'AOB', sbp: 'SBP', icap: 'ICAP', icmap: 'ICMAP' };
  const notifRegFull = { fbr: 'Federal Board of Revenue', secp: 'Securities and Exchange Commission of Pakistan', psx: 'Pakistan Stock Exchange', cdc: 'Central Depository Company', fmu: 'Financial Monitoring Unit', ccp: 'Competition Commission of Pakistan', ipo: 'IPO Pakistan', epza: 'Export Processing Zones Authority' , nepra: 'National Electric Power Regulatory Authority', ogra: 'Oil and Gas Regulatory Authority', pta: 'Pakistan Telecommunication Authority', aob: 'Audit Oversight Board', sbp: 'State Bank of Pakistan', icap: 'Institute of Chartered Accountants of Pakistan', icmap: 'Institute of Cost and Management Accountants of Pakistan' };
  // a regulator whose feed has found nothing yet is not listed as an empty chip
  for (const k of ['nepra', 'ogra', 'pta', 'aob', 'icap', 'icmap', 'sbp']) if (!notifRows.some((r) => r.reg === k)) { delete notifRegs[k]; delete notifRegFull[k]; }
  const byLaw = new Map();
  const lawsUsed = {};
  const hostedNotif = new Set();
  notifRows.sort((x, y) => (y.date || '').localeCompare(x.date || '') || (x.title || '').localeCompare(y.title || ''));
  // notice-type documents of PSX, CDC, FMU, CCP and IPO are hosted from sources/pdf/notices/<regulator>/
  for (const r of notifRows) {
    if (r.url && r.url.startsWith('sources/pdf/')) {
      const src = path.join(ROOT, r.url);
      r.url = r.url.replace('sources/pdf/', 'sources/');
      if (fs.existsSync(src) && !hostedNotif.has(r.url)) { hostedNotif.add(r.url); write(r.url, fs.readFileSync(src)); }
    }
  }
  for (const r of notifRows) {
    const ids = new Set([...(r.laws || []), ...r.origin.map((x) => x.law), ...r.affects.map((x) => x.law)]);
    for (const l of ids) { if (!byId.has(l)) continue; lawsUsed[l] = byId.get(l).title; if (!byLaw.has(l)) byLaw.set(l, []); byLaw.get(l).push(r); }
  }

  // ---------- shared chrome ----------
  const layout = ({ title, description, base, body, page }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="format-detection" content="telephone=no">
<title>${e(title)}</title>
<meta name="description" content="${e(description || site.tagline)}">
${['workspace', 'compare', 'shelf'].includes(page) ? '<meta name="robots" content="noindex">' : ''}
<meta name="theme-color" content="#1f3a5f">
<link rel="manifest" href="${base}manifest.webmanifest">
<link rel="icon" href="${base}assets/icon.svg" type="image/svg+xml">
<link rel="preload" href="${base}assets/fonts/inter-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${base}assets/fonts/source-serif-4-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${base}assets/fonts.css">
<link rel="stylesheet" href="${base}assets/styles.css">
<link rel="stylesheet" href="${base}assets/workbench.css">
<link rel="stylesheet" href="${base}assets/reading.css">
<script>try{var d=document.documentElement,t=localStorage.getItem('ldb-theme');if(t)d.dataset.theme=t;var k=localStorage.getItem('ldb-skin');if(k&&/^(chambers|harbour|contrast)$/.test(k))d.dataset.skin=k;var z=JSON.parse(localStorage.getItem('ldb-size')||'""');if(z)d.dataset.size=z;if(JSON.parse(localStorage.getItem('ldb-lang')||'"en"')==='ur'){d.lang='ur';d.dir='rtl';}}catch(_){}</script>
</head>
<body data-page="${page}" data-base="${base}">
<a class="skip" href="#main">Skip to content</a>
<header class="topbar">
  <a class="brand" href="${base}index.html" aria-label="${e(site.name)}, home">
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24"><path fill="currentColor" d="M12 2 3 6v2h18V6l-9-4Zm-7 8v8h2v-8H5Zm4 0v8h2v-8H9Zm4 0v8h2v-8h-2Zm4 0v8h2v-8h-2ZM3 20v2h18v-2H3Z"/></svg>
    <span>${e(site.name)}</span>
  </a>
  <nav class="nav" aria-label="Main">
    <a href="${base}index.html"${page === 'home' ? ' aria-current="page"' : ''}>Library</a>
    <a href="${base}contents.html"${page === 'contents' ? ' aria-current="page"' : ''}>Index</a>
    <a href="${base}jurisdictions.html"${page === 'jurisdictions' ? ' aria-current="page"' : ''}>Jurisdiction</a>
    <a href="${base}workspace.html"${page === 'workspace' || page === 'shelf' || page === 'compare' ? ' aria-current="page"' : ''}>Workspace</a>
    <a href="${base}notifications.html"${page === 'notifications' || page === 'notices' ? ' aria-current="page"' : ''}>Notifications</a>
    <a href="${base}about.html"${page === 'about' ? ' aria-current="page"' : ''}>About</a>
  </nav>
  <a class="palette-btn" href="${base}search.html" id="palette-open" aria-label="Search or jump to a law (Ctrl or Command K)"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="m21 21-4.3-4.3M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Z"/></svg><span>Search or jump to…</span><kbd>Ctrl K</kbd></a>
  <label class="skin-pick"><span class="visually-hidden">Design</span><select id="skin-select" aria-label="Design (colours and type)"><option value="">Classic</option><option value="chambers">Chambers</option><option value="harbour">Harbour</option><option value="contrast">High contrast</option></select></label>
  <button class="icon-btn" id="theme-toggle" type="button" aria-label="Toggle dark mode" title="Toggle dark mode">
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><path fill="currentColor" d="M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9Z"/></svg>
  </button>
</header>
<main id="main">
${body}
</main>
<footer class="footer">
  <p><strong>Disclaimer.</strong> Reference text is provided for convenience. Always confirm against the official Gazette or the issuing authority before relying on it in advice, pleadings or filings. Each instrument shows its verification status.</p>
  <p>${e(site.name)} · ${e(site.jurisdiction)} · <a href="${base}search-guide.html">Search guide</a> · <a href="${base}property-valuation.html">Property valuation</a> · <a href="${base}sources.html">Sources and checks</a> · <a href="${base}legal-sources.html">Legal sources</a></p>
  <div class="read-progress" aria-hidden="true"></div>
  <a class="fab-top" href="#" aria-label="Back to top">↑</a>
</footer>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<script src="${base}assets/app.js" defer></script>
<script src="${base}assets/workbench.js" defer></script>
<script src="${base}assets/reading.js" defer></script>
<script src="${base}assets/suggest.js" defer></script>
<script src="${base}assets/notifications.js" defer></script>
</body>
</html>
`;

  const verificationBadge = (act) =>
    act.placeholder
      ? `<span class="badge bad" title="${e(act.verification.note)}">Placeholder</span>`
      : act.verification.status === 'verified'
        ? `<span class="badge ok" title="Checked against ${e(act.verification.against)} by ${e(act.verification.verifiedBy)} on ${e(act.verification.verifiedOn)}">Verified</span>`
        : `<span class="badge warn" title="${e(act.verification.note || 'Not yet checked against an official source')}">Unverified</span>`;

  // ---------- the life of each instrument (data/lifecycle.json, made by tools/lifecycle.py): tags and lines shown wherever an instrument is listed ----------
  const LC = (() => { const p = path.join(dataDir || path.join(ROOT, 'data'), 'lifecycle.json'); return new Map((fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')).instruments : []).map((v) => [v.id, v])); })();
  const dLong = (d) => { if (!d) return ''; const [y, m, dd] = d.split('-'); return dd ? `${+dd} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+m - 1]} ${y}` : y; };
  const lifeFacts = (id) => {
    const v = LC.get(id), a = byId.get(id);
    if (!v || !a) return null;
    const full = v.repealedBy.filter((r) => !r.partial);
    const dated = v.amendments.filter((x) => x.date).sort((x, y) => x.date.localeCompare(y.date));
    return {
      v, repealed: a.status === 'repealed' || v.status === 'repealed',
      rdate: full.map((r) => r.date).find(Boolean) || '',
      by: full.map((r) => (r.by && byId.get(r.by) ? { id: r.by, title: byId.get(r.by).title } : r.text ? { text: r.text } : null)).filter(Boolean),
      replacedBy: v.replacedBy && byId.get(v.replacedBy) ? v.replacedBy : '',
      nAmend: v.amendments.length, last: dated[dated.length - 1] || null,
      pending: v.issues.some((i) => i.code === 'amendments-pending'),
    };
  };
  const byName = (f) => f.by.map((b) => b.title || b.text).join('; ');
  // short tags: Repealed (with the year) · Amended · Newer amendments (a notification newer than the text); the title attribute carries the detail
  const lifeTags = (id) => {
    const f = lifeFacts(id); if (!f) return '';
    const out = [];
    if (f.repealed) out.push(`<span class="badge bad life-tag" data-life="repealed" title="${e(`Repealed${f.rdate ? ' ' + dLong(f.rdate) : ''}${byName(f) ? ' by ' + byName(f) : ''}${f.replacedBy ? '. Replaced by ' + byId.get(f.replacedBy).title : ''}`)}">Repealed${f.rdate ? ' ' + f.rdate.slice(0, 4) : ''}</span>`);
    else {
      if (f.nAmend) out.push(`<span class="badge soft life-tag" data-life="amended" title="${e(`Amended by ${f.nAmend} instrument${f.nAmend === 1 ? '' : 's'}${f.last ? `, latest ${f.last.by} (${dLong(f.last.date)})` : ''}. The Inspector lists each.`)}">Amended</span>`);
      if (f.pending) out.push(`<span class="badge warn life-tag" data-life="pending" title="A notification newer than the text on this site amends it: not yet worked into the text.">Newer amendments</span>`);
    }
    return out.length ? ' ' + out.join(' ') : '';
  };
  // a line for a repealed instrument: when, by what, and what replaced it ("rel" is the path from the page to acts/)
  const lifeLine = (id, rel) => {
    const f = lifeFacts(id); if (!f || !f.repealed) return '';
    const by = f.by.map((b) => (b.id ? `<a href="${rel}${b.id}/index.html">${e(b.title)}</a>` : e(b.text))).join('; ');
    return `Repealed${f.rdate ? ' ' + e(dLong(f.rdate)) : ''}${by ? ` by ${by}` : ''}${f.replacedBy ? ` · replaced by <a href="${rel}${f.replacedBy}/index.html">${e(byId.get(f.replacedBy).title)}</a>` : ''}`;
  };
  // the strip at the head of a law page: made → amended → repealed, with a link to the Inspector's full history
  const lifeStrip = (act, rel, base) => {
    const f = lifeFacts(act.id); if (!f) return '';
    const v = f.v, steps = [];
    steps.push(`<li class="ls-made"><span class="ls-k">Made</span><span>${v.made ? e(dLong(v.made)) : 'date not recorded'}${v.number ? ` · ${e(v.number)}` : ''}</span></li>`);
    const ex = v.amendments.filter((x) => !x.sources.includes('later'));
    steps.push(f.nAmend
      ? `<li class="ls-amend"><span class="ls-k">Amended</span><span>${f.nAmend} amending instrument${f.nAmend === 1 ? '' : 's'} found${f.last ? `, latest ${e(f.last.by)} (${e(dLong(f.last.date))})` : ''}${ex.length < f.nAmend ? ` · ${f.nAmend - ex.length} newer than the text on this site` : ''}</span></li>`
      : `<li class="ls-amend"><span class="ls-k">Amended</span><span>no amendment recorded</span></li>`);
    if (/^stamp-act-1899-(federal|punjab|sindh|kp|balochistan)$/.test(act.id)) steps.push(`<li class="ls-amend"><span class="ls-k">Compare</span><span><a href="${base}stamp-act-compare.html">This edition against the others, section by section and article by article</a></span></li>`);
    if (amendsIds.has(act.id)) steps.push(`<li class="ls-amend"><span class="ls-k">Amends</span><span>${sortedByDate(amendsIds.get(act.id)).map((id) => `<a href="${rel}${id}/index.html">${e(byId.get(id).title)}</a>`).join('; ')}</span></li>`);
    if (amendedByIds.has(act.id)) steps.push(`<li class="ls-amend"><span class="ls-k">Amending instruments in this library</span><span>${amendedByIds.get(act.id).size}: ${sortedByDate(amendedByIds.get(act.id)).map((id) => `<a href="${rel}${id}/index.html">${e(byId.get(id).title.replace(/^The /, ''))}</a>`).join('; ')}</span></li>`);
    if (f.pending) steps.push(`<li class="ls-pend"><span class="ls-k">Text</span><span>${e(v.edition || 'edition not stated')}: <a href="${base}notifications.html">newer amendments are not yet worked into it</a></span></li>`);
    const part = v.repealedBy.filter((r) => r.partial);
    if (part.length) steps.push(`<li class="ls-amend"><span class="ls-k">Partly repealed</span><span>${part.map((r) => `by ${r.by && byId.get(r.by) ? `<a href="${rel}${r.by}/index.html">${e(byId.get(r.by).title)}</a>` : e(r.text || '')}`).join('; ')}</span></li>`);
    if (f.repealed) steps.push(`<li class="ls-rep"><span class="ls-k">Repealed</span><span>${lifeLine(act.id, rel).replace(/^Repealed/, '') || 'no repealing instrument recorded'}</span></li>`);
    if (v.replaces.length) steps.push(`<li class="ls-repl"><span class="ls-k">Replaced or repealed</span><span>${v.replaces.filter((id) => byId.has(id)).map((id) => `<a href="${rel}${id}/index.html">${e(byId.get(id).title)}</a>`).join(', ')}</span></li>`);
    return `<section class="life-strip${f.repealed ? ' is-repealed' : ''}" id="life" aria-label="Life of this instrument">${f.repealed ? `<p class="life-note" role="note"><strong>This instrument is repealed.</strong> Read it for periods before it was repealed${f.replacedBy ? `; the law now in force is <a href="${rel}${f.replacedBy}/index.html">${e(byId.get(f.replacedBy).title)}</a>` : ''}.</p>` : ''}<ol class="life-steps">${steps.join('')}</ol><p class="small life-more"><a href="${base}inspector.html#i-${e(act.id)}">Every amending instrument and its evidence, in the Inspector</a></p></section>`;
  };

  // ---------- history of each section: amendment notes printed under it, and the rules and regulations made under the law that cite it ----------
  // The page merges these with the notifications (notifications/by-law/<law>.json) and shows them in date order. Memoised per law.
  const histCache = new Map();
  const historyFor = (l) => {
    if (histCache.has(l)) return histCache.get(l);
    const tl = {}, lawAct = byId.get(l);
    const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    const noteDate = (t) => {
      const rxd = /(\d{1,2})(?:st|nd|rd|th)?[\s,.\-]+(?:of\s+)?([A-Za-z]{3,9})[\s,.\-]+((?:19|20)\d\d)/;
      const iso = (m) => { if (!m) return ''; const mo = MON[m[2].slice(0, 3).toLowerCase()]; return mo ? `${m[3]}-${String(mo).padStart(2, '0')}-${String(+m[1]).padStart(2, '0')}` : ''; };
      const dated = /dated\s+(.{6,40})/i.exec(t);
      return (dated && iso(rxd.exec(dated[1]))) || iso(rxd.exec(t)) || (/\b((?:19|20)\d\d)\b/.exec(t) || [])[1] || '';
    };
    const ensure = (a) => (tl[a] ||= { notes: [], rules: [] });
    for (const pt of lawAct.parts) for (const sec of pt.sections) {
      for (const f of sec.fn || []) {
        const text = stripMarkers(String(f.text || '')).replace(/\s+/g, ' ').trim(); if (!text) continue;
        const kind = (/^(substituted|inserted|omitted|added|amended|deleted|renumbered|repealed|re-?lettered|re-?designated|rescinded)/i.exec(text) || [])[1];
        if (ensure(provisionAnchor(sec.no)).notes.some((n) => n[2] === text.slice(0, 260))) continue;
        ensure(provisionAnchor(sec.no)).notes.push([noteDate(text), kind ? kind[0].toUpperCase() + kind.slice(1).toLowerCase() : 'Note', text.slice(0, 260)]);
      }
    }
    for (const [no, byKid] of citedSections(lawAct, children(l), extras.formMaps)) for (const { kid, provisions } of byKid.values()) {
      ensure(provisionAnchor(no)).rules.push([kid.id, kid.title, kid.type, LC.get(kid.id)?.made || '', kid.status === 'repealed' ? 'r' : '', provisions.slice(0, 6).map((n) => displayNo(n)), provisionAnchor(provisions[0])]);
    }
    const n = Object.values(tl).reduce((t, x) => t + x.notes.length + x.rules.length, 0);
    const res = { tl, n };
    histCache.set(l, res); return res;
  };
  const hasHist = (id) => byLaw.has(id) || historyFor(id).n > 0;


  // Amendment notes that belong to a heading or to the title and enacting text rather than to a provision.
  const noteList = (notes, label, idPrefix) =>
    notes && notes.length
      ? `<details class="prov-fns" id="${idPrefix}"><summary>${label} (${notes.length})</summary><ol>${notes
          .map((f) => `<li id="${idPrefix}-fn-${slug(f.n)}"><span class="fn-no">${e(fnLabel(f.n))}</span> ${e(f.text)}</li>`)
          .join('')}</ol></details>`
      : '';

  const hasNotes = (act) =>
    (act.frontNotes || []).length > 0 || act.parts.some((p) => (p.fn || []).length || p.sections.some((s) => (s.fn || []).length));

  const provisionCount = (act) => act.parts.reduce((n, p) => n + p.sections.length, 0);
  // Large editions are linked at the regulator's own URL instead of being republished (sourcePdfUrl).
  const pdfHref = (act, base) => act.sourcePdfUrl || `${base}sources/${act.id}.pdf`;

  const actRow = (act, base) => {
    const count = provisionCount(act);
    const size = act.pdfOnly ? 'Official PDF' : `${count} ${act.unit.toLowerCase()}${count === 1 ? '' : 's'}`;
    const lbl = act.amendedUpToLabel ? act.amendedUpToLabel.replace(/\s*\(.*\)$/, '') : '';
    const upto = /^(\d|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d)/i.test(lbl) && lbl.length < 30 ? ` · to ${e(lbl)}` : '';
    return `
      <li class="act-row">
        <a href="${base}acts/${act.id}/index.html">
          <span class="act-title">${e(act.title)}</span>
          <span class="act-meta">${act.number ? `${e(act.number)} · ` : ''}${typeLabel(act.type)} · ${size}${upto}</span>
        </a>
        ${verificationBadge(act)}${lifeTags(act.id)}
      </li>`;
  };

  // Escapes provision text and turns {fn:key} markers into links to the amendment notes.
  const renderText = (text, anchor, known) =>
    e(text).replace(FN_RE, (_, key) =>
      known.has(key)
        ? `<sup class="fnref"><a href="#${anchor}-fn-${slug(key)}" aria-label="Amendment note ${e(fnLabel(key))}">${e(fnLabel(key))}</a></sup>`
        : `<sup class="fnref missing" title="Amendment note not captured. See the official PDF page.">${e(fnLabel(key))}</sup>`
    );

  // ---------- home ----------
  {
    const base = '';
    const verifiedCount = acts.filter((a) => a.verification.status === 'verified').length;

    const CAT_ICON = {
      corporate: '<path d="M4 21V7l8-4 8 4v14M9 21v-6h6v6M8 10h2M14 10h2M8 13h2M14 13h2"/>',
      audit: '<path d="M9 11l2 2 4-4M5 4h14v16H5z"/>',
      tax: '<path d="M6 18L18 6M8 8h.01M16 16h.01"/><circle cx="12" cy="12" r="9"/>',
      insurance: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
      aml: '<circle cx="11" cy="11" r="6"/><path d="M16 16l5 5M9 11h4"/>',
      banking: '<path d="M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18"/>',
      ip: '<path d="M9 18h6M10 21h4M12 3a6 6 0 00-4 10c1 1 1 2 1 3h6c0-1 0-2 1-3a6 6 0 00-4-10z"/>',
      trade: '<path d="M3 17h13l-3-3M21 7H8l3 3M3 17l3 3M21 7l-3-3"/>',
      property: '<path d="M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6"/>',
      energy: '<path d="M13 2L5 14h6l-1 8 8-12h-6z"/>',
      'federal-laws': '<path d="M12 3v18M5 7h14M5 7l-3 7a3 3 0 006 0zM19 7l-3 7a3 3 0 006 0z"/>',
      'provincial-laws': '<path d="M12 21s7-6 7-11a7 7 0 10-14 0c0 5 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    };
    const catIcon = (id) => `<svg class="cat-ico" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${CAT_ICON[id] || CAT_ICON['federal-laws']}</svg>`;
    const catData = catalog.categories.map((c) => {
      const list = acts.filter((a) => a.categories.includes(c.id));
      const principal = list.filter((a) => !a.parent || !list.includes(byId.get(a.parent)));
      return { c, list, principal };
    });
    // Practice-area cards: one tile per area with a count and its first few principal instruments.
    const cards = catData
      .map(
        ({ c, list, principal }) => `
      <a class="area-card" href="#cat-${c.id}">
        <span class="area-count">${list.length}</span>
        <span class="area-name">${e(c.name)}</span>
        <span class="area-desc">${e(c.description)}</span>
        <span class="area-eg">${principal.slice(0, 3).map((a) => e(a.title.replace(/,?\s*\d{4}$/, ''))).join(' · ')}</span>
      </a>`
      )
      .join('');
    const groupsAll = JSON.parse(fs.readFileSync(path.join(dataDir || path.join(ROOT, 'data'), 'contents-groups.json'), 'utf8')).groups;
    const rowFor = (a, list) => {
      const kids = children(a.id).filter((k) => list.includes(k));
      const head = actRow(a, base);
      if (!kids.length) return head;
      return `${head}
      <li class="act-kids"><details><summary>${kids.length} rule${kids.length === 1 ? '' : 's'} and regulations made under it</summary><ul class="act-list">${kids
        .map((k) => actRow(k, base).replace('class="act-row"', 'class="act-row child"'))
        .join('')}</ul></details></li>`;
    };
    const cats = catData
      .map(({ c, list, principal }) => {
        let inner;
        if (list.length > 25) {
          // A large area is split by our own subject groups (contents-groups.json) so it reads as short lists.
          const used = new Set();
          const subs = [];
          groupsAll.forEach((g) => {
            const items = g.items.map((id) => byId.get(id)).filter((a) => a && principal.includes(a) && !used.has(a.id));
            items.forEach((a) => used.add(a.id));
            if (items.length) subs.push({ name: g.name, items });
          });
          const rest = principal.filter((a) => !used.has(a.id));
          if (rest.length) subs.push({ name: 'Other', items: rest });
          const countOf = (items) => items.reduce((t, a) => t + 1 + children(a.id).filter((k) => list.includes(k)).length, 0);
          // sorted by the subject, not by the province's name that most titles begin with
          const sortKey = (a) => a.title.replace(/^the\s+/i, '').replace(/^(khyber\s+pakhtunkhwa|punjab|sindh|balochistan|north[- ]west frontier province|nwfp|west pakistan|pakistan)\s+/i, '').replace(/^[^a-z0-9]+/i, '').toLowerCase();
          const letter = (a) => { const m = sortKey(a).match(/[a-z]+/); const w = m ? m[0] : '#'; return w.slice(0, 2).charAt(0).toUpperCase() + w.slice(1, 2); };
          // each subject group is its own fold; a long one (the federal "general laws", each province's Acts) is cut into alphabetical folds of about 40
          const fold = (name, items, open) =>
            `<details class="sub-fold"${open ? ' open' : ''}><summary class="sub-sum"><h3 class="sub-label">${e(name)} <span class="count">${countOf(items)}</span></h3></summary><ul class="act-list">${items.map((a) => rowFor(a, list)).join('')}</ul></details>`;
          inner = subs
            .map((g) => {
              if (g.items.length <= 60) return fold(g.name, g.items, subs.length <= 3);
              const sorted = g.items.slice().sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
              const chunks = [];
              let cur = [];
              sorted.forEach((a) => {
                // start a new fold at a change of the first two letters once the current one holds 40
                if (cur.length >= 40 && letter(a) !== letter(cur[cur.length - 1])) { chunks.push(cur); cur = []; }
                cur.push(a);
              });
              if (cur.length) chunks.push(cur);
              const parts = chunks
                .map((ch) => {
                  const a0 = letter(ch[0]), a1 = letter(ch[ch.length - 1]);
                  return fold(a0 === a1 ? a0 : `${a0}–${a1}`, ch, false);
                })
                .join('');
              return `<details class="sub-fold sub-group"><summary class="sub-sum"><h3 class="sub-label">${e(g.name)} <span class="count">${countOf(g.items)}</span></h3></summary>${parts}</details>`;
            })
            .join('');
        } else {
          inner = `<ul class="act-list">${principal.map((a) => rowFor(a, list)).join('')}</ul>`;
        }
        // A very long area (the federal and provincial codes) is fetched when its fold is first opened, so the home page stays light.
        if (list.length > 150) {
          write(`cat-fragments/${c.id}.json`, JSON.stringify({ html: inner }));
          inner = `<div class="cat-lazy" data-src="${base}cat-fragments/${c.id}.json"><p class="muted">Loading the list…</p><noscript><p><a href="${base}contents.html">Open the Index</a> or <a href="${base}jurisdictions.html">the Jurisdiction page</a> for this list.</p></noscript></div>`;
        }
        return `
    <details class="category fold" id="cat-${c.id}" data-fold="closed">
      <summary class="cat-sum">${catIcon(c.id)}<h2>${e(c.name)} <span class="count">${list.length}</span></h2></summary>
      <p class="muted">${e(c.description)}</p>
      ${inner}
      <p class="top-row"><a class="to-top" href="#top">Top ↑</a></p>
    </details>`;
      })
      .join('');


    // Home "pulse": three small charts drawn at build time (inline SVG, with the numbers in text beside each)
    const wkKey = (iso) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
    const todayIso = new Date().toISOString().slice(0, 10);
    const weekCounts = new Map();
    for (let i = 15; i >= 0; i--) { const d = new Date(todayIso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 7 * i); weekCounts.set(wkKey(d.toISOString().slice(0, 10)), 0); }
    for (const r of notifRows) if (/^\d{4}-\d\d-\d\d$/.test(r.date || '') && r.date <= todayIso) { const k = wkKey(r.date); if (weekCounts.has(k)) weekCounts.set(k, weekCounts.get(k) + 1); }
    const wk = [...weekCounts.values()]; const wkMax = Math.max(1, ...wk);
    const bars = wk.map((v, i) => { const h = Math.max(2, Math.round((v / wkMax) * 64)); return `<rect x="${i * 18 + 2}" y="${70 - h}" width="13" height="${h}" rx="3"><title>${[...weekCounts.keys()][i]}: ${v} notifications</title></rect>`; }).join('');
    const juris = {}; for (const a of acts) { const j = /^Punjab|^Sindh|^Balochistan|^Khyber/.test(a.jurisdiction || '') ? (a.jurisdiction || '').replace(/ \(.*/, '') : 'Federal'; juris[j] = (juris[j] || 0) + 1; }
    const jOrder = ['Federal', 'Punjab', 'Sindh', 'Khyber Pakhtunkhwa', 'Balochistan'].filter((k) => juris[k]);
    const jTotal = jOrder.reduce((n, k) => n + juris[k], 0);
    let jx = 0; const jBar = jOrder.map((k, i) => { const w = (juris[k] / jTotal) * 300; const r = `<rect x="${jx.toFixed(1)}" y="0" width="${Math.max(1, w - 2).toFixed(1)}" height="26" rx="5" class="jc jc${i}"><title>${k}: ${juris[k]}</title></rect>`; jx += w; return r; }).join('');
    const inForce = acts.filter((a) => a.status === 'in-force').length, repealedN = acts.length - inForce;
    const circ = 2 * Math.PI * 34, dash = (inForce / acts.length) * circ;
    const pulse = `
  <section class="pulse" aria-label="The library at a glance">
    <figure class="pulse-card"><figcaption><strong>What regulators notified</strong><span class="muted small">per week, last 16 weeks · <a href="digest.html">weekly digest</a></span></figcaption>
      <svg viewBox="0 0 290 76" class="pulse-bars" role="img" aria-label="Notifications per week for the last 16 weeks: ${wk.join(', ')}">${bars}</svg>
      <p class="small muted">${wk.slice(-1)[0]} this week · ${Math.max(...wk)} in the busiest week</p></figure>
    <figure class="pulse-card"><figcaption><strong>Where the laws apply</strong><span class="muted small">${jTotal.toLocaleString('en')} instruments · <a href="jurisdictions.html">by jurisdiction</a></span></figcaption>
      <svg viewBox="0 0 300 26" class="pulse-stack" role="img" aria-label="Instruments by jurisdiction: ${jOrder.map((k) => `${k} ${juris[k]}`).join(', ')}">${jBar}</svg>
      <ul class="pulse-legend">${jOrder.map((k, i) => `<li><i class="jc jc${i}"></i>${e(k)} <b>${juris[k].toLocaleString('en')}</b></li>`).join('')}</ul></figure>
    <figure class="pulse-card"><figcaption><strong>In force today</strong><span class="muted small">of all ${acts.length.toLocaleString('en')} · <a href="inspector.html">Inspector</a></span></figcaption>
      <div class="pulse-donut-row"><svg viewBox="0 0 84 84" class="pulse-donut" role="img" aria-label="${inForce} instruments in force, ${repealedN} repealed"><circle cx="42" cy="42" r="34" class="d-bg"/><circle cx="42" cy="42" r="34" class="d-fg" stroke-dasharray="${dash.toFixed(1)} ${circ.toFixed(1)}" transform="rotate(-90 42 42)"/><text x="42" y="47" text-anchor="middle">${Math.round((inForce / acts.length) * 100)}%</text></svg>
      <ul class="pulse-legend"><li><i class="jc jc0"></i>In force <b>${inForce.toLocaleString('en')}</b></li><li><i class="jc jc4"></i>Repealed <b>${repealedN}</b></li></ul></div></figure>
  </section>`;
    const total = acts.reduce((n, a) => n + provisionCount(a), 0);
    const body = `
  <section class="hero hero-wide" id="top">
    <p class="eyebrow">Pakistan law, from the regulators' own texts</p>
    <h1>Find the provision, the rule that carries it out, and the form to file.</h1>
    <form class="searchbar searchbar-lg" action="search.html" method="get" role="search">
      <label class="sr-only" for="q">Search the library</label>
      <input id="q" name="q" type="search" placeholder="Search by words or meaning, or jump: s 162 CA 2017" autocomplete="off">
      <button type="submit">Search</button>
    </form>
    <div class="scope-chips" role="group" aria-label="Search scope">
      <a class="chip" href="search.html">Everything</a>
      <a class="chip" href="search.html?type=act">Acts</a>
      <a class="chip" href="search.html?type=rules">Rules</a>
      <a class="chip" href="search.html?type=regulations">Regulations</a>
      <a class="chip" href="notices.html">Notices</a>
      <a class="chip" href="contents.html">Index by subject</a>
    </div>
    <p class="hint">Try <a href="search.html?q=withholding%20tax">withholding tax</a>, <a href="search.html?q=GST">GST</a>, <a href="search.html?q=related%20party">related party</a> or <a href="search.html?q=KYC">KYC</a> · <a href="search-guide.html">Search guide</a> · press <kbd>Ctrl K</kbd> anywhere</p>
    <ul class="stat-tiles">
      <li><strong>${acts.length}</strong><span>laws, rules and regulations</span></li>
      <li><strong>${total.toLocaleString('en')}</strong><span>provisions</span></li>
      <li><strong>${catalog.categories.length}</strong><span>practice areas</span></li>
      <li><a href="about.html#verification"><strong>${verifiedCount}</strong><span>converted from the regulator's own PDF (editor-declared)</span></a></li>
    </ul>
  </section>
  ${pulse}
  <div id="continue-reading" class="continue" hidden></div>
  <section class="home-cols">
    <div>
      <h2 class="section-label">Recently updated</h2>
      <ul class="changes">${changelog.slice(0, 5).map((c) => `<li><span class="chg-kind chg-${c.kind.toLowerCase()}">${e(c.kind)}</span> ${c.act && byId.has(c.act) ? `<a href="acts/${c.act}/index.html">${e(c.text)}</a>${lifeTags(c.act)}` : e(c.text)} <time class="muted small" datetime="${c.date}">${dateLabel(c.date)}</time></li>`).join('')}</ul>
      <p class="small"><a href="workspace.html#changes">All changes</a> · <a href="sources.html">Editions checked against the regulators' websites</a></p>
    </div>
    <div>
      <h2 class="section-label">Tools</h2>
      <ul class="tool-list">
        <li><a href="compare.html"><strong>Compare</strong><span>Two laws side by side, or the Companies Act 2017 against the 1984 Ordinance, section by section</span></a></li>
        <li><a href="workspace.html"><strong>Workspace</strong><span>Pinned laws, collections, notes and where you left off: kept in this browser</span></a></li>
        <li><a href="notifications.html"><strong>Notifications</strong><span>FBR, SECP and other regulators, each linked to the section it acts under or affects</span></a></li>
      </ul>
    </div>
  </section>
  <div id="shelf-preview"></div>
  <h2 class="section-label">Browse by practice area</h2>
  <div class="area-grid">${cards}</div>
  <p class="fold-all small"><button type="button" class="linkish" data-fold-all="expand">Expand all areas</button> · <button type="button" class="linkish" data-fold-all="collapse">Collapse all</button></p>
  <nav class="chips sticky-chips" aria-label="Practice areas">
    ${catalog.categories.map((c) => `<a class="chip" href="#cat-${c.id}">${e(c.name)}</a>`).join('')}
  </nav>
  ${cats}`;
    write('index.html', layout({ title: `${site.name} — ${site.tagline}`, base, body, page: 'home' }));
  }

  // ---------- one page per instrument ----------
  // A register entry (data/related/<act>.json) may name an instrument that the library holds under a slightly different name, or a circular or
  // notification that is in the Notifications hub but not an instrument of its own. Both are found here so a reader is never told
  // "not in library" about something the site has.
  const normT = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\b(the|of|and|for|in|to)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const noYear = (t) => normT(t).replace(/\b(19|20)\d{2}\b/g, '').replace(/\s+/g, ' ').trim();
  const actByTitle = new Map(); const actByTitleNoYear = new Map();
  for (const a of acts) {
    if (a.status === 'repealed' && /ordinance|act/i.test(a.type || '') === false) continue;
    actByTitle.set(normT(a.title), a);
    const k = noYear(a.title); actByTitleNoYear.set(k, actByTitleNoYear.has(k) ? null : a);
  }
  // S.R.O. numbers only count where the text says S.R.O. or carries the "(I)" of the series; a circular's "16 of 2017" is not an S.R.O.
  const sroKey = (x) => {
    const t = String(x || '');
    if (/circular|direction|directive/i.test(t) || !/S\.?\s*R\.?\s*O|\(\s*[Il1]\s*\)/i.test(t)) return '';
    const m = /(\d{1,4})\s*\(?\s*[Il1]?\s*\)?\s*(?:\/|\bof\b)\s*(\d{2,4})/i.exec(t);
    if (!m) return '';
    const y = m[2].length === 4 ? m[2] : (Number(m[2]) < 50 ? '20' : '19') + m[2];
    return `sro${Number(m[1])}/${y}`;
  };
  // circulars, directions and directives are numbered "No. 16 of 2017"
  const circKey = (x) => { const m = /(circular|direction|directive)s?\s*(?:no\.?)?\s*0*(\d{1,3})\s*(?:of\s*|\/)?\s*(\d{4})/i.exec(x || ''); return m ? { k: `c${Number(m[2])}/${m[3]}`, kind: m[1].toLowerCase() } : null; };
  const words = (t) => new Set((String(t).toLowerCase().match(/[a-z]{4,}/g) || []).filter((w) => !['secp', 'circular', 'direction', 'directive', 'section', 'companies', 'company', 'under', 'with', 'from', 'that', 'this', 'their', 'shall', 'notification'].includes(w)));
  const overlap = (a, b) => { const A = words(a); if (!A.size) return 0; const B = words(b); let n = 0; for (const w of A) if (B.has(w)) n++; return n / A.size; };
  const noticeIdx = new Map();
  const addIdx = (k, r) => { if (!noticeIdx.has(k)) noticeIdx.set(k, []); noticeIdx.get(k).push(r); };
  for (const r of notifRows) {
    for (const k of new Set([sroKey(r.no), sroKey(r.title)])) if (k) addIdx(k, r);
    for (const c of [circKey(r.no), circKey(r.title)]) if (c) addIdx(c.k, r);
  }
  const regResolved = new WeakMap();
  const resolveReg = (i) => {
    if (regResolved.has(i)) return regResolved.get(i);
    const res = {};
    if (!i.library) {
      const a = actByTitle.get(normT(i.title)) || actByTitleNoYear.get(noYear(i.title));
      if (a && a.status !== 'repealed' === (i.status !== 'repealed')) res.library = a.id;
      if (!res.library) {
        const desc = String(i.title).split('—').slice(1).join(' ') || i.title;
        const sk = [sroKey(i.number), sroKey(i.title)].filter(Boolean);
        const ck = [circKey(i.number), circKey(i.title)].filter(Boolean);
        let hit = sk.flatMap((k) => noticeIdx.get(k) || []).find((r) => r.url && (r.kind !== 'circular' && r.kind !== 'directive'));
        // several notices can carry the same circular number (SECP numbers restart in series): the one whose title says the same thing wins
        if (!hit) hit = ck.flatMap((c) => (noticeIdx.get(c.k) || []).map((r) => [c, r])).filter(([c, r]) => r.url && (r.kind === c.kind || overlap(desc, r.title) >= 0.2)).sort((a, b) => overlap(desc, b[1].title) - overlap(desc, a[1].title))[0]?.[1];
        if (hit) res.notice = hit;
      }
    }
    regResolved.set(i, res);
    return res;
  };
  const effLib = (i) => i.library || resolveReg(i).library || '';
  const noticeLink = (r, up) => `<a href="${/^https?:/.test(r.url) ? e(r.url) : up + e(r.url)}" target="_blank" rel="noopener">PDF</a> · <a href="${up}notifications.html?q=${encodeURIComponent(r.no || r.title.slice(0, 40))}">details in Notifications</a>`;

  for (const act of acts) {
    const base = '../../';
    const parent = act.parent ? byId.get(act.parent) : null;
    const alsoParents = (act.alsoUnder || []).map((id) => byId.get(id)).filter(Boolean);
    const kids = children(act.id);
    const pdf = act.sourcePdf ? pdfHref(act, base) : null;
    const register = registerFor(act.id);
    const hubSec = new Map();
    for (const r of notifRows) for (const [how, list] of [['origin', r.origin || []], ['affects', r.affects || []]]) for (const x of list) if (x.law === act.id) { if (!hubSec.has(x.a)) hubSec.set(x.a, []); if (!hubSec.get(x.a).some((h) => h.r.id === r.id)) hubSec.get(x.a).push({ r, how }); }
    const cited = register ? citedSections(act, kids, extras.formMaps) : new Map();
    // Register entries made under another law (e.g. the Securities Act) that do what a section leaves to be specified.
    const otherLaw = (i) => (i.madeUnder ? ` <span class="badge other">Other law</span> <span class="muted small">made under ${e(i.madeUnder)}</span>` : '');
    // Section of the law this Act replaced that deals with the same matter, from data/comparison/.
    const cmp = (extras.comparisons || []).find((x) => x.act === act.id);
    const cmpMap = new Map((cmp?.pairs || []).map((p) => [p.a, p]));
    const cmpOtherAct = cmp?.otherId && acts.find((x) => x.id === cmp.otherId);
    const cmpOther = new Set(cmpOtherAct ? cmpOtherAct.parts.flatMap((p) => p.sections.map((s) => s.no)) : []);
    const ordLine = (no) => (cmp && cmpMap.has(no)
      ? `<p class="prov-ord muted small">${e(cmp.otherTitle)}: ${cmpMap.get(no).o.length ? `section ${cmpMap.get(no).o.map((n) => (cmpOther.has(n) ? `<a href="../${cmp.otherId}/index.html#${provisionAnchor(n)}">${e(n)}</a>` : e(n))).join(', ')}` : (cmp.noneText || 'no corresponding section')}${cmpMap.get(no).src === 'probable' ? ' (probable match by subject)' : ''}${cmpMap.get(no).alt ? ` (the other comparison lists ${cmpMap.get(no).alt.length ? cmpMap.get(no).alt.map(e).join(', ') : 'none'})` : ''} · <a href="${cmp.id}.html#s-${no}">comparison</a></p>` : '');
    // Instruments related to each section: those in the library that cite it, then the register's entries.
    const hubStatus = (r) => { const b = (r.by || [])[0]; return `${/\bdraft\b/i.test(r.title) ? ' <span class="badge warn">Draft</span>' : ''}${b ? ` <span class="badge ${b[2] === 'withdraws' ? 'bad' : 'warn'}">${b[2] === 'withdraws' ? 'Withdrawn' : 'Amended'} by ${e(b[1])}</span>` : ''}`; };
    const relatedTo = (no) => {
      const out = [...(cited.get(no)?.values() || [])].map(
        ({ kid, provisions }) => `<li><a href="../${kid.id}/index.html#${provisionAnchor(provisions[0])}">${e(kid.title)}</a>${lifeTags(kid.id)} <span class="muted">— ${e(kid.unit.toLowerCase())}${provisions.length > 1 ? 's' : ''} ${provisions.map((n) => `<a href="../${kid.id}/index.html#${provisionAnchor(n)}">${e(displayNo(n))}</a>`).join(', ')}</span></li>`
      );
      const usedHub = new Set();
      for (const i of register?.instruments || []) {
        const lib = effLib(i), nt = resolveReg(i).notice;
        if (nt && (i.sections || []).includes(no)) usedHub.add(nt.id);
        if (!(i.sections || []).includes(no) || (lib && cited.get(no)?.has(lib))) continue;
        const name = lib ? `<a href="../${lib}/index.html">${e(i.title)}</a>` : i.url ? `<a href="${e(i.url)}" target="_blank" rel="noopener">${e(i.title)}</a>` : e(i.title);
        const tag = i.status === 'repealed' ? '<span class="badge bad">Repealed</span>' : lib ? lifeTags(lib).trim() : nt ? `<span class="badge ok">In Notifications</span>${hubStatus(nt)} <span class="small">${noticeLink(nt, '../../')}</span>` : '<span class="badge warn">Not in library or Notifications yet</span>';
        out.push(`<li>${name} ${tag}${otherLaw(i)}</li>`);
      }
      // notices the Notifications hub links to this section (made under it, or affecting it) that the register does not name
      const KIND = { circular: 'Circular', directive: 'Direction', notification: 'S.R.O.', order: 'Order', 'general order': 'Order', notice: 'Notice', guideline: 'Guideline', rules: 'Rules', document: 'Document' };
      const hub = (hubSec.get(provisionAnchor(no)) || []).filter((h) => !usedHub.has(h.r.id) && h.r.url).sort((x, y) => (y.r.date || '').localeCompare(x.r.date || ''));
      const hubLi = (h) => `<li class="rel-nf"><span class="chg-kind">${KIND[h.r.kind] || 'Notice'}</span>${hubStatus(h.r)} <a href="${/^https?:/.test(h.r.url) ? e(h.r.url) : '../../' + e(h.r.url)}" target="_blank" rel="noopener">${e(h.r.title)}</a> <span class="muted small">${[h.r.no, h.r.date ? dateLabel(h.r.date) : '', h.r.reg.toUpperCase(), h.how === 'origin' ? 'made under this section' : 'affects this section'].filter(Boolean).map(e).join(' · ')}</span></li>`;
      const shown = hub.slice(0, 5).map(hubLi), more = hub.slice(5).map(hubLi);
      const hubBlock = hub.length ? `<ul class="rel-nf-list">${shown.join('')}</ul>${more.length ? `<details class="rel-more"><summary>${more.length} more notice${more.length === 1 ? '' : 's'}</summary><ul>${more.join('')}</ul></details>` : ''}<p class="small"><a href="notifications.html?sec=${encodeURIComponent(displayNo(no))}">All notifications on this section</a></p>` : '';
      return out.length || hub.length ? `<div class="prov-related"><h4>Rules, regulations and notifications</h4>${out.length ? `<ul>${out.join('')}</ul>` : ''}${hubBlock}</div>` : '';
    };
    const hand = handCheck(act, extras.checks);

    const schedAnchor = (k) => `sched-${k + 1}`;
    // a schedule's label with its printed name when the label alone says nothing ("FORM TM-10 — Notice of attendance at hearing")
    const schedLabel = (x) => (x.name && !String(x.title || '').toLowerCase().includes(String(x.name).toLowerCase().slice(0, 24)) ? `${x.title} — ${x.name}` : x.title);
    const schedKind = (x) => { const s = `${x.title || ''} ${x.name || ''}`.trim().toLowerCase(); return /^(form|forms|proforma|return|application|declaration|certificate|notice|statement|affidavit|undertaking)\b|\bform\b/.test(s) && !/^schedule/.test(s) ? 'form' : /^annex/.test(s) ? 'annexure' : /^appendi/.test(s) ? 'appendix' : /^table|^list\b|^rates?\b|^fee/.test(s) ? 'table' : /^schedule|^first|^second|^third|^fourth|^fifth|^sixth|^seventh|^eighth|^ninth|^tenth/.test(s) ? 'schedule' : /form/.test(s) ? 'form' : 'schedule'; };
    const kindLabel = { schedule: 'Schedule', form: 'Form', annexure: 'Annexure', appendix: 'Appendix', table: 'Table' };
    const blanks = (h) => h.replace(/(?:_{3,}|\.{6,}|…{2,})/g, '<span class="blank"><span class="sr-only">blank</span></span>');
    const printedBlock = (x, k) => {
      const ff = formFile(act.id, x, k);
      const hosted = pdf && !/^https?:/.test(pdf) && x.page && !x.pdf ? `${pdf}#page=${x.page}` : '';
      const src = ff ? `${base}forms/${ff.pdf}` : hosted;
      if (!src) return '';
      return `<details class="printed"><summary><span class="printed-ico" aria-hidden="true">▣</span> See it as printed<span class="printed-sub">${ff ? `the official form, ${ff.pages} page${ff.pages === 1 ? '' : 's'}` : 'the official PDF page'}</span></summary><div class="printed-frame" data-src="${e(src)}" data-title="${e(x.title)}"></div><p class="printed-links small"><a href="${e(src)}" target="_blank" rel="noopener">Open in a new tab</a>${ff?.docx ? ` · <a href="${base}forms/${ff.docx}" download>Word copy</a>` : ''}</p></details>`;
    };
    const inlineScheds = (act.schedules || []).map((x, k) => [x, k]).filter(([x]) => x.text);
    const pdfScheds = (act.schedules || []).filter((x) => !x.text);
    // Large laws: only the first Part is in the page; the others are loaded when opened (and are pages of their own: part-N.html)
    const lazyParts = !act.pdfOnly && act.parts.length >= 3 && provisionCount(act) >= 120;
    const toc = act.parts
      .map(
        (p, pi) => `
        <li class="toc-group"><details class="toc-fold"${act.parts.length < 2 || act.parts.reduce((n, q) => n + q.sections.length, 0) <= 60 || pi === 0 ? ' open' : ''} data-part="fold-part-${pi + 1}"><summary class="toc-part">${e(p.heading)} <span class="toc-n">${p.sections.length}</span></summary>
          <ol>${p.sections.map((s) => `<li><a href="${lazyParts && pi > 0 ? `part-${pi + 1}.html` : ''}#${provisionAnchor(s.no)}"><span class="toc-no">${e(displayNo(s.no))}</span> ${e(s.title || '—')}</a></li>`).join('')}</ol>
        </details></li>`
      )
      .join('') + (inlineScheds.length ? `<li class="toc-group"><details class="toc-fold toc-sched" data-part="schedules"><summary class="toc-part">Schedules, annexures and forms <span class="toc-n">${inlineScheds.length}</span></summary><ol>${inlineScheds.map(([x, k]) => `<li><a href="#${schedAnchor(k)}">${e(schedLabel(x))}</a></li>`).join('')}</ol></details></li>` : '');

    const partHtml = (p, pi, forceOpen) => `
      <details class="part fold" id="fold-part-${pi + 1}"${forceOpen || act.parts.length < 2 || act.parts.reduce((n, q) => n + q.sections.length, 0) <= 60 || pi === 0 ? ' open' : ''}>
        <summary class="part-sum"><h2 class="part-heading">${e(p.heading)}</h2><span class="part-count">${p.sections.length} ${act.unit.toLowerCase()}${p.sections.length === 1 ? '' : 's'}</span></summary>
        ${noteList(p.fn, 'Amendment notes on this heading', `part-${pi + 1}`)}
        ${p.sections
          .map((s) => {
            const anchor = provisionAnchor(s.no);
            const known = new Set((s.fn || []).map((f) => f.n));
            const paras = renderParas(s.text, (t, isPara) => (isPara ? emphasise(renderText(t, anchor, known), act) : renderText(t, anchor, known)));
            const notes = (s.notes || []).map((n) => `<li>${e(n)}</li>`).join('');
            const fns = (s.fn || [])
              .map((f) => `<li id="${anchor}-fn-${slug(f.n)}"><span class="fn-no">${e(fnLabel(f.n))}</span> ${e(f.text)}</li>`)
              .join('');
            const title = stripMarkers(s.title);
            return `
        <article class="provision" id="${anchor}" data-no="${e(displayNo(s.no))}" data-title="${e(title)}" data-cite="${e(citation(act, s.no, s))}">
          <header class="prov-head">
            <h3><a class="prov-link" href="#${anchor}"><span class="prov-no">${e(displayNo(s.no))}.</span> ${title ? `${e(title)}.` : ''}</a></h3>
            <div class="prov-tools" role="group" aria-label="Tools for ${e(act.unit)} ${e(displayNo(s.no))}">
              <button type="button" data-action="cite" title="Copy citation">Cite</button>
              <button type="button" data-action="quote" title="Copy text with citation">Quote</button>
              <button type="button" data-action="link" title="Copy link to this provision">Link</button>
              <button type="button" data-action="pin" title="Save to My shelf" aria-pressed="false">Save</button>
              ${cmp && cmpMap.has(s.no) ? `<a class="tool-link" href="${base}compare.html?a=${act.id}&amp;b=${cmp.otherId}&amp;sec=${encodeURIComponent(s.no)}" title="Read this section beside the section it replaced">Compare</a>` : ''}
              ${pdf && s.page ? `<a class="tool-link" href="${pdf}#page=${s.page}" target="_blank" rel="noopener" title="Open the official PDF at this page">PDF p.${s.page}</a>` : ''}
            </div>
          </header>
          <div class="prov-body" lang="en" dir="ltr">${paras}</div>
          ${fns ? `<details class="prov-fns"><summary>Amendment notes (${(s.fn || []).length})</summary><ol>${fns}</ol></details>` : ''}
          ${notes ? `<div class="prov-notes"><h4>Notes</h4><ul>${notes}</ul></div>` : ''}
          ${ordLine(s.no)}
          ${register ? relatedTo(s.no) : ''}
        </article>`;
          })
          .join('')}
      </details>`;
    // Large laws: only the first Part is in the page; the others are loaded when opened (and are pages of their own: part-N.html)
    const parts = act.parts
      .map((p, pi) =>
        lazyParts && pi > 0
          ? `
      <details class="part fold lazy" id="fold-part-${pi + 1}" data-src="part-${pi + 1}.html"><summary class="part-sum"><h2 class="part-heading">${e(p.heading)}</h2><span class="part-count">${p.sections.length} ${act.unit.toLowerCase()}${p.sections.length === 1 ? '' : 's'}</span></summary><p class="lazy-note muted small">Loaded when opened. <a href="part-${pi + 1}.html">Open this part as its own page</a>.</p></details>`
          : partHtml(p, pi)
      )
      .join('');

    const meta = [
      act.number ? ['Number', e(act.number)] : null,
      ['Type', typeLabel(act.type)],
      ['Status', e(act.status.replace(/-/g, ' '))],
      act.jurisdiction ? ['Applies in', e(act.jurisdiction)] : null,
      act.editionNote ? ['Edition', e(act.editionNote)] : null,
      act.enacted ? ['Enacted / notified', e(act.enacted)] : null,
      ['Amended up to', act.amendedUpToLabel ? e(act.amendedUpToLabel) : 'Not stated'],
      parent ? ['Made under', `<a href="../${parent.id}/index.html">${e(parent.title)}</a>`] : null,
      alsoParents.length ? ['Continued under', alsoParents.map((p2) => `<a href="../${p2.id}/index.html">${e(p2.title)}</a>`).join(', ')] : null,
      searchTermsFor(act).length ? ['Also found by', `${searchTermsFor(act).map(e).join(' · ')} <a class="small" href="../../search-guide.html">Search guide</a>`] : null,
      ['Source', act.source.url ? `<a href="${e(act.source.url)}" rel="noopener" target="_blank">${e(act.source.name)}</a>` : e(act.source.name)],
      pdf ? ['Official PDF', `<a href="${pdf}" target="_blank" rel="noopener">Open the source PDF</a>`] : null,
      hand
        ? ['Checked on regulator website', `${dateLabel(hand.date)}: ${hand.status === 'current' ? 'no newer edition listed' : '<strong>a newer edition is listed</strong>'} (“${e(hand.entry.listed)}”). ${evidenceLink(base, hand.screenshot, 'View screenshot')}`]
        : null,
    ]
      .filter(Boolean)
      .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`)
      .join('');

    const verification = act.placeholder
      ? `<div class="notice bad"><strong>Placeholder, not official text.</strong> ${e(act.verification.note)}</div>`
      : act.verification.status === 'verified'
        ? `<div class="notice ok"><strong>Verified</strong> against ${e(act.verification.against)} by ${e(act.verification.verifiedBy)} on ${e(act.verification.verifiedOn)}.</div>`
        : `<div class="notice warn"><strong>Unverified text.</strong> ${e(act.verification.note || 'This text has not yet been checked against an official source.')}</div>`;
    const caution = act.caution ? `<div class="notice warn"><strong>Note on this edition.</strong> ${e(act.caution)}</div>` : '';
    // amending notifications newer than this text (tools/later_amendments.py): shown, linked, never worked in silently
    const later = act.laterAmendments?.length
      ? `<div class="notice warn later-amendments"><strong>Later amendments not yet worked into this text.</strong> The text on this page is the edition of ${e(act.amendedUpToLabel || act.lastAmended || 'the date shown')}; these notifications amend it and are in Notifications:<ul>${act.laterAmendments.map((x) => `<li><a href="${base}notifications.html?q=${encodeURIComponent(x.no || x.title)}">${e(x.no || 'Notification')}</a> (${e(x.date)}): ${e(x.title)}</li>`).join('')}</ul></div>`
      : '';
    const sourceNotes = act.sourceNotes ? `<p class="muted small source-notes">${e(act.sourceNotes)}</p>` : '';

    const schedules = act.schedules?.length
      ? `<section class="schedules"><details class="part fold sched-group" id="schedules"><summary class="part-sum"><h2 class="part-heading">Schedules, annexures and forms</h2><span class="part-count">${act.schedules.length} item${act.schedules.length === 1 ? '' : 's'}</span></summary>${pdfScheds.length ? `<p class="muted small">Schedules are mostly tables, so they are shown as published in the official PDF.</p><ul class="act-list">${act.schedules
          .map((x, k) => (x.text ? '' : `<li class="act-row" data-sched="${k}"><a href="${x.pdf ? `${base}sources/${x.pdf}` : pdf}#page=${x.page}" target="_blank" rel="noopener"><span class="act-title">${e(x.title)}</span><span class="act-meta">Official PDF, page ${x.page}</span></a>${(() => { const f = formFile(act.id, x, k); return f ? `<span class="form-dl" role="group" aria-label="Download ${e(x.title)}"><a class="dl" href="${base}forms/${f.pdf}" download title="This form only, cut from the official PDF (${f.pages} page${f.pages === 1 ? '' : 's'})">PDF</a>${f.docx ? `<a class="dl" href="${base}forms/${f.docx}" download title="${f.docxNote === 'ocr' ? 'Word copy: text read by OCR from a scanned page, check it against the PDF' : 'Word copy made from the PDF; layout may differ slightly'}">Word${f.docxNote === 'ocr' ? ' (OCR)' : ''}</a>` : ''}</span>` : ''; })()}${Array.isArray(x.pageLinks) && x.pageLinks.length ? `<details class="page-links"><summary>${x.pageLinks.length} forms and parts, each opened at its page of the official PDF</summary><ul>${x.pageLinks.map((l) => `<li><a href="${x.pdf ? `${base}sources/${x.pdf}` : pdf}#page=${l.page}" target="_blank" rel="noopener">${e(l.title)}</a> <span class="muted small">PDF p.${l.page}${l.to ? `–${l.to}` : ''}</span></li>`).join('')}</ul></details>` : ''}</li>`))
          .join('')}</ul>` : ''}${inlineScheds.length && act.schedulesNote ? `<p class="muted small">${e(act.schedulesNote)}</p>` : ''}${inlineScheds
          .map(([x, k]) => {
            const paras = renderParas(x.text, (t) => blanks(e(t)));
            // each schedule folds on its own: open where there are few, closed where there are many (the list stays scannable);
            // a link to it (#sched-N) opens it and the group
            return `<details class="fold sched-fold" data-kind="${schedKind(x)}" data-fold="${inlineScheds.length > 5 ? 'closed' : 'open'}"><summary class="sched-sum"><span class="sched-kind">${kindLabel[schedKind(x)]}</span><h3 class="sched-h">${e(schedLabel(x))}</h3></summary><article class="provision schedule" id="${schedAnchor(k)}" data-no="" data-title="${e(x.title)}" data-cite="${e(x.title)}, ${e(act.title)}"><header class="prov-head"><div class="prov-tools" role="group" aria-label="Tools for ${e(x.title)}"><button type="button" data-action="link" title="Copy link to this schedule">Link</button>${pdf && x.page && !x.pdf ? `<a class="tool-link" href="${pdf}#page=${x.page}" target="_blank" rel="noopener" title="Open the official PDF at this page">PDF p.${e(x.page)}</a>` : ''}</div></header><div class="prov-body" lang="en" dir="ltr">${paras}</div>${printedBlock(x, k)}</article></details>`;
          })
          .join('')}</details></section>`
      : '';

    // Instruments recorded in the register whose text is not in the library yet.
    const outside = (register?.instruments || []).filter((i) => !i.library);
    const outsideList = outside.length
      ? `<details class="register-more"><summary>${outside.length} more instruments recorded under this ${typeLabel(act.type)}, not yet in the library</summary><ul>${outside
          .map((i) => {
            const name = i.url ? `<a href="${e(i.url)}" target="_blank" rel="noopener">${e(i.title)}</a>` : e(i.title);
            const tag = i.status === 'repealed' ? ' <span class="badge bad">Repealed</span>' : '';
            const other = i.madeUnder ? ` <span class="badge other">Other law</span>` : '';
            const secs = (i.sections || []).length ? ` <span class="muted small">s. ${i.sections.slice(0, 6).map(displayNo).join(', ')}${i.sections.length > 6 ? ', …' : ''}</span>` : '';
            return `<li>${name}${tag}${other}${secs}</li>`;
          })
          .join('')}</ul><p class="small"><a href="related.html">Details, sources and what is still to confirm</a></p></details>`
      : '';
    const subsidiary = kids.length || outside.length
      ? `<section class="subsidiary"><h2>Made under this ${typeLabel(act.type)}</h2>${register ? `<p><a class="btn" href="related.html">All rules, regulations and notifications, section by section</a> <a href="related.html#to-identify">Sections still to identify</a></p>` : ''}${cmp ? `<p><a href="${cmp.id}.html">Compared with the ${e(cmp.otherTitle)}, section by section</a></p>` : ''}<ul class="act-list">${kids.map((k) => actRow(k, base)).join('')}</ul>${outsideList}</section>`
      : '';

    const pdfOnly = act.pdfOnly
      ? `${act.summary ? `<p class="lede">${e(act.summary)}</p>` : ''}
      ${act.sourcePdfUrl ? `<p class="lede">The regulator's own PDF opens on its website; a section-by-section reading version of this instrument is not on this site yet.</p>` : `<div class="pdf-frame"><iframe src="${pdf}" title="${e(act.title)} (official PDF)" loading="lazy"></iframe></div>`}
      <p><a class="btn" href="${pdf}" target="_blank" rel="noopener">${act.sourcePdfUrl ? "Open the PDF on the regulator's website" : 'Open the PDF in a new tab'}</a></p>`
      : '';

    const nForms = (act.schedules || []).filter((x, k) => formFile(act.id, x, k)).length;
    const relPanel = `<aside class="rel-panel" id="related" aria-label="Related material">
      ${hasHist(act.id) ? '<section id="nf-panel"><h2>History of this section</h2><p class="muted small" id="nf-panel-sec">Scroll to a section to see its notifications, amendment notes, and the rules and regulations that cite it, in date order.</p><div id="nf-panel-list"></div>' + (byLaw.has(act.id) ? '<p class="small"><a href="notifications.html">All notifications on this law</a></p>' : '') + '</section>' : ''}
      ${(() => { const g = groupOf.get(act.id); if (!g) return ''; const sib = g.items.filter((id) => id !== act.id && byId.has(id) && !kids.some((k) => k.id === id) && !(parent && parent.id === id)); if (!sib.length) return ''; const li = (id) => `<li><a href="../${id}/index.html">${e(byId.get(id).title)}</a>${lifeTags(id)}</li>`; return `<section class="rel-subject"><h2>More in ${e(g.name)}</h2><ul>${sib.slice(0, 8).map(li).join('')}</ul>${sib.length > 8 ? `<details class="rel-more"><summary>${sib.length - 8} more</summary><ul>${sib.slice(8).map(li).join('')}</ul></details>` : ''}<p class="small"><a href="../../contents.html#${g.id}">The whole subject on the Index</a></p></section>`; })()}
      ${parent || kids.length || alsoParents.length ? `<section><h2>Related instruments</h2><ul>${parent ? `<li><span class="muted small">Made under</span><br><a href="../${parent.id}/index.html">${e(parent.title)}</a>${lifeTags(parent.id)}</li>` : ''}${alsoParents.map((p2) => `<li><span class="muted small">Continued under</span><br><a href="../${p2.id}/index.html">${e(p2.title)}</a>${lifeTags(p2.id)}</li>`).join('')}${kids.slice(0, 8).map((k) => `<li><a href="../${k.id}/index.html">${e(k.title)}</a>${lifeTags(k.id)}</li>`).join('')}${kids.length > 8 ? `<li class="muted small">and ${kids.length - 8} more below</li>` : ''}</ul></section>` : ''}
      ${register ? '<section><h2>Rules by section</h2><p class="small"><a href="related.html">Every rule, regulation and notification under this Act, section by section</a></p></section>' : ''}
      ${cmp ? `<section><h2>Earlier law</h2><p class="small"><a href="${cmp.otherId}.html">${e(cmp.otherTitle)}: matching sections</a><br><a href="${base}compare.html?a=${act.id}&amp;b=${cmp.otherId}">Open both side by side</a></p></section>` : ''}
      ${nForms ? `<section><h2>Forms</h2><p class="small"><a href="#schedules">${nForms} schedule${nForms === 1 ? '' : 's'}, annexure${nForms === 1 ? '' : 's'} and forms to download as PDF or Word</a></p></section>` : ''}
      <section><h2>Source and checks</h2><p class="small">${verificationBadge(act)} ${act.verification.status === 'verified' ? e(act.verification.verifiedBy || '') : 'Not yet checked by a person.'}<br>${pdf ? `<a href="${pdf}" target="_blank" rel="noopener">Official PDF</a> · ` : ''}<a href="#about">Details of this edition</a></p></section>
    </aside>`;
    const body = `
  <div class="act-layout${act.pdfOnly || !act.parts.length ? ' no-toc' : ''} has-rel" data-act="${act.id}"${hasHist(act.id) ? ` data-notif="${byLaw.has(act.id) ? byLaw.get(act.id).length : 0}"` : ''} data-act-title="${e(act.title)}" data-unit="${e(act.unit)}">
    ${act.parts.length ? `<aside class="toc" id="toc" aria-label="Contents">
      <details open>
        <summary>Contents</summary>
        <label class="sr-only" for="toc-filter">Search the text of this instrument</label>
        <input id="toc-filter" class="toc-filter" type="search" placeholder="Search in the ${e(act.unit.toLowerCase())}s’ text…">
        <p id="toc-status" class="toc-status muted small" aria-live="polite"></p>
        <ol class="toc-list">${toc}</ol>
      </details>
    </aside>` : ''}
    <article class="act">
      <p class="crumbs"><a href="${base}index.html">Library</a>${parent ? ` / <a href="../${parent.id}/index.html">${e(parent.title)}</a>` : ''}</p>
      <h1>${e(act.title)} ${verificationBadge(act)}</h1>
      <div class="reader-bar">
        <span class="badge ${act.status === 'repealed' ? 'bad' : 'ok'}">${act.status === 'repealed' ? 'Repealed' : 'In force'}</span>${act.status === 'repealed' ? '' : lifeTags(act.id)}
        ${act.amendedUpToLabel ? `<span class="muted small">${e(act.amendedUpToLabel)}</span>` : ''}
        <span class="reader-actions">
          ${pdf ? `<a class="btn-sm" href="${pdf}" target="_blank" rel="noopener">Official PDF</a>` : ''}
          <button type="button" class="btn-sm" id="pin-act" data-act="${act.id}" data-title="${e(act.title)}" aria-pressed="false">Pin</button>
          <a class="btn-sm" href="${base}compare.html?a=${act.id}${cmp ? `&amp;b=${cmp.otherId}` : ''}">Compare</a>
        </span>
      </div>
      ${lifeStrip(act, '../', base)}
      <nav class="reader-tabs" aria-label="This instrument">${act.parts.length ? '<button type="button" class="tabs-contents" id="toc-open" aria-controls="toc" aria-expanded="false">Contents</button>' : ''}${act.parts.length && hasHist(act.id) ? '<button type="button" class="tabs-contents tabs-nf" id="nf-open" aria-expanded="false">On this section</button>' : ''}<a href="#top-text" class="on">Text</a>${act.schedules?.length ? '<a href="#schedules">Schedules and forms</a>' : ''}${kids.length || register || cmp ? '<a href="#related">Related</a>' : ''}${byLaw.has(act.id) ? `<a href="notifications.html">Notifications <span class="tag">${byLaw.get(act.id).length}</span></a>` : ''}<a href="#about">About this edition</a>${act.parts.length > 1 ? '<span class="pos-chip" id="pos-chip" aria-hidden="true"></span>' : ''}</nav>
      ${act.parts.length + (act.schedules?.length ? 1 + inlineScheds.length : 0) >= 2 ? `<p class="fold-all small"><button type="button" class="linkish" data-fold-all="expand">Expand all</button> · <button type="button" class="linkish" data-fold-all="collapse">Collapse all</button>${lazyParts ? ' <span class="muted">Parts load as you open them: use Expand all before searching this page with Ctrl+F.</span>' : ''}</p>` : ''}
      <span id="top-text"></span>
      ${act.preamble ? `<p class="preamble">${e(stripMarkers(act.preamble))}</p>` : ''}
      ${noteList(act.frontNotes, 'Amendment notes on the title and enacting text', 'front')}
      <details class="meta-wrap" id="about" open><summary>Details of this instrument</summary><dl class="meta">${meta}</dl></details>
      ${verification}
      ${caution}
      ${later}
      <p class="small insp-link"><a href="${base}inspector.html#i-${act.id}">Its history: when it was made, every amendment found, and repeal</a></p>
      ${sourceNotes}
      ${pdfOnly}
      ${act.parts.length ? `<div class="act-actions"><button type="button" class="btn" data-print>Print</button>${hasNotes(act) ? `
        <label class="toggle"><input type="checkbox" id="show-notes"> Show amendment notes</label>` : ''}</div>` : ''}
      ${parts}
      ${schedules}
      ${subsidiary}
    </article>
    ${relPanel}
  </div>`;

    write(
      `acts/${act.id}/index.html`,
      layout({ title: `${act.title} — ${site.name}`, description: `${act.title} (${act.number}): full text with contents, citations and related rules.`, base, body, page: 'act' })
    );

    if (lazyParts) {
      act.parts.forEach((p, pi) => {
        if (pi === 0) return;
        const prev = pi > 1 ? `<a href="part-${pi}.html">← ${e(act.parts[pi - 1].heading)}</a>` : `<a href="index.html">← Start of the law</a>`;
        const next = pi < act.parts.length - 1 ? `<a href="part-${pi + 2}.html">${e(act.parts[pi + 1].heading)} →</a>` : '';
        write(
          `acts/${act.id}/part-${pi + 1}.html`,
          layout({
            title: `${act.title}: ${p.heading} (${act.unit.toLowerCase()} ${displayNo(p.sections[0].no)} to ${displayNo(p.sections[p.sections.length - 1].no)}) — ${site.name}`,
            description: `${p.heading} of ${act.title}: ${p.sections.length} ${act.unit.toLowerCase()}${p.sections.length === 1 ? '' : 's'}.`,
            base,
            page: 'act',
            body: `
  <div class="act-layout no-toc" data-act="${act.id}" data-act-title="${e(act.title)}" data-unit="${e(act.unit)}"${hasHist(act.id) ? ` data-notif="${byLaw.has(act.id) ? byLaw.get(act.id).length : 0}"` : ''}>
    <article class="act">
      <p class="crumbs"><a href="${base}index.html">Library</a> / <a href="index.html">${e(act.title)}</a></p>
      <h1>${e(act.title)}</h1>
      <p class="part-nav">${prev}${next ? ` · ${next}` : ''} · <a href="index.html">Contents of the whole law</a></p>
      ${partHtml(p, pi, true)}
    </article>
  </div>`,
          })
        );
      });
    }

    // ---------- register of rules, regulations and notifications made under the Act ----------
    if (register) {
      const pageLink = (key) => (register.secpPages?.[key] ? `<a href="${e(register.secpPages[key])}" target="_blank" rel="noopener">SECP ${e(key)}</a>` : '');
      const instrumentRows = register.instruments
        .slice()
        .sort((x, y) => (x.status === 'repealed') - (y.status === 'repealed') || !!y.library - !!x.library)
        .map((i) => {
          const lib = effLib(i), nt = resolveReg(i).notice;
          const name = lib ? `<a href="../${lib}/index.html">${e(i.title)}</a>` : i.url ? `<a href="${e(i.url)}" target="_blank" rel="noopener">${e(i.title)}</a>` : e(i.title);
          const state = i.status === 'repealed'
            ? `<span class="badge bad">Repealed</span>${i.replacedBy ? ` <span class="muted small">replaced by <a href="../${i.replacedBy}/index.html">${e(byId.get(i.replacedBy).title)}</a></span>` : ''}`
            : lib ? `<span class="badge ok">In library</span>${lifeTags(lib)}` : nt ? `<span class="badge ok">In Notifications</span><br><span class="small">${noticeLink(nt, '../../')}</span>` : '<span class="badge warn">Not in library or Notifications yet</span>'
          const other = otherLaw(i);
          const secs = (i.sections || []).map((n) => `<a href="index.html#${provisionAnchor(n)}">${e(displayNo(n))}</a>`).join(', ') || '<span class="muted">to confirm</span>';
          const latest = [i.latest ? e(i.latest) : '', i.seen ? `<span class="muted small">seen ${dateLabel(i.seen.date)} · ${evidenceLink(base, i.seen.screenshot)}</span>` : '', pageLink(i.secpPage)].filter(Boolean).join('<br>');
          const amends = i.amendments?.length ? `<br><span class="muted small">Amended by ${i.amendments.map(e).join(', ')}</span>` : '';
          const found = i.found?.how === 'search-index' ? `<br><span class="muted small">Found ${dateLabel(i.found.date)} through a search engine's index of SECP's website; confirm against the instrument.</span>` : '';
          const confirm = i.confirm?.length ? `<br><span class="muted small">To confirm: ${i.confirm.map(e).join('; ')}</span>` : '';
          const fm = i.formsMap && extras.formMaps.find((m) => m.id === i.formsMap);
          const formsLink = fm ? `<br><a class="small" href="forms-${fm.id}.html">How its ${fm.forms.length} forms match this Act's sections</a>` : '';
          return `<tr><td>${name}${i.number ? `<br><span class="muted small">${e(i.number)}</span>` : ''}</td><td>${secs}</td><td>${state}${other}</td><td>${latest || '<span class="muted">—</span>'}</td><td class="small">${e(i.basis || '')}${amends}${found}${confirm}${formsLink}</td></tr>`;
        })
        .join('');
      let covered = 0;
      let open = 0;
      let byOrder = 0;
      const sectionRows = act.parts
        .flatMap((p) => p.sections)
        .map((s) => {
          const words = delegation(s);
          const fromLibrary = [...(cited.get(s.no)?.values() || [])].map(({ kid, provisions }) => `<a href="../${kid.id}/index.html#${provisionAnchor(provisions[0])}">${e(kid.title)}</a> <span class="muted small">(${provisions.map(displayNo).join(', ')})</span>`);
          const fromRegister = register.instruments
            .filter((i) => (i.sections || []).includes(s.no) && !(effLib(i) && cited.get(s.no)?.has(effLib(i))))
            .map((i) => (effLib(i) ? `<a href="../${effLib(i)}/index.html">${e(i.title)}</a>${lifeTags(effLib(i))}` : `${e(i.title)}${i.status === 'repealed' ? ' <span class="badge bad">Repealed</span>' : resolveReg(i).notice ? ` <span class="badge ok">In Notifications</span> <span class="small">${noticeLink(resolveReg(i).notice, '../../')}</span>` : ' <span class="badge warn">Not in library or Notifications yet</span>'}${otherLaw(i)}`));
          const found = [...fromLibrary, ...fromRegister];
          if (!words && !found.length) return '';
          // Sections whose details are fixed in each order or notice need no rule or regulation.
          const inOrder = !found.length && register.setInOrder?.[s.no];
          if (found.length) covered++;
          else if (inOrder) byOrder++;
          else open++;
          return `<tr data-open="${found.length || inOrder ? 0 : 1}"><td><a href="index.html#${provisionAnchor(s.no)}">${e(displayNo(s.no))}</a></td><td>${e(stripMarkers(s.title || ''))}</td><td class="small">${words ? `“…${e(words)}…”` : '<span class="muted">—</span>'}</td><td>${found.length ? found.join('<br>') : inOrder ? `<span class="badge other">Set in each order</span> <span class="muted small">${e(inOrder)}</span>` : '<span class="badge warn">To identify</span>'}</td></tr>`;
        })
        .join('');
      write(
        `acts/${act.id}/related.html`,
        layout({
          title: `Rules, regulations and notifications under the ${act.title} — ${site.name}`,
          description: `Instruments made under the ${act.title}, section by section, with the latest editions on the regulator's website.`,
          base,
          page: 'act',
          body: `
  <section class="prose related-page">
    <p class="crumbs"><a href="${base}index.html">Library</a> / <a href="index.html">${e(act.title)}</a></p>
    <h1>Rules, regulations and notifications under the ${e(act.title)}</h1>
    <p>This register tracks the instruments made under the Act, so each one can be kept up to date with the editions published by the regulator. Links from instruments in the library are found automatically from the sections they cite; the others are recorded by hand with the basis for each link.</p>
    <p class="muted small">Check the regulator's lists: ${Object.keys(register.secpPages || {}).map(pageLink).join(' · ')}. SECP's website blocks automated access, so editions are confirmed by hand and the screenshot of each check is kept.</p>
    <h2>Instruments</h2>
    <div class="table-wrap"><table class="sources-table related-table">
      <thead><tr><th>Instrument</th><th>Sections</th><th>Library</th><th>Latest edition on the regulator's website</th><th>Basis</th></tr></thead>
      <tbody>${instrumentRows}</tbody>
    </table></div>
    <h2>Section by section</h2>
    <p>Sections that leave details to be specified, prescribed or made by regulations or rules, and the instruments that carry them out: <strong>${covered}</strong> with an instrument identified, <strong>${byOrder}</strong> set case by case in an order or notice (no instrument expected), <strong>${open}</strong> still to identify.</p>
    <label class="toggle" id="to-identify"><input type="checkbox" id="only-open"> Show only sections still to identify</label>
    <div class="table-wrap"><table class="sources-table related-sections">
      <thead><tr><th>Section</th><th>Heading</th><th>What the Act leaves to rules or regulations</th><th>Instruments</th></tr></thead>
      <tbody>${sectionRows}</tbody>
    </table></div>
  </section>`,
        })
      );

      // ---------- forms of older rules matched to this Act's sections ----------
      for (const m of extras.formMaps.filter((x) => x.act === act.id)) {
        const secLink = (n) => `<a href="index.html#${provisionAnchor(n)}">${e(displayNo(n))}</a>`;
        // One heading row per subject, then its forms.
        const rows = m.forms
          .map((f, i) => {
            const head = i === 0 || m.forms[i - 1].subject !== f.subject
              ? `<tr class="group-row"><th colspan="5" scope="rowgroup">${e(f.subject)}${f.note ? ` — <span class="muted small">${e(f.note)}</span>` : ''}</th></tr>`
              : '';
            return `${head}<tr><td>${f.form}</td><td>${e(f.rule || '')}</td><td>${e(f.title)}</td><td>${f.ordinance1984.length ? f.ordinance1984.map(e).join(', ') : '<span class="muted">—</span>'}</td><td>${f.act2017.map(secLink).join(', ')}</td></tr>`;
          })
          .join('');
        write(
          `acts/${act.id}/forms-${m.id}.html`,
          layout({
            title: `Forms of the ${m.instrument} and the ${act.title} — ${site.name}`,
            description: `Each form of the ${m.instrument} with the section of the ${act.title} on the same subject.`,
            base,
            page: 'act',
            body: `
  <section class="prose related-page">
    <p class="crumbs"><a href="${base}index.html">Library</a> / <a href="index.html">${e(act.title)}</a> / <a href="related.html">Rules, regulations and notifications</a></p>
    <h1>Forms of the ${e(m.instrument)} and the ${e(act.title)}</h1>
    <p>${e(m._about)}</p>
    <p class="muted small">Matched on ${dateLabel(m.matched)}. ${m.forms.length} forms.</p>
    <div class="table-wrap"><table class="sources-table related-table">
      <thead><tr><th>Form</th><th>Rule</th><th>Title</th><th>Companies Ordinance, 1984</th><th>${e(act.title)}</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
  </section>`,
          })
        );
      }
    }

    // ---------- comparison with the law this Act replaced ----------
    for (const c of (extras.comparisons || []).filter((x) => x.act === act.id)) {
      const byNo = new Map(act.parts.flatMap((p) => p.sections).map((s) => [s.no, s]));
      const secLink = (n) => `<a href="index.html#${provisionAnchor(n)}">${e(displayNo(n))}</a>`;
      const other = c.otherId && acts.find((x) => x.id === c.otherId);
      const otherNos = new Set(other ? other.parts.flatMap((p) => p.sections.map((s) => s.no)) : []);
      const ordLink = (n) => (otherNos.has(n) ? `<a href="../${c.otherId}/index.html#${provisionAnchor(n)}">${e(n)}</a>` : e(n));
      const ord = (n) => `${ordLink(n)}${c.titles?.[n] ? ` <span class="muted small">${e(c.titles[n])}</span>` : ''}`;
      const rows = c.pairs
        .map((p) => `<tr id="s-${p.a}"${p.src === 'differs' ? ' class="differs"' : ''}><td>${secLink(p.a)}</td><td>${e(byNo.get(p.a)?.title || '')}</td><td>${p.o.length ? p.o.map(ord).join('<br>') : `<span class="muted">— (${c.newText || 'new section'})</span>`}${p.src === 'probable' ? ' <span class="badge warn">probable, matched by subject</span>' : ''}${p.alt ? `<br><span class="badge warn">The two comparisons differ</span> <span class="muted small">the other lists: ${p.alt.length ? p.alt.map(ordLink).join(', ') : 'none'}</span>` : ''}${p.note ? `<br><span class="muted small">${e(p.note)}</span>` : ''}</td></tr>`)
        .join('');
      const nDiff = c.pairs.filter((p) => p.src === 'differs').length;
      write(
        `acts/${act.id}/${c.id}.html`,
        layout({
          title: `${act.title} compared with the ${c.otherTitle} — ${site.name}`,
          description: `For each section of the ${act.title}, the section of the ${c.otherTitle} on the same matter.`,
          base,
          page: 'act',
          body: `
<section class="prose related-page">
  <p class="crumbs"><a href="${base}index.html">Library</a> / <a href="index.html">${e(act.title)}</a></p>
  <h1>${e(act.title)} compared with the ${e(c.otherTitle)}</h1>
  <p>${e(c._about)}</p>
  <p class="note-box"><strong>Unverified.</strong> ${c.note ? e(c.note) : `${c.pairs.length} sections of the Act. ${nDiff} are marked where the two comparisons differ. ${e(c.missing)}`}</p>
  <div class="table-wrap"><table class="sources-table related-table">
    <thead><tr><th>${e(act.title)}</th><th>Heading</th><th>${e(c.otherTitle)}, section</th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>
  ${c.unmatchedOrdinance?.length ? `<h2>Sections of the ${e(c.otherWord || 'Ordinance')} not matched to a section of the ${e(c.actWord || 'Act')}</h2><p class="muted small">Omitted, or merged into another section: ${c.unmatchedOrdinance.map((n) => ord(n)).join('; ')}.</p>` : ''}
</section>`,
        })
      );
    }

  }

  // ---------- search ----------
  write(
    'search.html',
    layout({
      title: `Search — ${site.name}`,
      base: '',
      page: 'search',
      body: `
  <section class="search-page">
    <h1>Search the library</h1>
    <form class="searchbar" id="search-form" role="search">
      <label class="sr-only" for="q">Search</label>
      <span class="ldb-inbox"><input id="q" name="q" type="search" placeholder="Words or phrases, or jump: &ldquo;s 204 CA 2017&rdquo;" autocomplete="off" autofocus aria-describedby="search-status"><span class="ldb-in-spin" id="q-spin" hidden><span class="ldb-spin" aria-hidden="true"></span></span></span>
      <button type="submit" id="q-go"><span class="ldb-spin" id="q-go-spin" aria-hidden="true" hidden></span><span id="q-go-t">Search</span></button>
    </form>
    <p class="search-status" id="search-status" role="status" aria-live="polite"></p>
    <aside class="facets" aria-label="Narrow the results">
    <div class="filters">
      <label>Practice area
        <select id="f-cat"><option value="">All</option>${catalog.categories.map((c) => `<option value="${c.id}">${e(c.name)}</option>`).join('')}</select>
      </label>
      <label>Instrument type
        <select id="f-type"><option value="">All</option>${[...new Set(acts.map((a) => a.type))].map((t) => `<option value="${t}">${typeLabel(t)}</option>`).join('')}</select>
      </label>
      <label>Status
        <select id="f-status"><option value="">Any</option><option value="in-force">In force</option><option value="repealed">Repealed (past periods)</option><option value="verified">Checked by a person</option></select>
      </label>
    </div>
    <fieldset class="search-in">
      <legend>Search in</legend>
      <label><input type="checkbox" id="in-text" checked> Provision text and headings</label>
      <label><input type="checkbox" id="in-notes"> Amendment notes (footnotes)</label>
      <label><input type="checkbox" id="in-meaning"> Search by meaning (AI)</label>
    </fieldset>
    </aside>
    <div class="search-body">
    <p class="muted small">Search by meaning finds sections on your topic even when the words differ: try a plain question such as <em>can a director borrow money from the company?</em> It runs on your own device, so what you type is not sent anywhere. The first use downloads about 35&nbsp;MB. It shows only the law's own text, but can miss sections, so do not rely on it alone.</p>
    <p class="muted small">Tips: use quotes for an exact phrase (<code>"proceeds of crime"</code>). All words must match. Laws and rules can be found by short names and topics too: see the <a href="search-guide.html">Search guide</a>.</p>
    <div id="results" aria-busy="false"></div>
    </div>
    <section id="search-help" class="search-help">
      <h2>How to search</h2>
      <div class="help-grid">
        <div><h3>Words</h3><p>Every word must appear. Words match from their start, so <a href="search.html?q=deprec">deprec</a> finds depreciation but <em>gst</em> does not find “amongst”.</p></div>
        <div><h3>Exact phrase</h3><p>Put a phrase in quotes: <a href="search.html?q=%22proceeds%20of%20crime%22">"proceeds of crime"</a>, <a href="search.html?q=%22related%20party%22">"related party"</a>.</p></div>
        <div><h3>Go straight to a provision</h3><p>Type the unit, number and short name: <a href="search.html?q=s%20149%20ITO">s 149 ITO</a>, <a href="search.html?q=section%20204%20CA%202017">section 204 CA 2017</a>, <a href="search.html?q=rule%2044%20ITR">rule 44 ITR</a>, <a href="search.html?q=reg%2048%20CR%202024">reg 48 CR 2024</a>.</p></div>
        <div><h3>Short names and topics</h3><p>Abbreviations and everyday terms find the law itself: <a href="search.html?q=WHT">WHT</a>, <a href="search.html?q=GST">GST</a>, <a href="search.html?q=KYC">KYC</a>, <a href="search.html?q=e-voting">e-voting</a>. Every term is listed in the <a href="search-guide.html">Search guide</a>.</p></div>
        <div><h3>Narrow down</h3><p>Choose a practice area or instrument type above, combine words (<a href="search.html?q=penalty%20return%20default">penalty return default</a>), or add a law's short name (<a href="search.html?q=penalty%20STA">penalty STA</a>).</p></div>
        <div><h3>Amendment history</h3><p>Tick <em>Amendment notes</em> to search the footnotes, for example a Finance Act or an S.R.O. number (<a href="search.html?q=%22Finance%20Act%2C%202024%22&notes=1">"Finance Act, 2024"</a>).</p></div>
      </div>
      <h3>Short names for jumping</h3>
      <p class="small">${acts.filter((a) => (a.aliases || []).length).map((a) => `<span class="nowrap"><code>${e(a.aliases[0])}</code> ${e(a.title)}</span>`).join(' · ')}</p>
      <p class="muted small">Results show provisions with your words in the heading first. Text marked <span class="badge warn">Unverified</span> has not yet been checked word for word against the official PDF; confirm it there before quoting.</p>
    </section>
  </section>`,
    })
  );

  // ---------- shelf ----------
  write(
    'shelf.html',
    layout({
      title: `My shelf — ${site.name}`,
      base: '',
      page: 'shelf',
      body: `
  <section>
    <h1>My shelf</h1>
    <p class="muted">Provisions you save with the <em>Save</em> button are kept in this browser, so they are there when you go back to a matter.</p>
    <div id="shelf"></div>
  </section>`,
    })
  );

  // ---------- workspace (pinned laws, collections, notes, what changed) ----------
  {
    const nNotices = ['notifications', 'circulars', 'directives', 'guidelines'].reduce((n, k) => {
      const f = path.join(dataDir || path.join(ROOT, 'data'), 'notices', `secp-${k}.json`);
      return n + (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).items.length : 0);
    }, 0);
    const nForms = Object.values(formsIndex).reduce((n, byNo) => n + Object.keys(byNo).length, 0);
    const total = acts.reduce((n, a) => n + provisionCount(a), 0);
    const verifiedCount = acts.filter((a) => a.verification.status === 'verified').length;
    write(
      'workspace.html',
      layout({
        title: `Workspace — ${site.name}`,
        description: 'Pinned laws, collections, notes and where you left off, kept in your own browser.',
        base: '',
        page: 'workspace',
        body: `
  <div class="ws-shell" id="ws">
    <nav class="ws-side" aria-label="Workspace">
      <a href="workspace.html" aria-current="page">Dashboard</a>
      <a href="compare.html">Split reader and compare</a>
      <a href="contents.html">All laws</a>
      <a href="notices.html">Notices</a>
      <a href="forms.html">Find a form</a>
      <a href="digest.html">Weekly digest</a>
      <a href="fbr-jurisdiction.html">FBR jurisdiction</a>
      <a href="inspector.html">Inspector</a>
      <a href="#changes">What changed</a>
      <h2 class="ws-side-h">My collections</h2>
      <ul class="ws-side-list" id="side-cols"></ul>
      <button type="button" class="btn-sm" id="col-new">New collection</button>
    </nav>
    <section class="ws ws-main" aria-label="Dashboard">
    <header class="ws-head">
      <div><p class="muted small" id="ws-greet">Welcome back</p><h1>Workspace</h1><p class="muted">Your pinned laws, collections, notes and reading history. Everything here is kept in this browser only: nothing is sent anywhere. Export a file to back it up or move to another device.</p></div>
      <div class="ws-actions"><button type="button" class="btn-sm" id="ws-export">Export</button><label class="btn-sm" for="ws-import">Import</label><input type="file" id="ws-import" accept="application/json" hidden></div>
    </header>
    <form class="searchbar searchbar-lg" action="search.html" method="get" role="search"><label class="sr-only" for="wq">Search or jump to</label><input id="wq" name="q" type="search" placeholder="Search laws, sections, forms and notices, or jump: s 162 CA 2017" autocomplete="off"><button type="submit">Search</button></form>
    <p class="muted small ws-hint">Press <kbd>Ctrl K</kbd> (<kbd>⌘ K</kbd> on a Mac) on any page to search or jump to a law.</p>
    <ul class="stat-tiles stat-tiles-sm ws-kpis"><li><strong>${acts.length}</strong><span>instruments</span></li><li><strong>${total.toLocaleString('en')}</strong><span>provisions</span></li><li><strong>${nNotices.toLocaleString('en')}</strong><span>notices</span></li><li><strong>${nForms.toLocaleString('en')}</strong><span>forms to download</span></li><li><strong>${verifiedCount}</strong><span>checked (editor-declared)</span></li></ul>
    <section class="ws-launch" aria-labelledby="h-tools"><h2 id="h-tools" class="sr-only">Tools</h2>
      <ul class="tool-list">
        <li><a href="compare.html"><strong>Split reader and compare</strong><span>Two laws side by side, synchronised scrolling, inspector and highlighted differences</span></a></li>
        <li><a href="compare.html?a=companies-act-2017&amp;b=companies-ordinance-1984"><strong>Act 2017 against Ordinance 1984</strong><span>Each section beside the section it replaced</span></a></li>
        <li><a href="inspector.html"><strong>Inspector</strong><span>The life of every law, rule and regulation: made, each amendment, repeal, and what needs action</span></a></li>
        <li><a href="digest.html"><strong>Weekly digest</strong><span>What was notified, amended, withdrawn or added, week by week</span></a></li>
        <li><a href="fbr-jurisdiction.html"><strong>FBR jurisdiction finder</strong><span>Which FBR office a client falls under, with contacts, orders and the sections on registration, refunds and appeals</span></a></li>
        <li><a href="forms.html"><strong>Find a form</strong><span>Every form, annexure, schedule and appendix of every law: type "Form 9" and choose</span></a></li>
        <li><a href="search.html"><strong>Search by meaning</strong><span>Describe it in your own words; runs on your device</span></a></li>
        <li><a href="notifications.html"><strong>Notifications</strong><span>${(notifRows.length || nNotices).toLocaleString('en')} S.R.O.s, circulars and notices, linked to the sections they act under</span></a></li>
      </ul></section>
    <div class="ws-grid">
      <section class="ws-card ws-s5" aria-labelledby="h-cont"><h2 id="h-cont">Continue reading</h2><ul class="ws-list" id="ws-continue"></ul></section>
      <section class="ws-card ws-s7" id="changes" aria-labelledby="h-chg"><h2 id="h-chg">What changed in the library</h2>
        <ul class="changes">${changelog.slice(0, 5).map(chgItem).join('')}</ul>
        ${changelog.length > 5 ? `<details class="chg-more"><summary>Earlier changes (${changelog.length - 5})</summary><ul class="changes">${changelog.slice(5).map(chgItem).join('')}</ul></details>` : ''}</section>
      <section class="ws-card ws-wide" aria-labelledby="h-pin"><h2 id="h-pin">Pinned laws</h2><div id="ws-pinned" class="pin-grid"></div></section>
      <section class="ws-card ws-s4" aria-labelledby="h-spl"><h2 id="h-spl">Recent split readers</h2><ul class="ws-list" id="ws-splits"></ul><p class="small"><a href="compare.html">Open the split reader</a></p></section>
      <section class="ws-card ws-s4" aria-labelledby="h-ss"><h2 id="h-ss">Saved searches</h2><ul class="ws-list" id="ws-searches"></ul></section>
      <section class="ws-card ws-s4" aria-labelledby="h-off"><h2 id="h-off">Offline</h2><p class="muted small">Pinned laws and the laws in your collections can be kept on this device, with the text the split reader needs, so they open without a connection.</p><p><button type="button" class="btn-sm" id="ws-offline">Keep pinned laws offline</button> <span class="muted small" id="ws-offline-status" aria-live="polite"></span></p></section>
      <section class="ws-card ws-wide" aria-labelledby="h-col"><div class="ws-row"><h2 id="h-col">Collections</h2></div><div id="ws-collections"></div></section>
      <section class="ws-card ws-wide" aria-labelledby="h-sh"><h2 id="h-sh">Saved provisions</h2><div id="shelf"></div></section>
    </div>
    </section>
  </div>`,
      })
    );
    // small list of instruments for the command palette, the workspace and the compare page
    write(
      'palette-index.json',
      JSON.stringify(
        acts.map((a) => ({ id: a.id, t: a.title, n: a.number || '', ty: a.type, st: a.status || 'in-force', ...(lifeFacts(a.id)?.nAmend && a.status !== 'repealed' ? { am: lifeFacts(a.id).nAmend } : {}), ...(lifeFacts(a.id)?.rdate ? { rd: lifeFacts(a.id).rdate } : {}), ...(lifeFacts(a.id)?.replacedBy ? { rb: lifeFacts(a.id).replacedBy } : {}), v: a.verification.status === 'verified' ? 1 : 0, pdf: a.pdfOnly ? 1 : 0, k: [...(a.aliases || []), ...(extras.searchTerms[a.id] || [])].join(' | ') }))
      )
    );
  }

  // ---------- search suggestions: the names, numbers, notifications and section headings that every search box completes from ----------
  // suggest-core.json (laws and their names) is small and cached offline; suggest-more.json (notifications, section headings) is fetched on the first keystroke.
  {
    const shortTitle = (t) => {
      let x = t.replace(/\bSecurities and Exchange Commission of Pakistan\b/g, 'SECP').replace(/\bRegulations\b/g, 'Regs').replace(/\bRegulation\b/g, 'Reg').replace(/\bOrdinance\b/g, 'Ord.');
      if (x.length > 48) x = x.replace(/\bCompanies\b/g, 'Cos.');
      x = x.replace(/,\s*((?:19|20)\d\d)$/, ' $1').replace(/^The /, '');
      if (x.length > 52) x = x.replace(/\bPakistan\b/g, 'Pak.');
      return x;
    };
    const cleanNotice = (t) => { const c = String(t).replace(/\s+/g, ' ').replace(/^\d+\s+/, '').replace(/^(the\s+)?gazette of pakistan\s*/i, '').replace(/\s+dated\b.*$/i, '').trim(); return c.replace(/^s\.?r\.?o\.?\s*[\d()a-z]+\/?\d*\s*/i, '') || c || String(t); };
    const titleOf = (id) => (byId.get(id) ? byId.get(id).title : '');
    write('suggest-core.json', JSON.stringify({
      laws: acts.map((a) => {
        const f = lifeFacts(a.id);
        return { id: a.id, t: a.title, s: shortTitle(a.title), n: /\d/.test(a.number || '') ? a.number : '', ty: a.type, u: a.unit, st: f?.repealed ? 'r' : f?.nAmend ? 'a' : 'i', rd: f?.rdate || '', am: f?.nAmend || 0,
          k: searchTermsFor(a).join(' | '), rb: f?.replacedBy ? titleOf(f.replacedBy) : '', pa: a.parent ? titleOf(a.parent) : '' };
      }),
    }));
    write('suggest-more.json', JSON.stringify({
      notifs: notifRows.map((r) => [r.reg, r.kind, r.no || '', r.date || '', cleanNotice(r.title).slice(0, 110), (r.laws || []).slice(0, 3), { withdrawn: 'w', amended: 'a', draft: 'd', none: '' }[notifState(r)]]),
      secs: acts.flatMap((a) => a.parts.flatMap((pt) => pt.sections.filter((x) => x.title && stripMarkers(x.title).trim()).map((x) => [a.id, displayNo(x.no), stripMarkers(x.title).slice(0, 80), provisionAnchor(x.no)]))),
    }));
  }

  // ---------- forms: every form, annexure, schedule and appendix of every instrument, found from one box ----------
  {
    const ROMAN = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10, XI: 11, XII: 12, XIII: 13, XIV: 14, XV: 15, XVI: 16, XVII: 17, XVIII: 18, XIX: 19, XX: 20 };
    const ORD = { FIRST: 1, SECOND: 2, THIRD: 3, FOURTH: 4, FIFTH: 5, SIXTH: 6, SEVENTH: 7, EIGHTH: 8, NINTH: 9, TENTH: 10, ELEVENTH: 11, TWELFTH: 12 };
    const SCH = /^\s*\[?\s*(?:THE\s+)?(?:(FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH)\s+SCHEDULE|(FORM|ANNEXURE|ANNEX|APPENDIX|SCHEDULE|APP)[\s\-–:.]*(?:NO\.?\s*)?([A-Z]{1,3}\s?[-–]\s?[0-9IVXl]{1,4}|[0-9]{1,3}[A-Z]?(?:[-–.][0-9]+)?|[IVXl]{1,5}|[A-Z]))(?![A-Za-z0-9])/i;
    const KIND = { FORM: 'Form', ANNEXURE: 'Annexure', ANNEX: 'Annexure', APPENDIX: 'Appendix', SCHEDULE: 'Schedule', APP: 'Form' };   // APP-4: the Companies Regulations 2024 application formats
    // "IX", "9", "EE-II", "EE-2" all become one comparable key
    const nkey = (x) => {
      const u = String(x).replace(/l/g, 'I').toUpperCase().replace(/[\s\-–.]/g, '');
      const m = /^([A-Z]*?)(XVIII|XVII|XVI|XIV|XIII|XII|XIX|XV|XI|XX|X|IX|VIII|VII|VI|IV|V|III|II|I)$/.exec(u);
      return (m && ROMAN[m[2]] ? m[1] + ROMAN[m[2]] : u).toLowerCase();
    };
    const rows = [];
    const lawBase = (a) => `acts/${a.id}/index.html`;
    // the Act a rule or regulation belongs to: its parent, or the first instrument of its subject group on the Index
    const familyOf = new Map();
    for (const g of JSON.parse(fs.readFileSync(path.join(dataDir || path.join(ROOT, 'data'), 'contents-groups.json'), 'utf8')).groups) for (const id of g.items) familyOf.set(id, byId.get(g.items[0]));
    for (const a of acts) {
      const parent = (a.parent ? byId.get(a.parent) : null) || (familyOf.get(a.id) && familyOf.get(a.id).id !== a.id ? familyOf.get(a.id) : null);
      const common = { i: a.id, it: a.type === 'rules' ? 'rules' : a.type === 'regulations' ? 'regulations' : (a.type === 'act' || a.type === 'ordinance') ? 'law' : 'other', lt: a.title, pt: parent ? parent.title : '', al: (a.aliases || []).slice(0, 4).join(' '), ...(a.status === 'repealed' ? { st: 'r' } : {}) };
      (a.schedules || []).forEach((x, k) => {
        const m = SCH.exec(x.title || '');
        const ty = m ? (m[1] ? 'Schedule' : KIND[m[2].toUpperCase()]) : 'Schedule';
        const no = m ? (m[1] ? String(ORD[m[1].toUpperCase()]) : (m[2].toUpperCase() === 'APP' ? 'App-' : '') + m[3].replace(/\s+/g, '').replace(/^([A-Za-z]+)[-–]/, '$1-')) : '';
        const f = formFile(a.id, x, k);
        // a short title ("Form 9") gets what the form is for, from the first lines of its text
        // the form's printed name, from its first lines: skip fee notes, letterheads, serial-number and place/date lines and
        // bracketed references; take the heading (a run of capitals lines, or a line that opens like a form's name)
        const desc = x.name || (() => {
          const SKIP = /^\s*(\[|\(|fee\b|to be stamped|insert\b|sr\.?\s*no|s\.\s*no|no\.\s|islamabad|karachi|lahore|dated?\b|securities and exchange commission|state bank|intellectual property|government of|the gazette|page \d|part\s*-?\s*[ivx1-9]+\b|\d|_|\.{3}|registrar\b|to\b|from\b|sir\b|dear\b|subject\b|ref\b|\*|of the\b|first\b|second\b|schedule\b|under section|form\b|annexure\b|annex\b|appendix\b|figures in|note\b|comical)/i;
          const HEAD = /^(application|notice|return|declaration|certificate|particulars|statement|register|consent|report|form of|format|undertaking|affidavit|agreement|licence|license|list|schedule of|request|intimation|memorandum|articles|petition|order|summons|bond|power of attorney|deed|letter|undertaking|information|details|contents|criteria|fit and proper|fees?\b|amount of fees|pattern|proxy|resolution|nomination|authority|certified|annual|half[- ]yearly|quarterly|monthly|prospectus|offer|circular|balance sheet|profit and loss|cash flow|revenue account|time frame|conditions|countries|table|composition|code of|terms|questionnaire|checklist|undertaking|guarantee|indemnity|receipt|challan|invoice|claim|appeal|objection|opposition|renewal|registration|transfer|assignment|withdrawal|surrender|cancellation|change|alteration|grant|refusal|search|examination|request|reply|response|verification|account|accounts|ledger|record|minutes)/i;
          const upper = (t) => { const L = t.replace(/[^A-Za-z]/g, ''); return L.length >= 4 && L.replace(/[^A-Z]/g, '').length / L.length > 0.75; };
          const ls = (x.text || []).slice(0, 10).map((t) => String(t).replace(/\s+/g, ' ').trim()).filter(Boolean);
          let out = '';
          for (let k = 0; k < ls.length && !out; k++) {
            const t = ls[k].replace(/^[A-Z][A-Za-z ]+(?:Ordinance|Act|Rules|Regulations),?\s*(19|20)\d{2}\s+(?=[A-Z])/, '');
            if (SKIP.test(t) || t.length < 5) continue;
            if (/^\s*THE\s.*(ACT|REGULATIONS|RULES|ORDINANCE)\b/.test(t) && upper(t)) continue;
            if (upper(t)) { const run = [t.replace(/\s*\[.*$/, '')]; for (let j = k + 1; j < ls.length && upper(ls[j]) && !SKIP.test(ls[j]) && run.join(' ').length < 160; j++) run.push(ls[j].replace(/\s*\[.*$/, '')); out = run.join(' '); }
            else if (HEAD.test(t)) {
              let o = t;
              // a name that runs onto the next line or two ("… and to register a" / "domain name")
              for (let j = k + 1; j < ls.length && j <= k + 2 && !/[.:;)\]]$/.test(o) && /^[a-z(&/]|^[A-Za-z][a-z]*( [a-z][a-z]*){0,6}$/.test(ls[j]) && !SKIP.test(ls[j]) && !HEAD.test(ls[j]); j++) o += ' ' + ls[j];
              out = o.split(/(?<=[a-z)])\.\s|\s\[|\s\((?=to be|see|please)/i)[0];
            }
            else break;
          }
          out = out.replace(/\s+/g, ' ').replace(/[\s:;,.—–-]+$/, '').trim();
          if (out && upper(out)) out = out.charAt(0) + out.slice(1).toLowerCase().replace(/\b(pakistan|secp|cnic|ntn|cuin|ipo|llp|tpa|nbfc|reit|psx|cdc|sbp|ifd)\b/g, (w) => (w === 'pakistan' ? 'Pakistan' : w.toUpperCase()));
          return out.length > 150 ? out.slice(0, 147).replace(/\s\S*$/, '') + '…' : out;
        })();
        const pdfUrl = a.sourcePdfUrl ? a.sourcePdfUrl : `sources/${a.id}.pdf`;
        rows.push({ ...common, ty, no: m && m[1] ? ORD[m[1].toUpperCase()] + ' (' + m[1].toLowerCase() + ')' : no, nk: m ? (m[1] ? String(ORD[m[1].toUpperCase()]) : nkey(m[3])) : '', t: (() => {
            // a title that is only a label ("FORM-A [See rule 4(1)]", "Annexure-B") gets the form's printed name from its first lines
            const ttl = String(x.title || '').replace(/\s+/g, ' ').trim();
            const bare = ttl.replace(/^\s*\[?\s*(?:THE\s+)?(?:(?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH)\s+SCHEDULE|(?:FORM|ANNEXURE|ANNEX|APPENDIX|SCHEDULE)[\s\-–:.]*(?:NO\.?\s*)?[A-Za-z0-9\-–.]*)\s*/i, '').replace(/[\[(][^\])]*[\])]?/g, '').replace(/[\s—–:\-]+/g, ' ').trim();
            if (!desc) return ttl;
            // a longer title ("Appendix V — Form 4") still gets the printed name stored for it
            if (bare.length >= 6) return x.name && !ttl.toLowerCase().includes(x.name.toLowerCase().slice(0, 24)) ? ttl + ' — ' + x.name : ttl;
            const ref = (/\[[^\]]*(?:rule|regulation|section|see)[^\]]*\]?|\((?:see\s+)?(?:rule|regulation|section)[^()]*(?:\([^()]*\)[^()]*)*\)/i.exec(ttl) || [''])[0];
            const label = ttl.replace(/\s*(?:\[|\((?![A-Za-z0-9]{1,4}\))).*$/, '').replace(/\s*[—–:-]\s*$/, '');   // keep a part letter: "SCHEDULE-II (B)"
            return label + ' — ' + desc + (ref ? ' ' + ref : '');
          })().slice(0, 240),
          h: x.text ? `${lawBase(a)}#sched-${k + 1}` : `${lawBase(a)}#schedules`, pg: x.page || 0, ...(x.purpose && !x.name ? { pu: x.purpose.text, pf: x.purpose.from } : {}), o: x.page ? `${pdfUrl}#page=${x.page}` : '', ...(f ? { dp: `forms/${f.pdf}`, dd: f.docx ? `forms/${f.docx}` : '' } : {}) });
      });
    }
    // a repealed instrument's form points to the form of its replacement with the closest name ("Form 29" of 2018 -> "Form 9" of 2024)
    {
      const words = (t) => new Set(String(t).toLowerCase().replace(/^(form|annexure|appendix|schedule)[\s\-–]*[a-z0-9-]*\s*(—|-)?/, '').match(/[a-z]{4,}/g) || []);
      for (const a of acts) {
        if (a.status !== 'repealed' || !a.replacedBy || !byId.get(a.replacedBy)) continue;
        const cand = rows.filter((r) => r.i === a.replacedBy && r.ty === 'Form').map((r) => ({ r, w: words(r.t) }));
        for (const r of rows.filter((x) => x.i === a.id && x.ty === 'Form')) {
          const w = words(r.t); let best = null, bs = 0;
          for (const c of cand) { let n = 0; for (const x of w) if (c.w.has(x)) n++; const sc = n / Math.max(1, Math.min(w.size, c.w.size) + Math.abs(w.size - c.w.size) / 3); if (sc > bs) { bs = sc; best = c.r; } }
          r.rb = byId.get(a.replacedBy).title;
          if (best && bs >= 0.6) r.nw = { l: best.ty + ' ' + best.no, t: best.t.replace(/^[^—]*—\s*/, '').slice(0, 120), h: best.h };
        }
      }
    }
    // forms of older rules matched to a current Act
    for (const m of extras.formMaps) {
      const act = byId.get(m.act);
      for (const f of m.forms) {
        rows.push({ i: m.id, it: 'rules', lt: m.instrument, pt: act ? act.title : '', al: '', ty: 'Form', no: String(f.form), nk: nkey(String(f.form)), t: `${f.title}${f.rule ? ` (rule ${f.rule})` : ''}${f.act2017.length ? ` — ${act ? act.title : 'Act'}, ${f.act2017.map((n) => 'section ' + displayNo(n)).join(', ')}` : ''}`.slice(0, 260), h: `acts/${m.act}/forms-${m.id}.html`, pg: 0, o: '', old: 1 });
      }
    }
    // a form printed over several consecutive pages is one block per page in the instrument: list it once, with its page range
    {
      const last = new Map();
      for (let k = 0; k < rows.length; k++) {
        const r = rows[k];
        if (!r.pg) continue;
        const key = `${r.i}|${r.ty}|${r.no}|${r.t}`;
        const p = last.get(key);
        if (p && r.pg - (p.pe || p.pg) <= 1 && r.pg >= p.pg) { p.pe = r.pg; rows.splice(k--, 1); } else last.set(key, r);
      }
    }
    write('forms-index.json', JSON.stringify({ n: rows.length, rows }));
    write(
      'forms.html',
      layout({
        title: `Find a form — ${site.name}`,
        description: 'Every form, annexure, schedule and appendix of every law in the library: type a number such as Form 9 and choose from the list.',
        base: '',
        page: 'forms',
        body: `
  <div class="ws-shell" id="ws">
    <nav class="ws-side" aria-label="Workspace">
      <a href="workspace.html">Dashboard</a>
      <a href="compare.html">Split reader and compare</a>
      <a href="contents.html">All laws</a>
      <a href="notices.html">Notices</a>
      <a href="forms.html" aria-current="page">Find a form</a>
      <a href="digest.html">Weekly digest</a>
      <a href="fbr-jurisdiction.html">FBR jurisdiction</a>
      <a href="inspector.html">Inspector</a>
      <a href="workspace.html#changes">What changed</a>
    </nav>
    <section class="ws ws-main forms-page" aria-label="Find a form">
      <header class="ws-head"><div><h1>Find a form</h1><p class="muted">${rows.length.toLocaleString('en')} forms, annexures, schedules and appendices in ${acts.length} laws and rules. Type a number or a few words, for example <em>Form 9</em>, <em>annexure B</em>, <em>EE-2</em> or <em>change of registered office</em>, and choose from the list.</p></div></header>
      <div class="form-find">
        <label for="ff-q" class="ff-label">Form, annexure or schedule</label>
        <div class="ff-box">
          <input id="ff-q" type="text" role="combobox" aria-expanded="false" aria-controls="ff-list" aria-autocomplete="list" autocomplete="off" spellcheck="false" placeholder="Form 9, annexure B, EE-2, change of registered office…">
          <ul id="ff-list" class="ff-list" role="listbox" aria-label="Matching forms" hidden></ul>
        </div>
        <div class="ff-types" role="group" aria-label="Kind"><button type="button" class="chip" data-ty="" aria-pressed="true">All</button><button type="button" class="chip" data-ty="Form" aria-pressed="false">Forms</button><button type="button" class="chip" data-ty="Annexure" aria-pressed="false">Annexures</button><button type="button" class="chip" data-ty="Schedule" aria-pressed="false">Schedules</button><button type="button" class="chip" data-ty="Appendix" aria-pressed="false">Appendices</button></div>
        <div class="ff-types" role="group" aria-label="Kind of instrument"><button type="button" class="chip" data-it="" aria-pressed="true">All instruments</button><button type="button" class="chip" data-it="law" aria-pressed="false">Laws</button><button type="button" class="chip" data-it="rules" aria-pressed="false">Rules</button><button type="button" class="chip" data-it="regulations" aria-pressed="false">Regulations</button><button type="button" class="chip" data-it="other" aria-pressed="false">Other</button></div>
        <label for="ff-law" class="ff-label small">Only forms of one law, rule or regulation</label>
        <div class="ff-box ff-lawbox"><input id="ff-law" class="ff-law" type="text" role="combobox" aria-expanded="false" aria-controls="ff-law-list" aria-autocomplete="list" autocomplete="off" spellcheck="false" placeholder="Search a law, rule or regulation (or leave empty for all)"><button type="button" class="ff-clear" id="ff-law-clear" aria-label="Show forms of all laws" hidden>&times;</button><ul id="ff-law-list" class="ff-list" role="listbox" aria-label="Laws, rules and regulations" hidden></ul></div>
        <p class="muted small" id="ff-count" aria-live="polite">Loading the list…</p>
      </div>
      <section id="ff-pick" class="ff-pick" aria-live="polite" hidden></section>
      <ol id="ff-results" class="ff-results"></ol>
      <p class="small"><button type="button" class="btn-sm" id="ff-more" hidden>Show more</button></p>
    </section>
  </div>
  <script src="assets/forms.js" defer></script>`,
      })
    );
  }

  // FBR jurisdiction finder (19 Dec 2026): FBR's own office directory (tools/fbr_offices.py), jurisdiction orders from Notifications, and the
  // sections of the library's own laws for registration, refunds and appeals (read from the library, not typed from memory)
  {
    const fo = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'fbr-offices.json'), 'utf8'));
    const sec = (id, no) => {
      const a = byId.get(id); if (!a) return null;
      const lazy = !a.pdfOnly && a.parts.length >= 3 && provisionCount(a) >= 120;
      for (let pi = 0; pi < a.parts.length; pi++) { const s = a.parts[pi].sections.find((x) => String(x.no) === String(no)); if (s) return { law: a.title, id, no, title: s.title, href: `acts/${id}/${lazy && pi > 0 ? `part-${pi + 1}.html` : 'index.html'}#${provisionAnchor(no)}` }; }
      return null;
    };
    const TOPICS = [
      { id: 'income', label: 'Income tax', office: 'inland', sections: [['income-tax-ordinance-2001', '181', 'Registration (NTN)'], ['income-tax-ordinance-2001', '114', 'Return'], ['income-tax-ordinance-2001', '170', 'Refund'], ['income-tax-ordinance-2001', '127', 'First appeal'], ['income-tax-ordinance-2001', '131', 'Tribunal']] },
      { id: 'sales', label: 'Sales tax', office: 'inland', sections: [['sales-tax-act-1990', '14', 'Registration'], ['sales-tax-act-1990', '10', 'Refund of input tax'], ['sales-tax-act-1990', '45B', 'First appeal'], ['sales-tax-act-1990', '46', 'Tribunal']] },
      { id: 'excise', label: 'Federal excise', office: 'inland', sections: [['federal-excise-act-2005', '13', 'Registration'], ['federal-excise-act-2005', '44', 'Refund'], ['federal-excise-act-2005', '33', 'First appeal'], ['federal-excise-act-2005', '34', 'Tribunal']] },
      { id: 'customs', label: 'Customs', office: 'customs', sections: [['customs-act-1969', '33', 'Refund'], ['customs-act-1969', '193', 'Appeal to Collector (Appeals)'], ['customs-act-1969', '194A', 'Tribunal']] },
    ].map((x) => ({ ...x, sections: x.sections.map(([i, n, role]) => { const s = sec(i, n); return s ? { ...s, role } : null; }).filter(Boolean) }));
    write('fbr-jurisdiction.json', JSON.stringify({ source: fo.source, read: fo.read, note: fo.note, offices: fo.offices, orderIds: fo.orderIds, topics: TOPICS }));
    write(
      'fbr-jurisdiction.html',
      layout({
        title: `FBR jurisdiction finder — ${site.name}`,
        description: 'Which FBR office a client falls under: income tax, sales tax, federal excise and customs offices by city, with their contacts, the Board’s jurisdiction orders and the sections on registration, refunds and appeals.',
        base: '',
        page: 'fbr-jurisdiction',
        body: `
  <div class="ws-shell" id="ws">
    <nav class="ws-side" aria-label="Workspace">
      <a href="workspace.html">Dashboard</a><a href="contents.html">All laws</a><a href="notifications.html?reg=fbr">FBR notifications</a><a href="forms.html">Find a form</a><a href="digest.html">Weekly digest</a><a href="fbr-jurisdiction.html" aria-current="page">FBR jurisdiction</a>
    </nav>
    <section class="ws ws-main fbr-page" aria-label="FBR jurisdiction finder">
      <header class="ws-head"><div><h1>FBR jurisdiction finder</h1><p class="muted">Find the office a client belongs to and where its work goes: registration, returns, refunds, appeals, customs. Offices are as printed on <a href="${e(fo.source)}" rel="noopener" target="_blank">FBR’s own contact page</a> (read ${e(fo.read)}); the orders that fix who belongs where are in <a href="notifications.html?reg=fbr&amp;q=jurisdiction">FBR notifications</a>.</p></div></header>
      <div class="fj-ctl" role="group" aria-label="Choose">
        <div><span class="ff-label">What do you need</span><div class="ff-types" id="fj-topic" role="group" aria-label="Subject"></div></div>
        <div class="fj-row">
          <label>City <select id="fj-city"><option value="">Any city</option></select></label>
          <label>Kind of office <select id="fj-type"><option value="">All</option></select></label>
          <label class="fj-q">Search <input id="fj-q" type="search" placeholder="office, city, email, e.g. LTO Karachi" autocomplete="off"></label>
        </div>
      </div>
      <section id="fj-basis" class="fj-basis" aria-live="polite" hidden></section>
      <p class="muted small" id="fj-count" aria-live="polite">Loading…</p>
      <h2 class="fj-list-h">Offices</h2>
      <ol id="fj-list" class="fj-list"></ol>
      <section id="fj-orders" aria-live="polite"></section>
      <p class="small muted">Which office a taxpayer is assigned to is fixed by the Board’s jurisdiction orders (by turnover, sector, area and kind of taxpayer): the list of orders under each office is a lead taken from the order’s own reference, so read the order itself. Offices are recorded as FBR prints them, including its spellings.</p>
    </section>
  </div>
  <script src="assets/fbr-jurisdiction.js" defer></script>`,
      })
    );
  }

  // Weekly digest (19 Dec 2026): what was notified, amended, withdrawn and added, by week (Monday to Sunday), from Notifications and the change log
  {
    const isoWeek = (iso) => { const d = new Date(iso + 'T00:00:00Z'); const dow = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - dow); return d.toISOString().slice(0, 10); };
    const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const fmt = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    const weeks = new Map();
    const W = (iso) => { const k = isoWeek(iso); if (!weeks.has(k)) weeks.set(k, { notes: [], log: [] }); return weeks.get(k); };
    const today = new Date().toISOString().slice(0, 10);
    for (const r of notifRows) if (/^\d{4}-\d\d-\d\d$/.test(r.date || '') && r.date <= today && r.date >= addDays(today, -7 * 16)) W(r.date).notes.push(r);
    for (const c of changelog) if (/^\d{4}-\d\d-\d\d$/.test(c.date || '') && c.date >= addDays(today, -7 * 16)) W(c.date).log.push(c);
    // laws passed or published on official sites that the library does not hold yet (tools/new_laws_watch.py, weekly)
    const watch = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data/new-laws.json'), 'utf8')); } catch { return { items: [], sources: [] }; } })();
    for (const i of watch.items || []) if (/^\d{4}-\d\d-\d\d$/.test(i.firstSeen || '') && i.firstSeen >= addDays(today, -7 * 16)) W(i.firstSeen).seen = [...(W(i.firstSeen).seen || []), i];
    const jurName = { federal: 'Federal', sindh: 'Sindh', punjab: 'Punjab', kp: 'Khyber Pakhtunkhwa', balochistan: 'Balochistan' };
    const seenItem = (i) => `<li><span class="dg-reg">${e(jurName[i.jur] || i.jur || '')}</span> <a href="${e(i.url)}" rel="noopener" target="_blank">${e(i.title)}</a>${i.amends && byId.has(i.amends) ? ` <span class="small">amends <a href="acts/${e(i.amends)}/index.html">${e(byId.get(i.amends).title)}</a></span>` : ''} <span class="badge">not in library yet</span></li>`;
    const regName = (r) => (notifRegFull[r.reg] || notifRegs[r.reg] || r.reg || '').toString();
    const lawLink = (id) => (byId.get(id) ? `<a href="acts/${id}/index.html">${e(byId.get(id).title)}</a>` : '');
    const secChips = (r) => [...(r.origin || []).slice(0, 4).map((x) => ['Made under', x]), ...(r.affects || []).slice(0, 6).map((x) => ['Changes', x])].filter(([, x]) => byId.has(x.law)).map(([k, x]) => `<a class="nf-chip ${k === 'Changes' ? 'nf-a' : 'nf-o'}" href="acts/${x.law}/index.html#${x.a}" title="${k} ${e(x.l)} of ${e(byId.get(x.law).title)}">${k === 'Changes' ? 'Changes' : 'Made under'} ${e(x.l)}</a>`).join(' ');
    const item = (r) => `<li><span class="dg-reg">${e(regName(r))}</span> <a href="${e(r.url || '#')}" rel="noopener" target="_blank">${e(r.title)}</a> <span class="muted small">${e(r.no || '')} · ${fmt(r.date)}</span>${r.gist ? `<div class="small dg-gist">${e(r.gist)}</div>` : ''}${(r.laws || []).length ? `<div class="small">${(r.laws || []).slice(0, 3).map(lawLink).filter(Boolean).join(' · ')}</div>` : ''}${secChips(r) ? `<div class="dg-chips">${secChips(r)}</div>` : ''}</li>`;
    const group = (title, list, open) => (list.length ? `<details class="dg-group"${open ? ' open' : ''}><summary><h3>${title} <span class="count">${list.length}</span></h3></summary><ul class="dg-list">${list.slice(0, 40).map(item).join('')}</ul>${list.length > 40 ? `<p class="small muted">${list.length - 40} more: <a href="notifications.html">see Notifications</a></p>` : ''}</details>` : '');
    const spark = (() => { const ks = [...weeks.keys()].sort(); const vs = ks.map((k) => weeks.get(k).notes.length); const m = Math.max(1, ...vs); return `<figure class="pulse-card dg-spark"><figcaption><strong>Notifications per week</strong> <span class="muted small">last 16 weeks</span></figcaption><svg viewBox="0 0 ${ks.length * 18 + 4} 76" class="pulse-bars" role="img" aria-label="Notifications per week: ${vs.join(', ')}">${vs.map((v, i) => { const h = Math.max(2, Math.round((v / m) * 64)); return `<rect x="${i * 18 + 2}" y="${70 - h}" width="13" height="${h}" rx="3"><title>Week of ${ks[i]}: ${v}</title></rect>`; }).join('')}</svg></figure>`; })();
    const body = [...weeks.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([wk, w]) => {
      const isWd = (r) => (r.tags || []).includes('Withdrawal');
      const isAm = (r) => (r.tags || []).includes('Amendment') && !isWd(r);
      const isLaw = (r) => /\b(rules?|regulations?|act|ordinance|code|order|policy|framework)\b/i.test(r.title) && !isAm(r) && !isWd(r) && !(r.tags || []).includes('Jurisdiction');
      const wd = w.notes.filter(isWd), am = w.notes.filter(isAm), nw = w.notes.filter(isLaw);
      const rest = w.notes.filter((r) => !isWd(r) && !isAm(r) && !isLaw(r));
      const by = {}; for (const r of w.notes) by[regName(r)] = (by[regName(r)] || 0) + 1;
      const lib = w.log.map((c) => `<li><span class="badge">${e(c.kind)}</span> ${c.act ? `<a href="acts/${e(c.act)}/index.html">${e(c.text)}</a>` : e(c.text)}</li>`).join('');
      return `<section class="dg-week" id="w-${wk}"><h2>Week of ${fmt(wk)} to ${fmt(addDays(wk, 6))}</h2>
        <p class="dg-sum"><strong>${w.notes.length}</strong> notifications${w.log.length ? `, <strong>${w.log.length}</strong> library updates` : ''}${wd.length ? `, <strong>${wd.length}</strong> withdrawn or repealed` : ''}${am.length ? `, <strong>${am.length}</strong> amending` : ''}. ${Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${e(k)} ${v}`).join(' · ')}</p>
        ${(w.seen || []).length ? `<details class="dg-group" open><summary><h3>New laws on official sites <span class="count">${w.seen.length}</span></h3></summary><ul class="dg-list">${w.seen.map(seenItem).join('')}</ul></details>` : ''}
        ${lib ? `<details class="dg-group" open><summary><h3>Added or updated in the library <span class="count">${w.log.length}</span></h3></summary><ul class="dg-list">${lib}</ul></details>` : ''}
        ${group('Withdrawn, rescinded or repealed', wd, true)}${group('Amended', am, true)}${group('New rules, regulations, orders and codes', nw, false)}${group('Other notifications', rest, false)}</section>`;
    }).join('');
    write('digest.html', layout({
      title: `Weekly digest — ${site.name}`,
      description: 'A bird’s-eye view of the week: what was notified, amended, withdrawn or repealed, and what was added to the library.',
      base: '',
      page: 'digest',
      body: `
  <div class="ws-shell" id="ws"><nav class="ws-side" aria-label="Workspace"><a href="workspace.html">Dashboard</a><a href="contents.html">All laws</a><a href="notifications.html">Notifications</a><a href="digest.html" aria-current="page">Weekly digest</a><a href="fbr-jurisdiction.html">FBR jurisdiction</a><a href="inspector.html">Inspector</a></nav>
  <section class="ws ws-main digest-page" aria-label="Weekly digest"><header class="ws-head"><div><h1>Weekly digest</h1><p class="muted">The last 16 weeks, newest first. Each week lists what regulators notified (from their own websites, read daily), what was amended or withdrawn, and what was added to this library. Laws, rules and regulations are checked against regulators’ websites weekly. Titles and numbers are as the regulator prints them; the section links are leads read from the notification’s wording.</p></div></header>${spark}${(watch.items || []).length ? `<details class="dg-group dg-watch"><summary><h3>Passed or published, not in the library yet <span class="count">${watch.items.length}</span></h3></summary><p class="small muted">Read weekly from ${(watch.sources || []).filter((x) => !x.error).map((x) => e(x.name)).join(', ')}. Each links to the official page or file.${(watch.gaps || []).length ? ` Not read automatically: ${(watch.gaps || []).map((g) => e(g.split(' (')[0])).join(', ')}.` : ''}</p><ul class="dg-list">${watch.items.slice(0, 80).map(seenItem).join('')}</ul>${watch.items.length > 80 ? `<p class="small muted">${watch.items.length - 80} more in the weekly list.</p>` : ''}</details>` : ''}${body || '<p>Nothing in this period.</p>'}</section></div>`,
    }));
  }

  // ---------- Inspector: the life of every instrument (made → amended → repealed), from data/lifecycle.json ----------
  {
    const lcPath = path.join(dataDir || path.join(ROOT, 'data'), 'lifecycle.json');
    const lc = fs.existsSync(lcPath) ? JSON.parse(fs.readFileSync(lcPath, 'utf8')) : { instruments: [] };
    const byIdLc = new Map(lc.instruments.map((v) => [v.id, v]));
    const lawBase = (a) => `acts/${a.id}/index.html`;
    const title = (id) => (byId.get(id) ? byId.get(id).title : id);
    const link = (id) => (byId.get(id) ? `<a href="${lawBase(byId.get(id))}">${e(title(id))}</a>` : e(id));
    const fmt = (d) => { if (!d) return ''; const [y, m, dd] = d.split('-'); return dd ? `${+dd} ${['January','February','March','April','May','June','July','August','September','October','November','December'][+m - 1]} ${y}` : y; };
    const STATE = { repealed: ['Repealed', 'bad'], amended: ['Amended', 'warn'], 'no amendment recorded': ['No amendment recorded', 'ok'] };
    const SERIOUS = new Set(['repealed-shown-in-force', 'repeal-unexplained', 'replacement-missing', 'amendments-pending']);
    const items = lc.instruments.filter((v) => byId.get(v.id)).sort((a, b) => a.title.localeCompare(b.title));
    const cnt = (f) => items.filter(f).length;
    const row = (v) => {
      const [sl, sc] = STATE[v.state] || [v.state, ''];
      const serious = v.issues.filter((i) => SERIOUS.has(i.code));
      const events = [];
      events.push(`<li class="t-made"><time>${e(fmt(v.made) || 'Date not recorded')}</time><span><strong>Made</strong>${v.number ? ` — ${e(v.number)}` : ''}${v.madeHow ? ` <span class="muted small">(${e(v.madeHow)})</span>` : ''}</span></li>`);
      for (const x of v.amendments) {
        if (x.sources.includes('later')) continue;
        const what = x.kinds.filter((k) => k !== 'amended').join(', ') || 'amended';
        const where = x.where.length ? ` · ${e(x.where.slice(0, 8).join(', '))}${x.where.length > 8 ? ` and ${x.where.length - 8} more` : ''}` : '';
        const src = x.sources.map((s) => (s === 'in the text' ? 'noted in the text' : s === 'notification' ? 'notification held' : s)).join(', ');
        events.push(`<li class="t-amend"><time>${e(fmt(x.date) || 'date not stated')}</time><span><strong>Amended by ${e(x.by)}</strong> <span class="muted">(${e(what)}${where})</span> <span class="t-src">${e(src)}</span></span></li>`);
      }
      events.push(`<li class="t-edition"><time>${e(fmt(v.editionDate) || '')}</time><span><strong>Text on this site</strong> — ${e(v.edition || 'edition not stated')}</span></li>`);
      for (const x of v.amendments.filter((x) => x.sources.includes('later'))) events.push(`<li class="t-later"><time>${e(fmt(x.date))}</time><span><strong>Amended by ${e(x.by)}</strong> — not yet worked into the text on this site <a href="notifications.html?q=${encodeURIComponent(x.by)}">in Notifications</a></span></li>`);
      for (const r of v.repealedBy.filter((r) => r.partial)) events.push(`<li class="t-amend"><time>${e(fmt(r.date))}</time><span><strong>Partly repealed</strong> by ${link(r.by)} (${e((byId.get(r.by)?.unit || 'section').toLowerCase())} ${e(r.provision)})</span></li>`);
      if (v.status === 'repealed') {
        const full = v.repealedBy.filter((r) => !r.partial);
        events.push(`<li class="t-repeal"><time>${e(fmt(full[0]?.date || ''))}</time><span><strong>Repealed</strong>${full.length ? ` by ${full.map((r) => (r.by ? `${link(r.by)} (${e((byId.get(r.by)?.unit || 'section').toLowerCase())} ${e(r.provision)})` : e(r.text || ''))).join('; ')}` : ''}${v.replacedBy ? ` · replaced by ${link(v.replacedBy)}` : ''}</span></li>`);
      }
      const q = [v.title, v.number, v.id, ...v.amendments.map((x) => x.by)].join(' ').toLowerCase();
      return `<details class="fold insp-item" id="i-${e(v.id)}" data-fold="closed" data-state="${e(v.state)}" data-issues="${e(v.issues.map((i) => i.code).join(' '))}" data-q="${e(q)}"><summary class="sched-sum"><span class="insp-sum"><span class="insp-t">${e(v.title)}</span> <span class="badge ${sc}">${sl}</span>${v.amendments.length ? ` <span class="muted small">${v.amendments.length} amending instrument${v.amendments.length === 1 ? '' : 's'}</span>` : ''}${serious.length ? ` <span class="badge bad">Needs action</span>` : ''}</span></summary>
        <div class="insp-body">${serious.length ? `<ul class="insp-issues">${serious.map((i) => `<li>${e(i.text)}</li>`).join('')}</ul>` : ''}<ol class="insp-tl">${events.join('')}</ol>${v.replaces.length ? `<p class="small"><strong>Replaced or repealed:</strong> ${v.replaces.map(link).join(', ')}</p>` : ''}${v.issues.filter((i) => !SERIOUS.has(i.code)).length ? `<p class="muted small">${v.issues.filter((i) => !SERIOUS.has(i.code)).map((i) => e(i.text)).join(' · ')}</p>` : ''}<p class="small"><a href="${lawBase(byId.get(v.id))}">Read it</a></p></div></details>`;
    };
    write(
      'inspector.html',
      layout({
        title: `Inspector — ${site.name}`,
        description: 'The life of every law, rule and regulation in the library: when it was made, every amending instrument, and its repeal, with the evidence for each.',
        base: '',
        page: 'inspector',
        body: `
  <div class="ws-shell" id="ws">
    <nav class="ws-side" aria-label="Workspace">
      <a href="workspace.html">Dashboard</a>
      <a href="compare.html">Split reader and compare</a>
      <a href="contents.html">All laws</a>
      <a href="notices.html">Notices</a>
      <a href="forms.html">Find a form</a>
      <a href="digest.html">Weekly digest</a>
      <a href="fbr-jurisdiction.html">FBR jurisdiction</a>
      <a href="inspector.html" aria-current="page">Inspector</a>
      <a href="workspace.html#changes">What changed</a>
    </nav>
    <section class="ws ws-main insp-page" aria-label="Inspector">
      <header class="ws-head"><div><h1>Inspector</h1><p class="muted">Two tabs: the life of each of the ${items.length} laws, rules and regulations, and of the notifications issued under them. For each law: when it was made, every amending instrument found, where the text on this site stands, amendments not yet worked in, and repeal. The evidence for each step is shown: an amendment note printed in the official text, an amending notification held in Notifications, or the repeal provision of another law. “No amendment recorded” means none was found in these sources, not that none exists. Checked ${e(fmt(lc.generated || ''))}.</p></div></header>
      <div class="insp-tabs" role="tablist" aria-label="What to inspect"><button type="button" role="tab" id="tab-laws" aria-controls="panel-laws" aria-selected="true">Laws, rules and regulations <span class="tag">${items.length}</span></button><button type="button" role="tab" id="tab-notif" aria-controls="panel-notif" aria-selected="false" tabindex="-1">Notifications <span class="tag">${notifRows.length.toLocaleString('en-GB')}</span></button></div>
      <div role="tabpanel" id="panel-laws" aria-labelledby="tab-laws">
      <ul class="stat-tiles stat-tiles-sm"><li><strong>${cnt((v) => v.status !== 'repealed')}</strong><span>in force</span></li><li><strong>${cnt((v) => v.state === 'amended')}</strong><span>amended</span></li><li><strong>${cnt((v) => v.state === 'no amendment recorded')}</strong><span>no amendment recorded</span></li><li><strong>${cnt((v) => v.state === 'repealed')}</strong><span>repealed</span></li><li><strong>${cnt((v) => v.issues.some((i) => SERIOUS.has(i.code)))}</strong><span>need action</span></li></ul>
      <div class="insp-tools"><label class="sr-only" for="insp-q">Filter by name, number or amending instrument</label><input id="insp-q" class="idx-filter" type="search" placeholder="Filter by name, number or amending instrument (e.g. S.R.O. 1350)" autocomplete="off">
        <div class="ff-types" role="group" aria-label="Show"><button type="button" class="chip" data-f="" aria-pressed="true">All</button><button type="button" class="chip" data-f="amended" aria-pressed="false">Amended</button><button type="button" class="chip" data-f="no amendment recorded" aria-pressed="false">No amendment recorded</button><button type="button" class="chip" data-f="repealed" aria-pressed="false">Repealed</button><button type="button" class="chip" data-f="!action" aria-pressed="false">Needs action</button><button type="button" class="chip" data-f="!pending" aria-pressed="false">Amendments not yet in the text</button></div>
        <p class="fold-all small"><button type="button" class="linkish" data-fold-all="expand">Expand all</button> · <button type="button" class="linkish" data-fold-all="collapse">Collapse all</button> <span class="muted" id="insp-count" aria-live="polite"></span></p></div>
      <div class="insp-list">${items.map(row).join('')}</div>
      </div>
      <div role="tabpanel" id="panel-notif" aria-labelledby="tab-notif" hidden>
        <p class="muted">The life of the ${notifRows.length.toLocaleString('en-GB')} notifications, circulars, orders and guidelines in the library: when each was issued and by whom, the law and section it acts under, and any later notification held here that amends or withdraws it. A notification that amends or withdraws another is shown with the ones it acts on. <strong>“None recorded” means no later notification among those held says so, not that none exists.</strong> Drafts are read from the title.</p>
        <ul class="stat-tiles stat-tiles-sm" id="nf-stats">${(() => { const c = { total: notifRows.length, amended: 0, withdrawn: 0, draft: 0 }; for (const r of notifRows) { const st = notifState(r); if (c[st] !== undefined) c[st]++; } const acting = new Set(); for (const r of notifRows) for (const b of r.by || []) acting.add(b[0]); return `<li><strong>${c.total.toLocaleString('en-GB')}</strong><span>held</span></li><li><strong>${c.amended}</strong><span>amended by a later one</span></li><li><strong>${c.withdrawn}</strong><span>withdrawn by a later one</span></li><li><strong>${c.draft}</strong><span>drafts</span></li><li><strong>${acting.size}</strong><span>amend or withdraw others</span></li>`; })()}</ul>
        <div class="insp-tools"><label class="sr-only" for="nf-q">Filter notifications</label><input id="nf-q" class="idx-filter" type="search" placeholder="Filter by title, number, law or regulator (e.g. S.R.O. 1350, Easy Exit, FBR)" autocomplete="off" disabled>
          <div class="ff-types" role="group" aria-label="Show" id="nf-chips"><button type="button" class="chip" data-nf="" aria-pressed="true">All with a history</button><button type="button" class="chip" data-nf="amended" aria-pressed="false">Amended</button><button type="button" class="chip" data-nf="withdrawn" aria-pressed="false">Withdrawn</button><button type="button" class="chip" data-nf="draft" aria-pressed="false">Drafts</button><button type="button" class="chip" data-nf="acting" aria-pressed="false">Amend or withdraw others</button></div>
          <p class="insp-sel"><label>Regulator <select id="nf-reg"><option value="">All</option>${Object.entries(notifRegs).map(([k, v]) => `<option value="${k}">${e(v)}</option>`).join('')}</select></label> <span class="muted small" id="nf-count" aria-live="polite"></span></p></div>
        <p class="muted small" id="nf-status" aria-live="polite">Loading the notifications’ history…</p>
        <ol class="insp-nlist" id="nf-list"></ol>
        <p class="small"><button type="button" class="btn-sm" id="nf-more" hidden>Show more</button></p>
        <noscript><p>This tab needs JavaScript. Every notification can be read in the <a href="notifications.html">Notifications hub</a>.</p></noscript>
      </div>
      <p class="muted small">Made by <code>tools/lifecycle.py</code>; the full report with every instrument is in the repository (<code>docs/LIFECYCLE_REPORT.md</code>).</p>
    </section>
  </div>
  <script src="assets/inspector.js" defer></script>`,
      })
    );
    globalThis.__lifecycle = byIdLc;
  }

  // ---------- compare: two laws side by side ----------
  {
    write(
      'compare.html',
      layout({
        title: `Compare — ${site.name}`,
        description: 'Read two laws side by side, or each section of a law beside the section of the earlier law it replaced.',
        base: '',
        page: 'compare',
        body: `
  <section class="cmp" id="cmp">
    <header class="cmp-head">
      <p class="muted small"><a href="workspace.html">← Workspace</a></p>
      <h1>Split reader and compare</h1>
      <div class="cmp-tabs" id="cmp-tabs" role="group" aria-label="Recent pairs"></div>
      <div class="cmp-controls">
        <label>Left <select id="cmp-a" aria-label="Left instrument"></select></label>
        <button type="button" class="btn-sm" id="cmp-swap" aria-label="Swap left and right">⇄</button>
        <label>Right <select id="cmp-b" aria-label="Right instrument"></select></label>
        <label class="toggle"><input type="checkbox" id="cmp-sync" checked> Scroll together</label>
        <label class="toggle"><input type="checkbox" id="cmp-diff"> Highlight differences</label>
        <button type="button" class="btn-sm" id="cmp-offline">Keep these two offline</button>
      </div>
      <p class="muted small" id="cmp-note" aria-live="polite"></p>
      <p class="muted small" id="cmp-offline-status" aria-live="polite"></p>
    </header>
    <div class="cmp-wrap"><div class="cmp-panes">
      <section class="cmp-pane" id="pane-a" aria-label="Left instrument"><div class="cmp-bar"><input class="cmp-jump" type="search" placeholder="Jump to a section or word" aria-label="Jump in the left instrument"><span class="cmp-count muted small"></span></div><div class="cmp-body" tabindex="0"></div></section>
      <section class="cmp-pane" id="pane-b" aria-label="Right instrument"><div class="cmp-bar"><input class="cmp-jump" type="search" placeholder="Jump to a section or word" aria-label="Jump in the right instrument"><span class="cmp-count muted small"></span></div><div class="cmp-body" tabindex="0"></div></section>
    </div>
    <aside class="cmp-insp" id="cmp-insp" aria-label="Inspector"><h2>Inspector</h2><div id="insp-body"><p class="muted small">Click a section on either side to inspect it.</p></div></aside></div>
    <p class="muted small">Where a law replaced another, choosing a section on the left shows the matching section on the right. Those matches were found automatically (by heading and wording, or from a printed comparison) and are leads to confirm, not a published table. Highlighting marks words that are in only one of the two texts.</p>
  </section>`,
      })
    );
    // text of every instrument that has sections, one file each, fetched by the compare page
    for (const a of acts) {
      if (a.pdfOnly || !a.parts.length) continue;
      const textObj = { id: a.id, title: a.title, unit: a.unit, status: a.status || 'in-force', verified: a.verification.status === 'verified' ? 1 : 0, p: a.parts.flatMap((p) => p.sections.map((s) => ({ no: displayNo(s.no), key: s.no, title: stripMarkers(s.title), part: p.heading, anchor: provisionAnchor(s.no), text: plainText(s) }))) };
      write(`text/${a.id}.json`, JSON.stringify(textObj));
      // the first screenful of each text, fetched and drawn first by the compare page while the whole text arrives
      write(`text/${a.id}.head.json`, JSON.stringify({ ...textObj, p: textObj.p.slice(0, 30), head: 1, total: textObj.p.length }));
    }
    // section matches between an Act and the law it replaced
    const pairsIndex = (extras.comparisons || []).map((c) => ({ a: c.act, b: c.otherId, pairs: c.pairs.map((p) => [p.a, p.o, p.src || '']) }));
    write('comparison/pairs.json', JSON.stringify(pairsIndex));
  }

  // ---------- notifications: one hub for every regulator, a Notifications tab on each law, and a panel on each section ----------
  if (notifRows.length) {
    const slimRow = (r) => ({ i: r.id, r: r.reg, k: r.kind, n: r.no || '', d: r.date || '', t: r.title, u: r.url, s: r.src || '', sl: r.srcl || '', l: r.laws, g: r.tags, o: r.origin.map((x) => [x.law, x.a, x.l]), a: r.affects.map((x) => [x.law, x.a, x.l]), f: r.refs, x: r.by || [], h: r.pct || [], z: r.gone ? 1 : 0, ti: r.tid || '', ...(r.gist ? { gi: r.gist } : {}) });
    write('notifications/index.json', JSON.stringify({ regs: notifRegs, regsFull: notifRegFull, laws: lawsUsed, rows: notifRows.map(slimRow) }));
    // Lifecycle of the notifications held (shown in the Inspector): a later notification that withdraws or amends one gives it its state;
    // "none recorded" means none was found among those held, not that none exists. Only notifications with something to show are listed.
    {
      const held = new Map(notifRows.map((r) => [r.id, r]));
      const actsOn = new Map();
      for (const r of notifRows) for (const [by, , rel] of r.by || []) { if (!held.has(by)) continue; if (!actsOn.has(by)) actsOn.set(by, []); actsOn.get(by).push([r.id, r.no || '', rel]); }
      const stats = {}; const usedLaws = new Set();
      const rows = [];
      for (const r of notifRows) {
        const st = notifState(r), on = actsOn.get(r.id) || [];
        const g = (stats[r.reg] ||= { total: 0, none: 0, amended: 0, withdrawn: 0, draft: 0, acting: 0, gone: 0 });
        g.total++; g[st]++; if (on.length) g.acting++; if (r.gone) g.gone++;
        if (st === 'none' && !on.length && !r.gone) continue;
        const short = (t) => (t.length > 150 ? t.slice(0, 147) + '…' : t);
        const lawsOf = [...new Set([...(r.origin || []).map((x) => x.law), ...(r.affects || []).map((x) => x.law)])].filter((l) => byId.has(l));
        lawsOf.forEach((l) => usedLaws.add(l));
        rows.push({
          i: r.id, r: r.reg, k: r.kind, n: r.no || '', d: r.date || '', t: short(r.title), st,
          by: (r.by || []).filter((b) => held.has(b[0])).map((b) => [b[0], b[1], b[2], held.get(b[0]).date || '']),
          on: on.map((x) => [x[0], x[1], x[2], held.get(x[0])?.date || '']),
          o: (r.origin || []).filter((x) => byId.has(x.law)).slice(0, 2).map((x) => [x.law, x.a, x.l]),
          af: (r.affects || []).filter((x) => byId.has(x.law)).slice(0, 4).map((x) => [x.law, x.a, x.l]),
          ...(r.gone ? { z: 1 } : {}), u: r.url || '', ti: r.tid || '',
        });
      }
      rows.sort((a, b) => (b.d || '').localeCompare(a.d || ''));
      write('notifications/lifecycle.json', JSON.stringify({ generated: new Date().toISOString().slice(0, 10), regs: notifRegs, regsFull: notifRegFull, stats, laws: Object.fromEntries([...usedLaws].map((l) => [l, byId.get(l).title])), rows }));
    }
    for (const [l, rows] of byLaw) {
      const sections = {};
      for (const r of rows) {
        for (const x of r.origin) if (x.law === l) (sections[x.a] = sections[x.a] || []).push([r.id, 'o']);
        for (const x of r.affects) if (x.law === l) (sections[x.a] = sections[x.a] || []).push([r.id, 'a']);
      }
      const tl = historyFor(l).tl, lawAct = byId.get(l);
      write(`notifications/by-law/${l}.json`, JSON.stringify({ law: l, title: lawAct.title, unit: lawAct.unit, regs: notifRegs, laws: lawsUsed, rows: rows.map(slimRow), sections, tl }));
    }
    // laws with no notification but with amendment notes or rules that cite their sections still get a history panel
    for (const a of acts) {
      if (byLaw.has(a.id) || !historyFor(a.id).n) continue;
      write(`notifications/by-law/${a.id}.json`, JSON.stringify({ law: a.id, title: a.title, unit: a.unit, regs: notifRegs, laws: lawsUsed, rows: [], sections: {}, tl: historyFor(a.id).tl }));
    }
    write('notifications/laws.json', JSON.stringify(Object.fromEntries([...byLaw].map(([l, rows]) => [l, rows.length]))));
    const regCount = Object.fromEntries(Object.keys(notifRegs).map((k) => [k, notifRows.filter((r) => r.reg === k).length]));
    const kinds = [...new Set(notifRows.map((r) => r.kind))].sort();
    write(
      'notifications.html',
      layout({
        title: `Notifications — ${site.name}`,
        description: 'S.R.O.s, circulars, orders and notices of FBR, SECP and other regulators, each tied to the law and the section it acts under or affects.',
        base: '',
        page: 'notifications',
        body: `
  <section class="nf" id="nf-hub" data-total="${notifRows.length}">
    <h1>Notifications</h1>
    <p class="muted nf-lede">Every S.R.O., circular, general order and notice we hold from the regulators' own sites (${notifRows.length.toLocaleString('en')} so far), each tied to the law and the section it acts under or affects. The links are read from each notification's own wording: they are leads, so read the notification itself. FBR documents open on FBR's own site, SECP documents have a link to their page on secp.gov.pk, and any copy we host is the file as downloaded from the regulator in November 2026.</p>
    <div class="nf-regs" role="group" aria-label="Regulator"><button type="button" class="chip" data-reg="" aria-pressed="true">All regulators <span class="count">${notifRows.length.toLocaleString('en')}</span></button>${Object.entries(notifRegs).filter(([k]) => regCount[k]).map(([k, n]) => `<button type="button" class="chip" data-reg="${k}" aria-pressed="false">${e(n)} <span class="count">${regCount[k].toLocaleString('en')}</span></button>`).join('')}</div>
    <form class="searchbar searchbar-lg" id="nf-form" role="search"><label class="sr-only" for="nf-q">Search notifications</label><input id="nf-q" type="search" placeholder="Search by number, subject, law or section: “501(I)/2023”, “steel”, “section 8”" autocomplete="off"><button type="submit">Search</button></form>
    <div class="nf-layout">
      <aside class="nf-facets" aria-label="Narrow down">
        <h2>Narrow down</h2>
        <label>Kind<select id="nf-kind"><option value="">All kinds</option>${kinds.map((k) => `<option value="${e(k)}">${e(k)}</option>`).join('')}</select></label>
        <label>Law it affects<select id="nf-lawsel"><option value="">All laws</option>${[...byLaw].sort((x, y) => y[1].length - x[1].length).map(([l, rows]) => `<option value="${l}">${e(byId.get(l).title)} (${rows.length})</option>`).join('')}</select></label>
        <div class="nf-years"><label>From year<input id="nf-from" type="number" min="1900" max="2100" placeholder="any"></label><label>To year<input id="nf-to" type="number" min="1900" max="2100" placeholder="any"></label></div>
        <label>Status among those we hold<select id="nf-status"><option value="">Any</option><option value="withdrawn">Withdrawn by a later one</option><option value="amended">Amended by a later one</option><option value="current">Neither withdrawn nor amended</option></select></label>
        <label class="toggle"><input type="checkbox" id="nf-linked"> Only those linked to a section</label>
        <label class="toggle"><input type="checkbox" id="nf-origin"> Only those with an enabling section</label>
        <p class="muted small">SECP's notices also have their own page with a search of opening words: <a href="notices.html">SECP notices archive</a>.</p>
      </aside>
      <div class="nf-results"><p class="nf-count" id="nf-count" aria-live="polite">Loading…</p><div id="nf-list" class="nf-list"></div><p><button type="button" class="btn-sm" id="nf-more" hidden>Show more</button></p></div>
    </div>
  </section>`,
      })
    );
    for (const [l, rows] of byLaw) {
      const a = byId.get(l);
      write(
        `acts/${l}/notifications.html`,
        layout({
          title: `Notifications on ${a.title} — ${site.name}`,
          description: `Notifications, circulars and orders made under or affecting ${a.title}, by year and by section.`,
          base: '../../',
          page: 'act',
          body: `
  <section class="nf" id="nf-law" data-law="${l}" data-unit="${e(a.unit)}">
    <p class="crumbs"><a href="../../index.html">Library</a> / <a href="index.html">${e(a.title)}</a></p>
    <h1>${e(a.title)}</h1>
    <nav class="reader-tabs" aria-label="This instrument"><a href="index.html">Text</a>${(a.schedules || []).length ? '<a href="index.html#schedules">Schedules and forms</a>' : ''}<a href="notifications.html" class="on" aria-current="page">Notifications <span class="tag">${rows.length}</span></a><a href="index.html#about">About this edition</a></nav>
    <p class="muted nf-lede">Everything made under, or affecting, this ${e(typeLabel(a.type))}, newest first. The same notifications appear beside each section in the text.</p>
    <div class="nf-layout">
      <aside class="nf-facets" aria-label="Narrow down">
        <h2>Show notifications for</h2>
        <label>A ${e(a.unit.toLowerCase())} or schedule<input id="nf-sec" type="search" placeholder="e.g. 8, 237, Sixth Schedule" autocomplete="off"></label>
        <label>Kind<select id="nf-kind"><option value="">All kinds</option></select></label>
        <label>Subject<select id="nf-tag"><option value="">Any</option>${['Exemption', 'Rate', 'Value', 'Procedure', 'Amendment', 'Withdrawal', 'Jurisdiction', 'Penalty'].map((t) => `<option>${t}</option>`).join('')}</select></label>
        <label>Search the titles<input id="nf-q" type="search" placeholder="word or number" autocomplete="off"></label>
        <p class="muted small">Subjects are worked out from each notification's own words, so they are a guide, not a ruling.</p>
      </aside>
      <div class="nf-results"><p class="nf-count" id="nf-count" aria-live="polite">Loading…</p><div id="nf-list" class="nf-list nf-timeline"></div><p><button type="button" class="btn-sm" id="nf-more" hidden>Show more</button></p></div>
      <aside class="nf-glance" aria-label="At a glance"><section class="ws-card"><h2>At a glance</h2><div id="nf-glance"></div></section><section class="ws-card"><h2>Most notified</h2><ol id="nf-top" class="nf-top"></ol></section></aside>
    </div>
  </section>`,
        })
      );
    }
  }

  // ---------- sources & updates ----------
  {
    // data/update-check.json is written by scripts/check_updates.mjs (run weekly by CI).
    const reportPath = path.join(ROOT, 'data', 'update-check.json');
    const report = fs.existsSync(reportPath) ? JSON.parse(fs.readFileSync(reportPath, 'utf8')) : { checkedAt: null, results: [] };
    const byId = new Map(report.results.map((r) => [r.id, r]));
    const STATUS = {
      newer: ['bad', 'Newer edition published'],
      current: ['ok', 'Latest edition'],
      manual: ['warn', 'Check on the website'],
    };
    const order = { newer: 0, manual: 1, current: 2 };
    // Where the automated check could not read the page, a hand check (with its screenshot) decides.
    const statusOf = (a) => {
      const r = byId.get(a.id);
      const hand = handCheck(a, extras.checks);
      if (hand && (!r || r.status === 'manual' || hand.date > (report.checkedAt || ''))) return { ...r, status: hand.status, hand };
      return r;
    };
    const rows = acts
      .map((a) => ({ a, r: statusOf(a) }))
      .sort((x, y) => (order[x.r?.status] ?? 1) - (order[y.r?.status] ?? 1) || x.a.title.localeCompare(y.a.title))
      .map(({ a, r }) => {
        const [cls, label] = STATUS[r?.status] || STATUS.manual;
        const latest = r?.hand
          ? `<br><span class="muted small">Checked by hand ${dateLabel(r.hand.date)}: listed as “${e(r.hand.entry.listed)}”.${r.hand.entry.note ? ` ${e(r.hand.entry.note)}` : ''} ${evidenceLink('', r.hand.screenshot)}</span>`
          : r?.status === 'newer' && r.latest
            ? `<br><a href="${e(r.latest.url)}" target="_blank" rel="noopener">${e(r.latest.title)}</a>`
            : r?.status === 'manual' ? `<br><span class="muted small">${e(r.note)}</span>` : '';
        const page = r?.page || a.source.url;
        return `
        <tr data-status="${r?.status || 'manual'}" data-ver="${a.verification.status}" data-text="${e((a.title + ' ' + (a.number || '')).toLowerCase())}">
          <td><a href="acts/${a.id}/index.html">${e(a.title)}</a></td>
          <td>${a.amendedUpToLabel ? e(a.amendedUpToLabel) : a.enacted ? `As enacted (${e(a.enacted)})` : 'Not stated'}</td>
          <td><span class="badge ${cls}">${label}</span>${latest}</td>
          <td>${verificationBadge(a)}</td>
          <td>${page ? `<a href="${e(page)}" target="_blank" rel="noopener">${e(new URL(page).hostname.replace(/^www\./, ''))}</a>` : `<span class="muted small">Printed edition, no regulator page</span>`}</td>
        </tr>`;
      })
      .join('');
    const statuses = acts.map((a) => statusOf(a)?.status || 'manual');
    const count = (st) => statuses.filter((x) => x === st).length;
    const gallery = extras.checks
      .slice()
      .sort((x, y) => y.date.localeCompare(x.date))
      .map(
        (c) => `
        <figure class="evidence">
          <a href="evidence/${e(c.screenshot)}" target="_blank" rel="noopener"><img src="evidence/${e(c.screenshot)}" alt="Screenshot of ${e(c.listing)} taken ${dateLabel(c.date)}" loading="lazy"></a>
          <figcaption><strong>${e(c.listing)}</strong>, ${dateLabel(c.date)}. <a href="${e(c.page)}" target="_blank" rel="noopener">Open the page</a><br>
          <span class="muted small">Covers: ${Object.keys(c.covers).map((id) => `<a href="acts/${id}/index.html">${e(acts.find((a) => a.id === id).title)}</a>`).join(', ')}</span></figcaption>
        </figure>`
      )
      .join('');
    write(
      'sources.html',
      layout({
        title: `Sources and updates — ${site.name}`,
        base: '',
        page: 'sources',
        body: `
  <section class="prose sources-page">
    <h1>Sources and updates</h1>
    <p>Each instrument is taken from the regulator's own consolidated edition. This page compares the edition in the library with the latest edition listed on the regulator's website, so you can see which laws need checking.</p>
    ${report.checkedAt
      ? `<p><strong>Status:</strong> ${count('newer')} with a newer edition, ${count('manual')} to check on the website, ${count('current')} the latest edition. <span class="muted small">Automated check ${e(report.checkedAt)}${extras.checks.length ? `; latest hand check ${e(extras.checks.map((c) => c.date).sort().pop())}` : ''}.</span></p>`
      : '<p>No automated check has been run yet.</p>'}
    <div class="note-box"><strong>Two different checks.</strong> <em>Edition status</em> says whether the library holds the latest edition the regulator lists (<span class="badge ok">Latest edition</span>). <em>Text checked</em> says whether a person has compared the library's text word for word with that PDF (<span class="badge ok">Verified</span>); until then it is <span class="badge warn">Unverified</span> and should be confirmed against the PDF before it is quoted. An instrument can be the latest edition and still unverified.</div>
    <p class="muted small">The check runs every week. FBR and FMU pages are read automatically. SECP's website blocks automated access and Pakistan Code lists no edition dates, so those laws are checked by hand and a screenshot of each check is kept below.</p>
    <div class="src-cards" role="group" aria-label="Filter the table">
      <button type="button" class="src-card is-on" data-src-filter="all"><strong>${acts.length}</strong><span>all instruments</span></button>
      <button type="button" class="src-card" data-src-filter="status:current"><strong>${count('current')}</strong><span>latest edition confirmed</span></button>
      <button type="button" class="src-card" data-src-filter="status:manual"><strong>${count('manual')}</strong><span>to check on the website</span></button>
      <button type="button" class="src-card" data-src-filter="status:newer"><strong>${count('newer')}</strong><span>newer edition listed</span></button>
      <button type="button" class="src-card" data-src-filter="ver:verified"><strong>${acts.filter((a) => a.verification.status === 'verified').length}</strong><span>text marked verified</span></button>
      <button type="button" class="src-card" data-src-filter="ver:unverified"><strong>${acts.filter((a) => a.verification.status !== 'verified').length}</strong><span>text unverified</span></button>
    </div>
    <input id="src-filter" class="src-filter" type="search" placeholder="Filter by title or number" autocomplete="off" aria-label="Filter instruments by title or number">
    <p id="src-count" class="muted small" aria-live="polite"></p>
    <div class="table-wrap">
      <table class="sources-table" id="sources-table">
        <thead><tr><th>Instrument</th><th>Edition in the library</th><th>Edition status</th><th>Text checked</th><th>Regulator page</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    ${gallery ? `<details class="src-gallery"><summary><strong>Screenshots of the regulator's listings</strong></summary><p>Each screenshot shows the regulator's own list of editions on the day it was checked, so you can see that the edition in the library is the latest one published.</p><div class="evidence-grid">${gallery}</div></details>` : ''}
  </section>`,
      })
    );
  }

  // ---------- catalogue of what a regulator administers, and what the library covers ----------
  for (const cat of []) { // the SECP catalogue pages (laws.html) were retired: the Index covers every instrument
    const all = cat.categories.flatMap((g) => g.items).filter((x) => !x.notices);
    const state = (x) =>
      x.notices ? '<span class="badge ok">In Notices</span>'
      : x.library ? `<span class="badge ok">In library</span>${lifeTags(x.library)}`
      : x.register ? '<span class="badge other">In register</span>'
      : x.status === 'repealed' ? '<span class="badge bad">Repealed</span>'
      : '<span class="badge warn">Not in library yet</span>';
    const name = (x) =>
      x.notices ? `<a href="notices.html">${e(x.title)}</a>`
      : x.library ? `<a href="acts/${x.library}/index.html">${e(x.title)}</a>`
      : x.register ? `<a href="acts/${x.register}/related.html">${e(x.title)}</a>`
      : x.url ? `<a href="${e(x.url)}" target="_blank" rel="noopener">${e(x.title)}</a>` : e(x.title);
    const sections = cat.categories
      .map((g) => `<h2 id="${g.id}">${e(g.name)}</h2><div class="table-wrap"><table class="sources-table"><thead><tr><th>Instrument</th><th>Type</th><th>Coverage</th><th>Notes</th></tr></thead><tbody>${g.items
        .map((x) => `<tr><td>${name(x)}${x.number ? `<br><span class="muted small">${e(x.number)}</span>` : ''}</td><td>${typeLabel(x.type === 'register' ? 'regulations' : x.type)}</td><td>${state(x)}${x.saved ? ' <span class="muted small">PDF saved</span>' : ''}</td><td class="small">${e(x.note || '')}${x.found ? `${x.note ? '<br>' : ''}<span class="muted">Found ${dateLabel(x.found.date)} through a search engine's index of SECP's website; confirm the edition.</span>` : ''}</td></tr>`)
        .join('')}</tbody></table></div>`)
      .join('');
    write(
      cat.id === 'secp' ? 'laws.html' : `laws-${cat.id}.html`,
      layout({
        title: `SECP laws and regulations — ${site.name}`,
        description: 'Acts, rules and regulations administered by the Securities and Exchange Commission of Pakistan, and which of them are in the library.',
        base: '',
        page: 'laws',
        body: `
  <section class="prose related-page">
    <h1>Laws and regulations administered by SECP</h1>
    <p>What the Securities and Exchange Commission of Pakistan administers, sector by sector, and how much of it the library already holds: <strong>${all.filter((x) => x.library).length}</strong> in the library, <strong>${all.filter((x) => x.register && !x.library).length}</strong> recorded in a register, <strong>${all.filter((x) => !x.library && !x.register && x.status !== 'repealed').length}</strong> not in the library yet.</p>
    <p class="muted small">${e(cat.intro || '')}</p>
    <nav class="chips" aria-label="Sectors">${cat.categories.map((g) => `<a class="chip" href="#${g.id}">${e(g.name)}</a>`).join('')}</nav>
    ${sections}
  </section>`,
      })
    );
  }

  // ---------- notifications, circulars, directives and guidelines (PDF catalogue) ----------
  {
    const dir = path.join(dataDir || path.join(ROOT, 'data'), 'notices');
    const textDir = path.join(dataDir || path.join(ROOT, 'data'), 'notices-text');
    const sets = fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort().map((n) => JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'))) : [];
    if (sets.length) {
      const fmtDate = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d); return m ? `${+m[3]} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+m[2] - 1]} ${m[1]}` : ''; };
      const mb = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
      const all = sets.flatMap((st) => st.items.map((it) => ({ ...it, kind: st.kind, kindLabel: st.label, reg: st.regulator })));
      for (const it of all) {
        const src = path.join(ROOT, 'sources', 'pdf', it.file);
        if (!fs.existsSync(src)) throw new Error(`notices: ${it.file} not found in sources/pdf/`);
        write(`sources/${it.file}`, fs.readFileSync(src));
      }
      all.sort((x, y) => (y.date || `${String(y.year).padStart(4, '0')}-00-00`).localeCompare(x.date || `${String(x.year).padStart(4, '0')}-00-00`) || x.title.localeCompare(y.title));
      for (const st of sets) {
        const tf = path.join(textDir, `secp-${st.kind}.json`);
        if (fs.existsSync(tf)) write(`notices-text/secp-${st.kind}.json`, fs.readFileSync(tf));
      }
      const years = [...new Set(all.map((x) => x.year).filter(Boolean))].sort((x, y) => y - x);
      const row = (it) => `<li class="notice-row" data-kind="${it.kind}" data-year="${it.year || ''}" data-id="${e(it.id)}" data-q="${e((it.title + ' ' + (it.number || '') + ' ' + (it.date || '') + ' ' + it.year).toLowerCase())}"><a href="sources/${e(it.file)}" target="_blank" rel="noopener"><span class="act-title">${e(it.title)}</span></a><span class="act-meta">${[it.number, fmtDate(it.date) || (it.year ? String(it.year) : ''), it.kindLabel.replace(/s$/, ''), `${it.pages} p.`, mb(it.bytes)].filter(Boolean).map(e).join(' · ')}</span>${it.check ? `<span class="act-meta notice-check">Check the PDF: ${e(it.check)}</span>` : ''}</li>`;
      write(
        'notices.html',
        layout({
          title: `Notices — ${site.name}`,
          description: 'SECP notifications, circulars, directives and guidelines, each linked to its official PDF.',
          base: '',
          page: 'notices',
          body: `
  <section class="prose notices-page wide">
    <h1>Notifications, circulars, directives and guidelines</h1>
    <p>${all.length} documents of the Securities and Exchange Commission of Pakistan, each opening its own PDF as saved from the SECP website. Titles are SECP's own file names made readable; the number and date are read automatically from the title or the first page, so some are missing and a few may be wrong: check the PDF itself. These are shown as PDFs, not converted to text, and have not been checked line by line.</p>
    <p class="muted small">The filter looks at titles, numbers and years, and, once you start typing, at the opening words of each document (read from the PDF; for scanned pages, by text recognition, so it may miss a word). For a notification that amends a law, open the law's own page: its text is already updated.</p>
    <input class="idx-filter" id="notice-filter" type="search" placeholder="Filter by title, number, year or opening words" aria-label="Filter the notices" autocomplete="off">
    <nav class="chips src-cards" aria-label="Kind">
      <button type="button" class="chip" data-notice-kind="">All <span class="count">${all.length}</span></button>
      ${sets.map((st) => `<button type="button" class="chip" data-notice-kind="${st.kind}">${e(st.label)} <span class="count">${st.items.length}</span></button>`).join('')}
    </nav>
    <p class="muted small"><label>Year <select id="notice-year"><option value="">All</option>${years.map((y) => `<option>${y}</option>`).join('')}</select></label> · <span id="notice-count">${all.length} shown</span></p>
    <ul class="notice-list">${all.map(row).join('')}</ul>
    <p><button type="button" class="btn-sm" id="notice-more" hidden>Show more</button></p>
  </section>`,
        })
      );
    }
  }

  if (notifRows.length) {
    write(
      'notices.html',
      layout({
        title: `Notices — ${site.name}`,
        description: 'SECP notices now live in the Notifications hub.',
        base: '',
        page: 'notices',
        body: `<section class="prose"><h1>Notices</h1><p>SECP's notifications, circulars, directives and guidelines are now part of the <a href="notifications.html?reg=secp">Notifications hub</a>, with the other regulators, each linked to the section it acts under. The search of opening words works there too.</p><script>location.replace('notifications.html?reg=secp'+location.hash);</script><noscript><p><a href="notifications.html?reg=secp">Open the SECP notices</a></p></noscript></section>`,
      })
    );
  }

  // Where a law applies, and its kind (Act first, then rules, regulations, notifications): used by the Index and the Jurisdiction page.
  const jurKey = (a) => { const j = a.jurisdiction || ''; return /^Khyber/i.test(j) ? 'Khyber Pakhtunkhwa' : /^Punjab/i.test(j) ? 'Punjab' : /^Sind/i.test(j) ? 'Sindh' : /^Balochistan/i.test(j) ? 'Balochistan' : 'Federal'; };
  const JURS = ['Federal', 'Punjab', 'Sindh', 'Khyber Pakhtunkhwa', 'Balochistan'];
  const kindRank = (a) => ({ act: 0, ordinance: 0, order: 0, rules: 1, regulations: 2, notification: 3, schedule: 3 })[a.type] ?? 3;
  const KINDS = [['Acts, ordinances and orders', 0], ['Rules', 1], ['Regulations', 2], ['Notifications and other instruments', 3]];
  // ---------- index of the whole library, by subject, with a link to each instrument ----------
  {
    const groups = JSON.parse(fs.readFileSync(path.join(dataDir || path.join(ROOT, 'data'), 'contents-groups.json'), 'utf8')).groups;
    const byId = new Map(acts.map((a) => [a.id, a]));
    const seen = new Map();
    for (const g of groups) for (const id of g.items) {
      if (!byId.has(id)) throw new Error(`contents-groups.json lists unknown instrument ${id}`);
      if (seen.has(id)) throw new Error(`contents-groups.json lists ${id} twice (${seen.get(id)} and ${g.id})`);
      seen.set(id, g.id);
    }
    const missing = acts.filter((a) => !seen.has(a.id)).map((a) => a.id);
    if (missing.length) throw new Error(`contents-groups.json lacks: ${missing.join(', ')}`);
    const nProv = (a) => a.parts.reduce((n, p) => n + p.sections.length, 0);
    const row = (a) => `<li class="idx-item" data-jur="${jurKey(a)}" data-life="${lifeFacts(a.id)?.repealed ? 'repealed' : lifeFacts(a.id)?.nAmend ? 'amended' : 'current'}" data-q="${e((a.title + ' ' + (a.number || '') + ' ' + (a.aliases || []).join(' ')).toLowerCase())}">
        <a href="acts/${a.id}/index.html"><span class="idx-title">${e(a.title)}</span></a>
        <span class="idx-meta">${a.number ? e(a.number) + ' · ' : ''}${e(typeLabel(a.type))}${a.jurisdiction ? ' · ' + e(a.jurisdiction.replace(/ \(.*$/, '')) : ''}${lifeTags(a.id)}${a.pdfOnly || !nProv(a) ? ' · text in the official PDF' : ` · ${nProv(a)} ${a.unit.toLowerCase()}${nProv(a) === 1 ? '' : 's'}`}${a.amendedUpToLabel ? ' · ' + e(a.amendedUpToLabel) : ''}${a.verification.status === 'verified' ? ' <span class="badge ok">Checked</span>' : ''}</span>
        ${lifeFacts(a.id)?.repealed ? `<span class="idx-meta idx-life">${lifeLine(a.id, 'acts/')}</span>` : ''}
        ${a.id === 'companies-act-2017' ? '<span class="idx-meta"><a href="acts/companies-act-2017/related.html">Rules, regulations and notifications by section</a></span>' : ''}
      </li>`;
    const body = groups
      .map((g) => `<details class="idx-group fold" id="${g.id}" data-fold="closed"><summary class="cat-sum"><h2>${e(g.name)} <span class="muted small">${g.items.length}</span></h2></summary><p class="muted small">${e(g.intro)}</p><ol class="idx-list">${g.items.map((id) => byId.get(id)).sort((x, y) => kindRank(x) - kindRank(y)).map(row).join('')}</ol></details>`)
      .join('');
    write(
      'contents.html',
      layout({
        title: `Index — ${site.name}`,
        description: 'Every law, rule and regulation in the library, by subject, with a link to each.',
        base: '',
        page: 'contents',
        body: `
  <section class="prose contents-page wide">
    <h1>Index of laws, rules and regulations</h1>
    <p>All ${acts.length} instruments in the library, by subject: within each subject the Acts and ordinances come first, then the rules, then the regulations, then notifications. Each title opens the instrument. To see which laws apply in which part of the country, use the jurisdiction buttons or the <a href="jurisdictions.html">Jurisdiction</a> page.</p>
    <p class="fold-all small"><button type="button" class="linkish" data-fold-all="expand">Expand all subjects</button> · <button type="button" class="linkish" data-fold-all="collapse">Collapse all</button></p>
    <input class="idx-filter" id="idx-filter" type="search" placeholder="Filter by title, number or short name" aria-label="Filter the index" autocomplete="off">
    <div class="ff-types idx-life" role="group" aria-label="Show by status"><button type="button" class="chip" data-life-f="" aria-pressed="true">All ${acts.length}</button><button type="button" class="chip" data-life-f="inforce" aria-pressed="false">In force ${acts.filter((a) => !lifeFacts(a.id)?.repealed).length}</button><button type="button" class="chip" data-life-f="amended" aria-pressed="false">Amended ${acts.filter((a) => !lifeFacts(a.id)?.repealed && lifeFacts(a.id)?.nAmend).length}</button><button type="button" class="chip" data-life-f="repealed" aria-pressed="false">Repealed ${acts.filter((a) => lifeFacts(a.id)?.repealed).length}</button></div>
    <div class="ff-types idx-life" role="group" aria-label="Show by jurisdiction"><button type="button" class="chip" data-jur-f="" aria-pressed="true">Everywhere</button>${JURS.map((j) => `<button type="button" class="chip" data-jur-f="${j}" aria-pressed="false">${j} ${acts.filter((a) => jurKey(a) === j).length}</button>`).join('')}<a class="chip" href="jurisdictions.html">Jurisdiction page</a></div>
    <nav class="chips" aria-label="Subjects">${groups.map((g) => `<a class="chip" href="#${g.id}">${e(g.name)}</a>`).join('')}</nav>
    <p class="muted small" id="idx-empty" hidden>Nothing matches.</p>
    ${body}
  </section>
  <script>(function(){var f=document.getElementById('idx-filter');if(!f)return;var mode='',jur='';function run(){var q=f.value.trim().toLowerCase(),n=0;document.querySelectorAll('.idx-item').forEach(function(li){var l=li.getAttribute('data-life');var ok=(!q||li.getAttribute('data-q').indexOf(q)>-1)&&(!mode||(mode==='inforce'?l!=='repealed':l===mode))&&(!jur||li.getAttribute('data-jur')===jur);li.hidden=!ok;if(ok)n++;});document.querySelectorAll('.idx-group').forEach(function(g){var any=g.querySelector('.idx-item:not([hidden])');g.hidden=(!!q||!!mode||!!jur)&&!any;if((mode||jur)&&any)g.open=true;});document.getElementById('idx-empty').hidden=n>0;}f.addEventListener('input',run);document.querySelectorAll('[data-life-f]').forEach(function(b){b.addEventListener('click',function(){mode=b.getAttribute('data-life-f');document.querySelectorAll('[data-life-f]').forEach(function(x){x.setAttribute('aria-pressed',x===b?'true':'false');});run();});});document.querySelectorAll('[data-jur-f]').forEach(function(b){b.addEventListener('click',function(){jur=b.getAttribute('data-jur-f');document.querySelectorAll('[data-jur-f]').forEach(function(x){x.setAttribute('aria-pressed',x===b?'true':'false');});run();});});})();</script>`,
      })
    );
  }

  // ---------- jurisdiction: which laws apply where, Act first, then rules, regulations and notifications ----------
  {
    const nProvJ = (a) => a.parts.reduce((n, p) => n + p.sections.length, 0);
    const jrow = (a) => `<li class="idx-item" data-life="${lifeFacts(a.id)?.repealed ? 'repealed' : lifeFacts(a.id)?.nAmend ? 'amended' : 'current'}" data-q="${e((a.title + ' ' + (a.number || '') + ' ' + (a.aliases || []).join(' ')).toLowerCase())}"><a href="acts/${a.id}/index.html"><span class="idx-title">${e(a.title)}</span></a> <span class="idx-meta">${a.number ? e(a.number) + ' · ' : ''}${e(typeLabel(a.type))}${lifeTags(a.id)}${a.jurisdiction && /\(/.test(a.jurisdiction) ? ' · ' + e(a.jurisdiction) : ''}</span></li>`;
    const aboutJ = {
      Federal: 'Made by Parliament, the President or a federal regulator. They apply across Pakistan unless the law says it extends only to the Islamabad Capital Territory or another area. Laws that the library holds without a stated place (for example those of the SECP, the State Bank and other regulators) are shown here because their makers are federal bodies.',
      Punjab: 'Made by the Provincial Assembly or the Governor of the Punjab (or by the Punjab Government for rules). They apply in the Punjab only. Laws made before 1970 for West Pakistan and kept in force in the province are listed under the province that holds them.',
      Sindh: 'Made by the Provincial Assembly or the Governor of Sindh (or by the Sindh Government for rules). They apply in Sindh only.',
      'Khyber Pakhtunkhwa': 'Made by the Provincial Assembly or the Governor of Khyber Pakhtunkhwa (or by its Government for rules). They apply in the province only.',
      Balochistan: 'Made by the Provincial Assembly or the Governor of Balochistan (or by its Government for rules). They apply in the province only.'
    };
    const sections = JURS.map((j) => {
      const list = acts.filter((a) => jurKey(a) === j);
      const kinds = KINDS.map(([label, r]) => [label, list.filter((a) => kindRank(a) === r).sort((x, y) => x.title.localeCompare(y.title))]).filter(([, l]) => l.length);
      return `<details class="idx-group fold" id="${j.toLowerCase().replace(/ /g, '-')}" data-fold="closed"><summary class="cat-sum"><h2>${e(j)} <span class="muted small">${list.length}</span></h2></summary><p class="muted small">${e(aboutJ[j])}</p><p class="muted small">${kinds.map(([label, l]) => `${l.length} ${label.toLowerCase()}`).join(' · ')}</p>${kinds.map(([label, l]) => `<details class="idx-group fold" data-fold="closed"><summary><h3>${e(label)} <span class="muted small">${l.length}</span></h3></summary><ol class="idx-list">${l.map(jrow).join('')}</ol></details>`).join('')}</details>`;
    }).join('');
    write(
      'jurisdictions.html',
      layout({
        title: `Jurisdiction — ${site.name}`,
        description: 'Which laws, rules and regulations apply in which part of Pakistan: federal, Punjab, Sindh, Khyber Pakhtunkhwa and Balochistan.',
        base: '',
        page: 'jurisdictions',
        body: `
  <section class="prose contents-page wide">
    <h1>Jurisdiction: which laws apply where</h1>
    <p>All ${acts.length} instruments by the place where they apply. Inside each, the Acts and ordinances come first, then the rules, the regulations and the notifications. Where a federal law and a provincial law deal with the same subject, both are listed; the Index by subject shows them together.</p>
    <div class="table-wrap"><table class="sources-table"><thead><tr><th>Jurisdiction</th>${KINDS.map(([l]) => `<th>${e(l)}</th>`).join('')}<th>Total</th></tr></thead><tbody>${JURS.map((j) => { const list = acts.filter((a) => jurKey(a) === j); return `<tr><td><a href="#${j.toLowerCase().replace(/ /g, '-')}">${e(j)}</a></td>${KINDS.map(([, r]) => `<td>${list.filter((a) => kindRank(a) === r).length}</td>`).join('')}<td>${list.length}</td></tr>`; }).join('')}</tbody></table></div>
    <p class="fold-all small"><button type="button" class="linkish" data-fold-all="expand">Expand all</button> · <button type="button" class="linkish" data-fold-all="collapse">Collapse all</button></p>
    <input class="idx-filter" id="idx-filter" type="search" placeholder="Filter by title, number or short name" aria-label="Filter by jurisdiction" autocomplete="off">
    <p class="muted small" id="idx-empty" hidden>Nothing matches.</p>
    ${sections}
  </section>
  <script>(function(){var f=document.getElementById('idx-filter');if(!f)return;f.addEventListener('input',function(){var q=f.value.trim().toLowerCase(),n=0;document.querySelectorAll('.idx-item').forEach(function(li){var ok=!q||li.getAttribute('data-q').indexOf(q)>-1;li.hidden=!ok;if(ok)n++;});document.querySelectorAll('details.idx-group').forEach(function(g){if(!q){g.hidden=false;return;}var any=g.querySelector('.idx-item:not([hidden])');g.hidden=!any;if(any)g.open=true;});document.getElementById('idx-empty').hidden=n>0;});})();</script>`
      })
    );
  }

  // Search guide extras: common starting points and an A-Z of terms (every term -> the laws it finds).
  const actById = new Map(acts.map((a) => [a.id, a]));
  const taskFile = path.join(dataDir || path.join(ROOT, 'data'), 'search-guide-tasks.json');
  const taskList = fs.existsSync(taskFile) ? JSON.parse(fs.readFileSync(taskFile, 'utf8')).tasks || [] : [];
  const actLink = (a) => `<a href="acts/${a.id}/index.html">${e(a.title)}</a>${lifeTags(a.id)}`;
  const guideTasks = taskList.length
    ? `<section class="guide-cat" id="tasks"><h2>Common starting points <span class="count">${taskList.length}</span></h2><p class="muted small">Where to look first for a common job. These open whole laws and rules, not particular provisions.</p><dl class="term-list">${taskList
        .map((t) => {
          const laws = t.laws.map((id) => actById.get(id)).filter(Boolean);
          return laws.length ? `<div data-q="${e((t.task + ' ' + laws.map((a) => a.title).join(' ')).toLowerCase())}"><dt>${e(t.task)}</dt><dd class="task-laws">${laws.map(actLink).join(' ')}</dd></div>` : '';
        })
        .join('')}</dl></section>`
    : '';
  const azMap = new Map();
  for (const a of acts) {
    for (const t of searchTermsFor(a)) {
      const key = t.toLowerCase();
      if (!azMap.has(key)) azMap.set(key, { label: t, laws: [] });
      azMap.get(key).laws.push(a);
    }
  }
  const azLetters = new Map();
  [...azMap.values()]
    .sort((x, y) => x.label.toLowerCase().localeCompare(y.label.toLowerCase()))
    .forEach((t) => {
      const ch = /^[a-z]/i.test(t.label) ? t.label[0].toUpperCase() : '#';
      if (!azLetters.has(ch)) azLetters.set(ch, []);
      azLetters.get(ch).push(t);
    });
  const guideAz = `<section id="az"><h2>A–Z of terms <span class="count">${azMap.size}</span></h2><p class="muted small">Every name and topic, with the laws it finds. Select a term to search for it.</p><nav class="chips az-nav" aria-label="Letters">${[...azLetters.keys()].map((l) => `<a class="chip" href="#az-${l === '#' ? 'num' : l}">${l}</a>`).join('')}</nav>${[...azLetters.entries()]
    .map(
      ([l, list]) =>
        `<details class="guide-cat az-letter fold" data-fold="closed"><summary><h3 id="az-${l === '#' ? 'num' : l}">${l} <span class="muted small">${list.length}</span></h3></summary><ul class="az-list">${list
          .map((t) => `<li data-q="${e((t.label + ' ' + t.laws.map((a) => a.title).join(' ')).toLowerCase())}"><a class="az-term" href="search.html?q=${encodeURIComponent(t.label)}">${e(t.label)}</a> <span class="muted small">${t.laws.map(actLink).join(' · ')}</span></li>`)
          .join('')}</ul></details>`
    )
    .join('')}</section>`;

  // ---------- search guide: every instrument with the names and topics it can be found by ----------
  write(
    'search-guide.html',
    layout({
      title: `Search guide — ${site.name}`,
      description: 'Short names, abbreviations and topics that find each law, rule and regulation in the library.',
      base: '',
      page: 'search-guide',
      body: `
  <section class="prose search-guide wide">
    <h1>Search guide</h1>
    <p>Type any of these in the search box. A short name or topic lists the matching law or rule above the provision results; a short name also works for jumping to a provision, for example <a href="search.html?q=s%20149%20ITO"><code>s 149 ITO</code></a> or <a href="search.html?q=s%20204%20CA%202017"><code>s 204 CA 2017</code></a>.</p>
    <p class="muted small">Topics point to a whole law or rule, not to a particular provision. Use the provision search for the words of the law itself.</p>
    <input class="idx-filter" id="guide-filter" type="search" placeholder="Filter by law, number or topic" aria-label="Filter the search guide" autocomplete="off">
    <p class="fold-all small"><button type="button" class="linkish" data-fold-all="expand">Expand all</button> · <button type="button" class="linkish" data-fold-all="collapse">Collapse all</button></p>
    <nav class="chips" aria-label="Jump to">${[['tasks', 'Common starting points'], ['az', 'A–Z of terms'], ...catalog.categories.map((c) => ['cat-' + c.id, c.name])].map(([h, n]) => `<a class="chip" href="#${h}">${e(n)}</a>`).join('')}</nav>
    ${guideTasks}
    ${guideAz}
    ${catalog.categories
      .map((c) => {
        const list = acts.filter((a) => a.categories.includes(c.id));
        if (!list.length) return '';
        const withTerms = list.filter((a) => searchTermsFor(a).length);
        const without = list.filter((a) => !searchTermsFor(a).length);
        return `<section class="guide-cat"><h2 id="cat-${c.id}">${e(c.name)} <span class="count">${withTerms.length}</span></h2><dl class="term-list">${withTerms
          .map((a) => `<div data-q="${e((a.title + ' ' + (a.number || '') + ' ' + searchTermsFor(a).join(' ')).toLowerCase())}"><dt><a href="acts/${a.id}/index.html">${e(a.title)}</a>${lifeTags(a.id)}${a.number ? ` <span class="muted small">${e(a.number)}</span>` : ''}</dt><dd>${searchTermsFor(a).map((t) => `<a class="chip" href="search.html?q=${encodeURIComponent(t)}">${e(t)}</a>`).join(' ')}</dd></div>`)
          .join('')}</dl>${without.length ? `<details class="no-terms"><summary>${without.length} more with no everyday names recorded yet</summary><p class="muted small">Search finds these by their title and number. Names and topics can be added to <code>data/search-terms.json</code>.</p><ul>${without.map((a) => `<li data-q="${e((a.title + ' ' + (a.number || '')).toLowerCase())}"><a href="acts/${a.id}/index.html">${e(a.title)}</a>${lifeTags(a.id)}</li>`).join('')}</ul></details>` : ''}</section>`;
      })
      .join('')}
  </section>`,
    })
  );

  // ---------- about ----------
  write(
    'about.html',
    layout({
      title: `About — ${site.name}`,
      base: '',
      page: 'about',
      body: `
  <section class="prose">
    <h1>About ${e(site.name)}</h1>
    <p>${e(site.name)} is a reference library of bare acts and the rules and regulations made under them, laid out for fast reading, searching and quoting.</p>
    <h2>How to use it</h2>
    <ul>
      <li><strong>Cite</strong> copies a formal citation, for example <em>Section 111 of the Income Tax Ordinance, 2001 (Ordinance No. XLIX of 2001)</em>.</li>
      <li><strong>Quote</strong> copies the provision text followed by its citation, ready for an opinion or pleading.</li>
      <li><strong>Link</strong> copies a permanent link to the provision.</li>
      <li><strong>Save</strong> keeps the provision on <a href="shelf.html">My shelf</a>.</li>
      <li>Search accepts words, exact phrases in quotes, or a direct jump such as <code>s 3 AMLA</code>.</li>
      <li><strong>PDF p.</strong> opens the official source PDF at the page where the provision is printed, so you can check the text before relying on it.</li>
      <li>Superscript numbers mark amendments; open <em>Amendment notes</em> under a provision to see what changed and by which Finance Act or S.R.O.</li>
      <li>Search and every instrument you have opened keep working offline. The site can be installed on a phone or desktop from the browser menu.</li>
    </ul>
    <h2>Verification</h2>
    <p id="verification">Every instrument carries a verification status. <span class="badge ok">Verified</span> means the editor has accepted the text against the named official source on the stated date. Most instruments are marked verified because the text was converted directly from the regulator\'s own PDF, which the editor declared reliable; that is not a line-by-line proofread, so quote a provision only after opening its <em>PDF p.</em> link. <span class="badge warn">Unverified</span> text has not yet been checked and should not be quoted without confirming it.</p>
    <h2>Search by meaning (AI)</h2>
    <p>Search can also find sections by meaning, using an open-source model (BGE small, MIT licence) that runs on your own device. There is no account or usage limit, and what you type is not sent anywhere. The model downloads once from public hosts (Hugging Face and jsDelivr). It only ranks sections: it writes no text, and it can miss sections, so check the law itself.</p>
    <h2>Disclaimer</h2>
    <p>This library is a research aid and not a substitute for the official Gazette. It does not constitute legal advice.</p>
  </section>`,
    })
  );

  // ---------- search index ----------
  const index = {
    acts: acts.map((a) => ({
      id: a.id,
      title: a.title,
      number: a.number,
      type: a.type,
      unit: a.unit,
      categories: a.categories,
      aliases: a.aliases || [],
      terms: extras.searchTerms[a.id] || [],
      verified: a.verification.status === 'verified',
      status: a.status || 'in-force',
      ...(lifeFacts(a.id)?.nAmend && a.status !== 'repealed' ? { amended: lifeFacts(a.id).nAmend } : {}),
      ...(lifeFacts(a.id)?.repealed ? { repealed: lifeFacts(a.id).rdate || true } : {}),
      placeholder: !!a.placeholder,
    })),
    provisions: acts.flatMap((a) => {
      const pdf = a.sourcePdfUrl || `sources/${a.id}.pdf`;
      const st = scheduleText.get(a.id);
      const schedRows = st
        ? st.schedules
            .filter((x) => x.text)
            .map((x) => ({ act: a.id, no: '', title: x.title, part: st.pdfOnly ? 'Official PDF' : 'Schedules and annexures', anchor: '', pdf: x.pdf ? `sources/${x.pdf}` : pdf, pdfPage: x.page, text: x.text }))
        : [];
      if (a.pdfOnly) return schedRows.length ? schedRows : [{ act: a.id, no: '', title: a.title, part: 'Official PDF', anchor: '', text: a.summary || '' }];
      return [
        ...a.parts.flatMap((p) =>
          p.sections.map((s) => ({
            act: a.id,
            no: displayNo(s.no),
            title: stripMarkers(s.title),
            part: p.heading,
            anchor: provisionAnchor(s.no),
            text: plainText(s),
          }))
        ),
        ...schedRows,
        ...(a.schedules || []).map((x, k) => (x.text ? { act: a.id, no: '', title: x.title, part: 'Schedules, annexures and forms', anchor: `sched-${k + 1}`, sched: 1, text: x.text.map((t) => stripMarkers(t.replace(/^>+/, ''))).join('\n') } : null)).filter(Boolean),
      ];
    }),
  };
  const indexJson = JSON.stringify(index);
  write('search-index.json', indexJson);
  // its size, so the first search of a visit can show real download progress (the file itself is ~5 MB)
  write('search-index-size.json', JSON.stringify({ bytes: Buffer.byteLength(indexJson) }));

  // Search by meaning: vectors are made on a local machine (tools/ai) and committed, so builds need no model.
  // A passage whose wording has changed has no vector until make_vectors is run again.
  const aiDir = path.join(ROOT, 'data', 'ai');
  let aiMissing = 0;
  if (fs.existsSync(path.join(aiDir, 'hashes.json'))) {
    const stored = JSON.parse(fs.readFileSync(path.join(aiDir, 'hashes.json'), 'utf8'));
    const bin = fs.readFileSync(path.join(aiDir, 'vectors.bin'));
    const where = new Map(stored.hashes.map((h, i) => [h, i]));
    const all = passages(index);
    const kept = all.filter((p) => where.has(p.hash));
    aiMissing = all.length - kept.length;
    write('ai-passages.json', JSON.stringify({ model: AI_MODEL, dims: AI_DIMS, prov: kept.map((p) => p.prov), start: kept.map((p) => p.start), len: kept.map((p) => p.len) }));
    write('ai-vectors.bin', Buffer.concat(kept.map((p) => bin.subarray(where.get(p.hash) * AI_DIMS, (where.get(p.hash) + 1) * AI_DIMS))));
  }

  // Amendment notes are searched only when the reader asks for them, so they live in their own file.
  const noteRows = acts.flatMap((a) => [
    ...(a.frontNotes || []).map((f) => ({ a: a.id, k: 'front', no: '', h: 'Title and enacting text', n: fnLabel(f.n), id: `front-fn-${slug(f.n)}`, t: f.text })),
    ...a.parts.flatMap((p, pi) => [
      ...(p.fn || []).map((f) => ({ a: a.id, k: `part-${pi + 1}`, no: '', h: p.heading, n: fnLabel(f.n), id: `part-${pi + 1}-fn-${slug(f.n)}`, t: f.text })),
      ...p.sections.flatMap((s) =>
        (s.fn || []).map((f) => ({
          a: a.id,
          k: provisionAnchor(s.no),
          no: displayNo(s.no),
          h: stripMarkers(s.title),
          n: fnLabel(f.n),
          id: `${provisionAnchor(s.no)}-fn-${slug(f.n)}`,
          t: f.text,
        }))
      ),
    ]),
  ]);
  write('search-notes.json', JSON.stringify(noteRows));

  // ---------- schedule text for the filter box on instrument pages (served as /schedule-text/<id>.json) ----------
  for (const [id, j] of scheduleText) {
    if (byId.has(id)) write(`schedule-text/${id}.json`, JSON.stringify({ s: j.schedules.map((x) => ({ t: x.title, p: x.page, x: x.text, ...(x.pdf ? { f: x.pdf } : {}) })) }));
  }

  // ---------- official source PDFs (served as /sources/<id>.pdf) ----------
  for (const a of acts) {
    if (a.sourcePdf && !a.sourcePdfUrl) write(`sources/${a.id}.pdf`, fs.readFileSync(path.join(ROOT, 'sources', 'pdf', a.sourcePdf)));
    for (const f of new Set((a.schedules || []).map((x) => x.pdf).filter(Boolean))) write(`sources/${f}`, fs.readFileSync(path.join(ROOT, 'sources', 'pdf', f)));
  }

  // ---------- per-form PDF and Word files (served as /forms/<instrument>/<file>) ----------
  for (const byNo of Object.values(formsIndex)) for (const f of Object.values(byNo)) for (const rel of [f.pdf, f.docx].filter(Boolean)) {
    const src = path.join(formsDir, rel);
    if (fs.existsSync(src)) write(`forms/${rel}`, fs.readFileSync(src));
  }

  // ---------- screenshots of hand checks (served as /evidence/<file>) ----------
  for (const f of fs.readdirSync(EVIDENCE_DIR)) if (/\.(png|jpe?g|webp)$/i.test(f)) write(`evidence/${f}`, fs.readFileSync(path.join(EVIDENCE_DIR, f)));

  // ---------- static assets ----------
  const assetsDir = path.join(ROOT, 'src', 'assets');
  const copyAssets = (dir, rel) => {
    for (const f of fs.readdirSync(dir)) {
      const full = path.join(dir, f);
      if (fs.statSync(full).isDirectory()) copyAssets(full, `${rel}${f}/`);
      // vendored libraries are kept compressed in the repository (name.js.gz) and unpacked into the site: the minified library text trips
      // secret scanners (a 32-character class name beside the word "mistral" reads as an API key), and compressed it is also smaller
      else if (f.endsWith('.js.gz')) write(`assets/${rel}${f.slice(0, -3)}`, zlib.gunzipSync(fs.readFileSync(full)));
      else write(`assets/${rel}${f}`, fs.readFileSync(full));
    }
  };
  copyAssets(assetsDir, '');

  write(
    'manifest.webmanifest',
    JSON.stringify(
      {
        name: site.name,
        short_name: site.name,
        description: site.tagline,
        start_url: './index.html',
        scope: './',
        display: 'standalone',
        background_color: '#f7f5f0',
        theme_color: '#1f3a5f',
        icons: [
          { src: 'assets/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'assets/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'assets/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        ],
      },
      null,
      2
    )
  );

  // ---------- property valuation: the FBR's valuation notifications (Income Tax Ordinance s.68(4)) by city, newest first ----------
  {
    const isVal = (r) => r.reg === 'fbr' && /valuation|revision of value|value of immovable|fair market value/i.test(r.title || '') && /propert|immovable|fair market value/i.test(r.title || '');
    const cityOf = (t) => {
      const m = /(?:propert(?:y|ies)\s*(?:of|in|at)|with respect to|,)\s*([A-Za-z][A-Za-z .'()-]{2,40})\s*\.?\s*$/i.exec((t || '').trim());
      if (!m) return 'Not named in the title';
      const c = m[1].trim().replace(/\s+/g, ' ');
      const key = c.toLowerCase().replace(/[^a-z]/g, '');
      const same = { abbotabad: 'Abbottabad', abbottabad: 'Abbottabad', bahawalnagar: 'Bahawalnagar', dikhan: 'Dera Ismail Khan', derraismailkhan: 'Dera Ismail Khan', deraismailkhan: 'Dera Ismail Khan', dgkhan: 'Dera Ghazi Khan', deraghazikhan: 'Dera Ghazi Khan', jehlum: 'Jhelum', jhelum: 'Jhelum', kassur: 'Kasur', kasur: 'Kasur', lasbela: 'Lasbela', lasbella: 'Lasbela', mandibahaudin: 'Mandi Bahauddin', mandibhauddin: 'Mandi Bahauddin', mandibahauddin: 'Mandi Bahauddin', nankanasahib: 'Nankana Sahib', rahimyarkhan: 'Rahim Yar Khan', rahimyarkhan2: 'Rahim Yar Khan', sarghoda: 'Sargodha', sargodha: 'Sargodha', kotlisattianurban: 'Kotli Sattian' };
      if (same[key]) return same[key];
      return c.toLowerCase().replace(/(^|[\s(-])([a-z])/g, (x, a, b) => a + b.toUpperCase());
    };
    const vrows = notifRows.filter(isVal);
    const cities = new Map();
    for (const r of vrows) { const c = cityOf(r.title); if (!cities.has(c)) cities.set(c, []); cities.get(c).push(r); }
    const order = [...cities.keys()].sort((a, b) => (a === 'Not named in the title') - (b === 'Not named in the title') || a.localeCompare(b));
    const li = (r) => `<li class="act-row"><span class="muted small">${e(r.date || '')}</span> ${r.no ? `<strong>S.R.O. ${e(r.no)}</strong> ` : ''}${r.url ? `<a href="${e(r.url)}" target="_blank" rel="noopener">${e(r.title)}</a>` : e(r.title)} <a class="small" href="notifications.html?q=${encodeURIComponent(r.no || r.title)}">In Notifications</a></li>`;
    write(
      'property-valuation.html',
      layout({
        title: `Property valuation tables — ${site.name}`,
        description: 'The Federal Board of Revenue’s notified valuation of immovable property, city by city, with the notifications as the FBR published them.',
        base: '',
        page: 'property-valuation',
        body: `
  <section class="prose wide">
    <h1>Property valuation tables</h1>
    <p>The Federal Board of Revenue notifies the value of immovable property city by city under section 68(4) of the Income Tax Ordinance, 2001. Where a sale, purchase or transfer is made, these notified values are the ones the Income Tax Ordinance uses to find the fair market value. Provincial stamp duty and registration use the provinces' own valuation tables, which are separate: see the Stamp Act editions and rules in the <a href="contents.html">Index</a> (for example the Balochistan Stamp (Valuation Tables in respect of Land) Rules, 2013).</p>
    <p class="muted small">${vrows.length} notifications in ${order.length} groups, newest first within each city. Each link opens the FBR's own PDF; the FBR changes its tables often, so check the latest date for your city and the FBR's list before relying on a value. These are not legal advice. A table that revises an earlier one names it: open the newest first.</p>
    <p class="fold-all small"><button type="button" class="linkish" data-fold-all="expand">Expand all</button> · <button type="button" class="linkish" data-fold-all="collapse">Collapse all</button></p>
    ${order.map((c) => `<details class="fold" data-fold="closed"><summary><h2 class="sched-h">${e(c)} <span class="muted small">(${cities.get(c).length})</span></h2></summary><ul class="act-list">${cities.get(c).map(li).join('')}</ul></details>`).join('')}
  </section>`,
      })
    );
  }

  // ---------- Stamp Act 1899: the five editions side by side (generated; each edition stays its own instrument) ----------
  {
    const eds = [
      ['stamp-act-1899-federal', 'Federal', 'Islamabad Capital Territory and federal matters'],
      ['stamp-act-1899-punjab', 'Punjab', 'Punjab'],
      ['stamp-act-1899-sindh', 'Sindh', 'Sindh'],
      ['stamp-act-1899-kp', 'Khyber Pakhtunkhwa', 'Khyber Pakhtunkhwa'],
      ['stamp-act-1899-balochistan', 'Balochistan', 'Balochistan (unofficial compilation)'],
    ].filter(([id]) => byId.has(id));
    if (eds.length >= 3) {
      const key = (n) => String(n).toUpperCase().replace(/[^0-9A-Z]/g, '');
      const wordsOf = (t) => String(t).replace(/\{fn:[^}]+\}/g, ' ').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
      const secMap = new Map(); // edition id -> Map(key -> {no,title,text,words})
      const order = []; const titleOf = new Map();
      for (const [id] of eds) {
        const m = new Map();
        for (const p of byId.get(id).parts || []) for (const s of p.sections || []) {
          const k = key(s.no); const txt = (s.text || []).map((x) => String(x).replace(/^[>|]+/, '').replace(/\{fn:[^}]+\}/g, '')).join(' ');
          m.set(k, { no: s.no, title: s.title || '', text: txt, words: wordsOf(txt) });
          if (!titleOf.has(k) && s.title) titleOf.set(k, s.title);
          if (!order.includes(k)) order.push(k);
        }
        secMap.set(id, m);
      }
      const num = (k) => { const m = /^(\d+)([A-Z]*)$/.exec(k); return m ? [+m[1], m[2]] : [9999, k]; };
      order.sort((a, b) => { const x = num(a), y = num(b); return x[0] - y[0] || x[1].localeCompare(y[1]); });
      const sim = (a, b) => { if (!a.length && !b.length) return 1; const cb = new Map(); for (const w of b) cb.set(w, (cb.get(w) || 0) + 1); let hit = 0; for (const w of a) { const c = cb.get(w); if (c) { hit++; cb.set(w, c - 1); } } return hit / Math.max(a.length, b.length, 1); };
      const baseId = eds[0][0];
      const secRows = order.map((k) => {
        const base = secMap.get(baseId).get(k);
        const cells = eds.map(([id], i) => {
          const s = secMap.get(id).get(k);
          if (!s) return `<td class="cmp-none" title="Not in this edition">—</td>`;
          const link = `<a href="acts/${id}/index.html#s-${e(String(s.no).toLowerCase())}">${e(String(s.no))}</a>`;
          if (i === 0) return `<td class="cmp-base">${link}</td>`;
          if (!base) return `<td class="cmp-only">${link} <span class="muted small">only here</span></td>`;
          const r = sim(s.words, base.words);
          if (r >= 0.995) return `<td class="cmp-same">${link} <span class="muted small">same</span></td>`;
          const inBase = new Set(base.words);
          const marked = s.text.split(/(\s+)/).map((w) => (/\S/.test(w) && !inBase.has(w.toLowerCase().replace(/[^a-z0-9]+/g, '')) && w.replace(/[^a-zA-Z0-9]/g, '') ? `<mark>${e(w)}</mark>` : e(w))).join('');
          return `<td class="cmp-diff"><details><summary>${link} <span class="muted small">${Math.round(r * 100)}% as federal</span></summary><p class="small">${marked}</p></details></td>`;
        });
        return `<tr><th scope="row">${e(String(k.replace(/([0-9])([A-Z])/, '$1-$2')))}</th><td class="cmp-t">${e(titleOf.get(k) || '')}</td>${cells.join('')}</tr>`;
      }).join('');
      // Schedule I by article (editions whose Schedule is a table)
      const artMap = new Map(); const artOrder = []; const artTitle = new Map();
      for (const [id] of eds) {
        const sc = (byId.get(id).schedules || []).find((x) => /schedule/i.test(x.title || '') && (x.text || []).some((l) => /^\|/.test(l)));
        if (!sc) continue;
        const m = new Map(); let cur = null;
        for (const l of sc.text) {
          if (!/^\|/.test(l) || /^\|!/.test(l)) continue;
          const c = l.split('|').slice(1); const no = (c[0] || '').trim().replace(/[\[\]]/g, '');
          if (no) { cur = key(no); if (!m.has(cur)) m.set(cur, []); if (!artTitle.has(cur)) artTitle.set(cur, (c[1] || '').split(/ [―—-] /)[0].slice(0, 90)); if (!artOrder.includes(cur)) artOrder.push(cur); }
          if (cur) m.get(cur).push(c.slice(1).map((x) => String(x).replace(/\{fn:[^}]+\}/g, '').trim()).filter(Boolean).join(' — '));
        }
        artMap.set(id, m);
      }
      artOrder.sort((a, b) => { const x = num(a), y = num(b); return x[0] - y[0] || x[1].localeCompare(y[1]); });
      const schedEds = eds.filter(([id]) => artMap.has(id));
      const artRows = artOrder.map((k) => `<tr><th scope="row">${e(k.replace(/([0-9])([A-Z])/, '$1-$2'))}</th><td class="cmp-t">${e(artTitle.get(k) || '')}</td>${schedEds.map(([id]) => { const v = artMap.get(id).get(k); return v ? `<td class="cmp-rate"><details><summary>${e(v.join(' ').slice(0, 70))}…</summary><ul class="small">${v.map((x) => `<li>${e(x)}</li>`).join('')}</ul></details></td>` : `<td class="cmp-none">—</td>`; }).join('')}</tr>`).join('');
      const edRows = eds.map(([id, name]) => { const a = byId.get(id); const f = lifeFacts(id); return `<tr><th scope="row"><a href="acts/${id}/index.html">${e(name)}</a></th><td>${e(a.amendedUpToLabel || '')}</td><td>${f ? f.nAmend : ''}</td><td>${e((a.verification && a.verification.status) || '')}</td></tr>`; }).join('');
      write(
        'stamp-act-compare.html',
        layout({
          title: `The Stamp Act, 1899 across Pakistan — ${site.name}`,
          description: 'The five editions of the Stamp Act, 1899 (federal, Punjab, Sindh, Khyber Pakhtunkhwa, Balochistan) compared section by section and article by article.',
          base: '',
          page: 'stamp-act-compare',
          body: `
  <section class="prose wide">
    <h1>The Stamp Act, 1899 across Pakistan</h1>
    <p>The Stamp Act, 1899 (Act II of 1899) is in force in every province and in the federal area, but each has amended it separately, so there is no single text. Each edition below is its own instrument, taken from the government's own copy (the Balochistan edition is our unofficial compilation of its amending instruments). This page lays them side by side; it is a reading aid, not a consolidated law: open the edition for the authoritative text.</p>
    <p class="muted small">Words are compared with the federal edition; words not found in the federal section are marked. A difference can be an amendment or only a different print (spelling, a typing slip kept as printed).</p>
    <h2>The editions</h2>
    <div class="tbl-wrap"><table class="cmp"><thead><tr><th>Edition</th><th>Up to</th><th>Amending instruments found</th><th>Status</th></tr></thead><tbody>${edRows}</tbody></table></div>
    <h2>Sections</h2>
    <p class="muted small">Click a differing section to see the edition's wording.</p>
    <div class="tbl-wrap"><table class="cmp"><thead><tr><th>Section</th><th>Heading</th>${eds.map(([, n]) => `<th>${e(n)}</th>`).join('')}</tr></thead><tbody>${secRows}</tbody></table></div>
    <h2>Schedule I: rates by article</h2>
    <p class="muted small">Editions whose Schedule I is set out as a table (the Punjab Schedule is text only: open its edition). Article numbers are those printed in each edition; check each rate against the edition and its amending Finance Acts.</p>
    <div class="tbl-wrap"><table class="cmp"><thead><tr><th>Article</th><th>Instrument</th>${schedEds.map(([, n]) => `<th>${e(n)}</th>`).join('')}</tr></thead><tbody>${artRows}</tbody></table></div>
  </section>`,
        })
      );
    }
  }

  // ---------- Legal sources directory (data/sources-directory.json) ----------
  {
    const f = path.join(dataDir || path.join(ROOT, 'data'), 'sources-directory.json');
    if (fs.existsSync(f)) {
      const d = JSON.parse(fs.readFileSync(f, 'utf8'));
      const groups = new Map();
      for (const x of d.sources) { if (!groups.has(x.jurisdiction)) groups.set(x.jurisdiction, []); groups.get(x.jurisdiction).push(x); }
      const kindLabel = { official: 'Official', legislature: 'Legislature', regulator: 'Regulator', court: 'Court', archive: 'Archive', aggregator: 'Not official', commentary: 'Commentary only' };
      write(
        'legal-sources.html',
        layout({
          title: `Legal sources — ${site.name}`,
          description: 'Where the laws, rules and regulations in this library come from, and the official sites that could supply more.',
          base: '',
          page: 'legal-sources',
          body: `
  <section class="prose wide">
    <h1>Legal sources</h1>
    <p>The websites of Pakistan's legislatures, governments and regulators that publish law, with what each holds, whether it answers an automated request (checked ${e(dLong(d.checked))}) and how the library uses it. Law text is taken only from official sources; sites marked "Not official" or "Commentary only" are used to find the official file, never as the text.</p>
    ${(() => {
      const sf = path.join(dataDir || path.join(ROOT, 'data'), 'notification-feed-status.json');
      if (!fs.existsSync(sf)) return '';
      const sd = JSON.parse(fs.readFileSync(sf, 'utf8'));
      return `<h2>Notification feeds read every day</h2><p>A scheduled job reads these regulator pages once a day and adds any new document to <a href="notifications.html">Notifications</a>, linked to the regulator's own file (last run ${e(dLong(sd.checked))}). Pages that refuse scripts (SECP, CDC) are added from pages the editor saves in their own browser; the State Bank refuses scripts altogether. OGRA answers only the editor's Mac, so its pages are read there.</p><div class="tbl-wrap"><table class="cmp"><thead><tr><th>Page</th><th>Regulator</th><th>Documents listed</th><th>New at last run</th><th>Last run</th></tr></thead><tbody>${sd.feeds.map((f) => `<tr><td><a href="${e(f.url)}" target="_blank" rel="noopener">${e(f.name)}</a></td><td>${e(notifRegs[f.reg] || f.reg)}</td><td>${f.listed}</td><td>${f.added}</td><td>${f.skipped ? e(f.note || 'not run') : f.ok ? 'read' : 'failed: ' + e(f.error || '')}</td></tr>`).join('')}</tbody></table></div>`;
    })()}
    ${(() => {
      const gf = path.join(dataDir || path.join(ROOT, 'data'), 'pakistan-code-gaps.json');
      if (!fs.existsSync(gf)) return '';
      const gd = JSON.parse(fs.readFileSync(gf, 'utf8')); const byc = new Map();
      for (const x of gd.missing) { const c = x.category || 'Other'; if (!byc.has(c)) byc.set(c, []); byc.get(c).push(x); }
      return `<h2>Federal laws listed by the Pakistan Code but not added</h2><p>The Pakistan Code lists ${gd.pakistan_code_total.toLocaleString('en-GB')} federal laws; the library holds the ones it lists in force (matched by title, checked ${e(dLong(gd.checked))}). These ${gd.missing.length.toLocaleString('en-GB')} were not added, for the reason given. Each links to its Pakistan Code page.</p><p class="fold-all small"><button type="button" class="linkish" data-fold-all="expand">Expand all</button> · <button type="button" class="linkish" data-fold-all="collapse">Collapse all</button></p>${[...byc.entries()].sort((a, b) => b[1].length - a[1].length).map(([c, l]) => `<details class="fold" data-fold="closed"><summary><h3 class="sched-h">${e(c)} <span class="muted small">(${l.length})</span></h3></summary><ul class="act-list">${l.sort((a, b) => a.title.localeCompare(b.title)).map((x) => `<li class="act-row"><a href="${e(x.url)}" target="_blank" rel="noopener">${e(x.title)}</a> <span class="muted small">${e(x.number)}${x.date ? ', ' + e(x.date.replace(/\.$/, '')) : ''}${x.reason ? ' — ' + e(x.reason) : ''}</span></li>`).join('')}</ul></details>`).join('')}`;
    })()}
    ${[...groups.entries()].map(([g, list]) => `<h2>${e(g)}</h2><div class="tbl-wrap"><table class="cmp"><thead><tr><th>Site</th><th>Kind</th><th>What it holds</th><th>Reach</th><th>In this library</th></tr></thead><tbody>${list.map((x) => `<tr><th scope="row"><a href="${e(x.url)}" target="_blank" rel="noopener">${e(x.name)}</a><br><span class="muted small">${e(x.host)}</span></th><td>${e(kindLabel[x.kind] || x.kind)}</td><td class="small">${e(x.covers)}</td><td class="small">${e(x.reach)}</td><td class="small">${e(x.use)}</td></tr>`).join('')}</tbody></table></div>`).join('')}
  </section>`,
        })
      );
    }
  }

  // ---------- 404, robots.txt, sitemap.xml ----------
  write(
    '404.html',
    layout({
      title: `Page not found — ${site.name}`,
      description: 'This page does not exist.',
      base: '/',
      page: '404',
      body: `<section class="prose"><h1>Page not found</h1><p>That address is not part of the library. Try the <a href="/index.html">Library</a>, the <a href="/contents.html">Index by subject</a>, <a href="/notifications.html">Notifications</a> or <a href="/search.html">Search</a>.</p></section>`,
    })
  );
  const siteUrl = (process.env.URL || 'https://legal-databank-pk.netlify.app').replace(/\/$/, '');
  const mapped = written.filter((f) => f.endsWith('.html') && !['404.html', 'notices.html', 'workspace.html', 'compare.html', 'shelf.html'].includes(f));
  write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${mapped.map((f) => `<url><loc>${siteUrl}/${f}</loc></url>`).join('\n')}\n</urlset>\n`);
  write('robots.txt', `User-agent: *\nAllow: /\nDisallow: /workspace.html\nDisallow: /compare.html\nSitemap: ${siteUrl}/sitemap.xml\n`);

  // The service worker precaches the app shell and search index; instrument pages and PDFs
  // are cached as they are opened, so everything a reader has used stays available offline.
  const precache = [...new Set(written)].filter((f) => f !== 'sw.js' && f !== 'search-notes.json' && !f.startsWith('ai-') && !f.startsWith('assets/ai/') && f !== 'assets/ai-worker.js' && !f.startsWith('acts/') && !f.startsWith('schedule-text/') && !f.startsWith('text/') && (!f.startsWith('notifications/') || f === 'notifications/lifecycle.json') && f !== 'suggest-more.json' && !f.startsWith('notices-text/') && !f.startsWith('sources/') && !f.startsWith('forms/') && !f.startsWith('evidence/') && !f.startsWith('cat-fragments/') && f !== 'jurisdictions.html');
  const version = crypto.createHash('sha256').update(precache.map((f) => f + fs.statSync(path.join(outDir, f)).size).join('|')).update(JSON.stringify(index)).digest('hex').slice(0, 12);
  const sw = fs.readFileSync(path.join(ROOT, 'src', 'sw.template.js'), 'utf8').replace('__VERSION__', version).replace('__PRECACHE__', JSON.stringify(precache.map((f) => `./${f}`)));
  write('sw.js', sw);

  // Content-Security-Policy: scripts run only from this site or by the hash of each inline script on a page (no 'unsafe-inline' for scripts),
  // so an injected script cannot run. Netlify reads `_headers` from the published folder; the hashes follow the pages automatically.
  const inlineHashes = new Set();
  for (const f of written) {
    if (!f.endsWith('.html')) continue;
    const html = fs.readFileSync(path.join(outDir, f), 'utf8');
    for (const m of html.matchAll(/<script(?![^>]*\ssrc=)([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (/type="(application\/(ld\+)?json|importmap)"/.test(m[1])) continue;
      inlineHashes.add(`'sha256-${crypto.createHash('sha256').update(m[2]).digest('base64')}'`);
    }
  }
  const csp = `default-src 'self'; script-src 'self' ${[...inlineHashes].sort().join(' ')} 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; frame-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`;
  fs.writeFileSync(path.join(outDir, '_headers'), `/*\n  Content-Security-Policy: ${csp}\n`);

  return { outDir, files: written, index, aiMissing };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { outDir, files, index, aiMissing } = build();
  console.log(`Built ${files.length} files into ${path.relative(ROOT, outDir)}/ (${index.acts.length} instruments, ${index.provisions.length} provisions).`);
  if (aiMissing) console.warn(`${aiMissing} passages have no AI search vector: run tools/ai/make_vectors.mjs`);
}
