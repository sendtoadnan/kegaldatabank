#!/usr/bin/env node
// Daily update of the Notifications from regulators' websites.
// usage: node scripts/update_notifications.mjs [--dry] [--only feed-id,feed-id] [--days 120] [--saved <folder>] [--local]
// --local: read only the feeds that the cloud job cannot (cloud:false, e.g. OGRA) and the manual ones from --saved.
// --saved: for pages that refuse scripts (feeds marked "manual") read what the editor saved from their own browser:
//   <folder>/<feed id>.json  = [{"url":"...","text":"..."}]  or  <folder>/<feed id>.html (the saved listing page).
//
// For every feed in data/notifications-feeds.json the listing page is fetched and every link to a document
// (pdf, doc, docx, xls, xlsx, zip or a /download/ link) is read with the text of its link. A link the library has
// not seen before is added to data/notifications/<reg>.json as a record that links to the regulator's own file
// (nothing is hosted, no text is read). Title, date and S.R.O. number are taken only from what the page or the
// file name prints. The state of each feed (what it listed last time) is kept in data/notifications-feed-state.json
// and the result of the run in data/notification-feed-status.json (shown on the "Legal sources" page).
// The first time a feed is read it only records what the page lists, and adds items dated in the last --days days.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// PTA's server leaves out an intermediate certificate: certs/extra-ca.pem holds it (certificate checking stays on).
const EXTRA_CA = path.join(ROOT, 'certs/extra-ca.pem');
if (!process.env.NODE_EXTRA_CA_CERTS && fs.existsSync(EXTRA_CA) && !process.env.LDB_NO_REEXEC) {
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, NODE_EXTRA_CA_CERTS: EXTRA_CA, LDB_NO_REEXEC: '1' } });
  process.exit(r.status ?? 1);
}
const args = process.argv.slice(2);
const flag = (k) => args.includes(k);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const DRY = flag('--dry');
const ONLY = opt('--only', '') ? opt('--only', '').split(',') : null;
const RECENT_DAYS = Number(opt('--days', 120));
const SAVED = opt('--saved', '');
const LOCAL = flag('--local');
const TODAY = new Date().toISOString().slice(0, 10);

const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/notifications-feeds.json'), 'utf8'));
const statePath = path.join(ROOT, 'data/notifications-feed-state.json');
const state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, 'utf8')) : { feeds: {} };
const NAMES = {
  fbr: 'Federal Board of Revenue', secp: 'SECP', psx: 'Pakistan Stock Exchange', cdc: 'Central Depository Company', fmu: 'Financial Monitoring Unit',
  ccp: 'Competition Commission of Pakistan', ipo: 'IPO Pakistan', epza: 'Export Processing Zones Authority',
  ...Object.fromEntries(Object.entries(cfg.regs).map(([k, v]) => [k, v.full]))
};

const decodeEntities = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
const clean = (s) => decodeEntities(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const normUrl = (u) => { try { const x = new URL(u); return (x.host.replace(/^www\./, '') + decodeURIComponent(x.pathname)).toLowerCase().replace(/\/$/, ''); } catch { return u.toLowerCase(); } };
const baseName = (u) => { try { return decodeURIComponent(new URL(u).pathname.split('/').pop() || '').toLowerCase(); } catch { return ''; } };

async function fetchText(url, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 45000);
      const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; LegalDatabankUpdater/1.0)', accept: 'text/html,*/*' }, redirect: 'follow', signal: ctl.signal });
      clearTimeout(t);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.text();
    } catch (e) { last = e; await new Promise((res) => setTimeout(res, 1500 * (i + 1))); }
  }
  throw last;
}

const DOC = /\.(pdf|docx?|xlsx?|zip)(\?|#|$)/i;
function extract(html, pageUrl) {
  const out = []; const seen = new Set();
  const bm = html.match(/<base\b[^>]*href\s*=\s*["']([^"']+)["']/i);   // a page's <base href> (PTA's) decides where relative links point
  if (bm) { try { pageUrl = new URL(bm[1], pageUrl).toString(); } catch {} }
  const rx = /<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = rx.exec(html))) {
    let href = m[1].trim().replace(/^ttps?:\/\//i, (x) => 'h' + x).replace(/^https?:\/(?!\/)/i, (x) => x + '/');
    if (/^(mailto:|tel:|javascript:|#)/i.test(href)) continue;
    let abs; try { abs = new URL(href, pageUrl).toString(); } catch { continue; }
    if (!DOC.test(abs) && !/\/download\//i.test(abs)) continue;
    if (seen.has(abs)) continue; seen.add(abs);
    let text = clean(m[2]); const raw = text;
    const file = baseName(abs).replace(/\.[a-z0-9]+$/i, '').replace(/[_]+/g, ' ');
    const humanFile = file.replace(/%20/g, ' ').replace(/[-_]+/g, (m) => (m.length > 1 ? ' ' : m === '_' ? ' ' : m)).replace(/\s+/g, ' ').trim();
    // a link whose text is only a date or a word such as "View" is titled from its file name
    if (!text || /^(view|download|click here|pdf|read more|more)$/i.test(text) || (findDate(text) && text.replace(/[\d\s.,:/-]|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b/gi, '').length < 3)) text = humanFile.charAt(0).toUpperCase() + humanFile.slice(1);
    let folder = '';
    try { const parts = decodeURIComponent(new URL(abs).pathname).split('/'); folder = parts.length > 2 ? parts[parts.length - 2].replace(/^\d+(\.\d+)*\s*/, '').trim() : ''; } catch {}
    out.push({ url: abs, text, raw, file, folder });
  }
  return out;
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12, january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
const iso = (y, m, d) => { y = Number(y); m = Number(m); d = Number(d); if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return ''; return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; };
function findDate(s) {
  let m;
  if ((m = /(\d{4})[-./](\d{1,2})[-./](\d{1,2})/.exec(s))) { const r = iso(m[1], m[2], m[3]); if (r) return r; }
  if ((m = /(\d{1,2})[-./](\d{1,2})[-./](\d{4})/.exec(s))) { const r = iso(m[3], m[2], m[1]); if (r) return r; }
  if ((m = /(\d{1,2})(?:st|nd|rd|th)?[\s,-]+([A-Za-z]{3,9})[\s,.-]+(\d{4})/.exec(s)) && MONTHS[m[2].toLowerCase()]) { const r = iso(m[3], MONTHS[m[2].toLowerCase()], m[1]); if (r) return r; }
  if ((m = /([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/.exec(s)) && MONTHS[m[1].toLowerCase()]) { const r = iso(m[3], MONTHS[m[1].toLowerCase()], m[2]); if (r) return r; }
  return '';
}
function findSro(s) {
  const m = /(?:S\.?\s?R\.?\s?O\.?\s*(?:No\.?)?\s*)?(\d{1,4})\s*\(\s*[Il1]\s*\)\s*[\/-]\s*(\d{4})/i.exec(s);
  return m ? `${m[1]}(I)/${m[2]}` : '';
}
function guessKind(text, dflt) {
  if (/circular/i.test(text)) return 'circular';
  if (/directive/i.test(text)) return 'directive';
  if (/guideline|guidance|manual|\bFAQ/i.test(text)) return 'guideline';
  if (/S\.?R\.?O|notification|gazette|amendment/i.test(text)) return 'notification';
  if (/\brules?\b/i.test(text) && !/regulation/i.test(text)) return 'rules';
  if (/regulation/i.test(text)) return dflt === 'rules' ? 'rules' : dflt;
  return dflt;
}

// library laws, to point a notification at the law its title names (a lead, as elsewhere)
const lawRx = [];
for (const f of fs.readdirSync(path.join(ROOT, 'data/acts'))) {
  const a = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/acts', f), 'utf8'));
  if (!['act', 'ordinance'].includes(a.type) || (a.jurisdiction && !/^Federal/i.test(a.jurisdiction))) continue;
  const t = a.title.replace(/\s*\([^)]*\)/g, '').replace(/^the\s+/i, '').trim();
  if (t.split(/\s+/).length < 3) continue;
  lawRx.push([new RegExp('\\b' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s,]+/g, '[\\s,.-]*') + '\\b', 'i'), a.id]);
}
const lawsIn = (title) => [...new Set(lawRx.filter(([rx]) => rx.test(title)).map(([, id]) => id))].slice(0, 3);

const libUrls = new Set();
for (const f of fs.readdirSync(path.join(ROOT, 'data/acts'))) { const a = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/acts', f), 'utf8')); for (const u of [a.sourcePdfUrl, a.pdfUrl]) if (u) libUrls.add(normUrl(u)); }
const tidy = (t) => {
  t = t.replace(/^\d{4}-\d{2}-\d{2}[\s_-]*/, '').replace(/\s+(new|final|latest)$/i, '').replace(/\s+/g, ' ').trim();
  if (!/[A-Z]/.test(t)) t = t.replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\bOf\b|\bThe\b|\bAnd\b|\bFor\b|\bIn\b/g, (m) => m.toLowerCase()).replace(/^./, (m) => m.toUpperCase());
  return t;
};
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const hash = (s) => { let h = 5381; for (const c of s) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0; return h.toString(36).slice(0, 5); };

const pkDate = (ms) => new Date(ms + 5 * 3600e3).toISOString().slice(0, 10);
const msDate = (v) => { const m = /Date\((-?\d+)\)/.exec(v || ''); return m ? pkDate(Number(m[1])) : ''; };
async function postJson(url, form, referer) {
  let last;
  for (let i = 0; i < 3; i++) {
    try {
  const r = await fetch(url, { method: 'POST', headers: { 'user-agent': 'Mozilla/5.0 (compatible; LegalDatabankUpdater/1.0)', 'x-requested-with': 'XMLHttpRequest', 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8', ...(referer ? { referer } : {}) }, body: new URLSearchParams(form).toString() });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return JSON.parse(await r.text());
    } catch (e) { last = e; await new Promise((res) => setTimeout(res, 2000 * (i + 1))); }
  }
  throw last;
}
const FBR_LAW = { Customs: 'customs-act-1969', 'Sales Tax': 'sales-tax-act-1990', 'Income Tax': 'income-tax-ordinance-2001', 'Federal Excise': 'federal-excise-act-2005' };
// FBR's own lists: the page's script posts to these endpoints (SROs by department; orders and circulars by category id)
async function fbrDocs(feed) {
  const out = [];
  if (feed.type === 'fbr-sro') {
    for (const dep of feed.departments) {
      const j = await postJson('https://www.fbr.gov.pk/Home/LoadSROs', { draw: 1, start: 0, length: 150, 'search[value]': '', 'search[regex]': 'false', 'order[0][column]': 2, 'order[0][dir]': 'desc', 'columns[0][data]': 'SRONumber', 'columns[0][name]': 'SRONumber', 'columns[0][searchable]': 'true', 'columns[0][orderable]': 'true', 'columns[0][search][value]': '', 'columns[0][search][regex]': 'false', 'columns[2][data]': 'CreationDate', 'columns[2][name]': 'CreationDate', 'columns[2][searchable]': 'true', 'columns[2][orderable]': 'true', 'columns[2][search][value]': '', 'columns[2][search][regex]': 'false', department: dep }, 'https://www.fbr.gov.pk/ShowSROs?Department=' + encodeURIComponent(dep));
      for (const x of j.data || []) out.push({ url: x.UploadedFile1, text: clean(x.Title || ''), raw: '', file: baseName(x.UploadedFile1), date: msDate(x.CreationDate), no: x.SRONumber || '', kind: 'sro', dept: dep, laws: FBR_LAW[dep] ? [FBR_LAW[dep]] : [] });
    }
  } else {
    for (const [cat, [label, kind, dept]] of Object.entries(feed.categories)) {
      const j = await postJson('https://www.fbr.gov.pk/Home/ShowOrdersFiltered', { CategoryID: cat, Parent: 'true' }, 'https://www.fbr.gov.pk/orders');
      for (const x of j.data || []) out.push({ url: x.UploadedFile1, text: clean(x.DocumentTitle || ''), raw: '', file: baseName(x.UploadedFile1), date: msDate(x.CreationDate), no: x.DocumentNumber || '', kind, dept, laws: FBR_LAW[dept] ? [FBR_LAW[dept]] : [], label });
    }
  }
  return out.filter((d) => d.url && /^https?:/.test(d.url));
}
// a WordPress category feed (the Audit Oversight Board's circulars, directives, regulations and orders): each post is one document, its PDF is the first
// .pdf link in the post, and its date is the post's own
function rssDocs(xml) {
  const out = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it = m[1].replace(/<!\[CDATA\[|\]\]>/g, '');
    const title = clean((/<title>([\s\S]*?)<\/title>/.exec(it) || [])[1] || '');
    const link = ((/<link>([\s\S]*?)<\/link>/.exec(it) || [])[1] || '').trim();
    const body = decodeEntities(it).replace(/\\\//g, '/');
    const pdf = (/https?:\/\/[^"'\s<>]+?\.(?:pdf|docx?)/i.exec(body) || [])[0];
    const pub = (/<pubDate>([\s\S]*?)<\/pubDate>/.exec(it) || [])[1];
    const d = pub ? new Date(pub) : null;
    const url = (pdf || link).replace(/^http:\/\//i, 'https://');
    if (title && url) out.push({ url, text: title, raw: '', file: baseName(url), date: d && !isNaN(d) ? d.toISOString().slice(0, 10) : '', page: link });
  }
  return out;
}
// what the editor saved from their own browser for a page that refuses scripts
function savedDocs(feed) {
  const base = path.resolve(SAVED, feed.id);
  if (fs.existsSync(base + '.json')) return JSON.parse(fs.readFileSync(base + '.json', 'utf8')).map((x) => { let u = x.url; try { u = new URL(x.url, feed.url).toString(); } catch {} return { url: u, text: clean(x.text || ''), raw: clean(x.text || ''), file: baseName(u).replace(/\.[a-z0-9]+$/i, ''), folder: '', date: /^\d{2}\/\d{2}\/\d{4}$/.test(x.date || '') ? x.date.split('/').reverse().join('-') : (x.date || '') }; });
  if (fs.existsSync(base + '.html')) return extract(fs.readFileSync(base + '.html', 'utf8'), feed.url);
  return null;
}

const status = { checked: TODAY, feeds: [] };
const byReg = new Map();
const loadReg = (reg) => {
  if (!byReg.has(reg)) {
    const f = path.join(ROOT, 'data/notifications', reg + '.json');
    const txt = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
    byReg.set(reg, { file: f, rows: txt ? JSON.parse(txt) : [], added: 0, compact: txt ? txt.trim().split('\n').length === 1 : false }); // keep the layout each file already has
  }
  return byReg.get(reg);
};

for (const feed of cfg.feeds) {
  if (ONLY && !ONLY.includes(feed.id)) continue;
  if (LOCAL && !(feed.cloud === false || feed.manual)) continue;
  const st = { id: feed.id, reg: feed.reg, name: feed.name, url: feed.url, ok: false, listed: 0, added: 0 };
  try {
    if (feed.cloud === false && process.env.GITHUB_ACTIONS) { st.skipped = true; st.ok = true; st.note = "runs on the editor's Mac (the site refuses GitHub's servers)"; status.feeds.push(st); console.log(`skip  ${feed.id.padEnd(22)} (cloud blocked: local run only)`); continue; }
    let docs;
    if (feed.type === 'fbr-sro' || feed.type === 'fbr-orders') docs = await fbrDocs(feed);
    else if (feed.manual) { docs = SAVED ? savedDocs(feed) : null; if (!docs) { st.skipped = true; st.ok = true; st.note = "needs a page saved from the editor's browser"; status.feeds.push(st); console.log(`skip  ${feed.id.padEnd(22)} (manual: ${SAVED ? 'no saved file' : 'no --saved folder'})`); continue; } }
    else if (feed.type === 'rss') docs = rssDocs(await fetchText(feed.url));
    else docs = extract(await fetchText(feed.url), feed.url);
    if (feed.exclude) { const ex = new RegExp(feed.exclude, 'i'); docs = docs.filter((d) => !ex.test(d.text + ' ' + d.file)); }
    if (feed.include) { const rx = new RegExp(feed.include, 'i'); docs = docs.filter((d) => rx.test(d.text + ' ' + decodeURIComponent(d.url))); }
    st.listed = docs.length;
    if (!docs.length) throw new Error('no documents found on the page (page changed or blocked?)');
    const reg = loadReg(feed.reg);
    const known = new Set(reg.rows.map((r) => normUrl(r.src || r.url || '')));
    const knownNames = new Set(reg.rows.map((r) => baseName(r.src || r.url || '')).filter(Boolean));
    const fs0 = state.feeds[feed.id] || { seen: [], first: TODAY };
    const first = !state.feeds[feed.id];
    const seen = new Set(fs0.seen);
    const cutoff = new Date(Date.now() - RECENT_DAYS * 864e5).toISOString().slice(0, 10);
    for (const d of docs) {
      const key = normUrl(d.url);
      const isNew = !seen.has(key);
      seen.add(key);
      if (!isNew || known.has(key) || libUrls.has(key) || knownNames.has(baseName(d.url))) continue;
      const hay = d.text + ' ' + d.file + ' ' + decodeURIComponent(d.url);
      const date = d.date || findDate(d.raw || '') || findDate(d.text) || findDate(d.file) || findDate(decodeURIComponent(d.url));
      if (first && !(date && date >= cutoff)) continue; // first read of a feed: only recent, dated items
      let title = tidy(d.text.replace(/\s*[-–]\s*$/, '')).slice(0, 300);
      if (feed.titleFromPath && d.folder) title = `${title.replace(/^sro\b/i, 'S.R.O.')} (${d.folder})`.slice(0, 300);
      const row = {
        id: `${feed.reg}-${slug(title) || 'document'}-${hash(key)}`, reg: feed.reg, kind: d.kind || guessKind(hay, feed.kind), no: d.no || findSro(hay), date,
        title, dept: d.dept || NAMES[feed.reg] || feed.reg, src: d.url, srcl: `${NAMES[feed.reg] || feed.reg} website`, fname: baseName(d.url), url: d.url,
        laws: [...new Set([...(d.laws || []), ...lawsIn(title)])], origin: [], affects: [], refs: [], tags: ['Added automatically'], year: date ? Number(date.slice(0, 4)) : undefined, added: TODAY, feed: feed.id
      };
      if (reg.rows.some((r) => r.id === row.id || (r.date === row.date && (r.title || '').toLowerCase() === title.toLowerCase()))) continue;
      reg.rows.push(row); reg.added++; st.added++; known.add(key);
    }
    state.feeds[feed.id] = { first: fs0.first, last: TODAY, seen: [...seen].sort() };
    st.ok = true;
  } catch (e) { st.error = String(e.message || e).slice(0, 160); }
  status.feeds.push(st);
  console.log(`${st.ok ? 'ok   ' : 'FAIL '} ${feed.id.padEnd(22)} listed ${String(st.listed).padStart(4)}  new ${st.added}${st.error ? '  ' + st.error : ''}`);
}

const total = status.feeds.reduce((n, f) => n + f.added, 0);
console.log(`${total} new notification(s); ${status.feeds.filter((f) => !f.ok).length} feed(s) failed`);
if (!DRY) {
  for (const reg of byReg.values()) {
    if (!reg.added) continue;
    reg.rows.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (a.title || '').localeCompare(b.title || ''));
    fs.writeFileSync(reg.file, reg.compact ? JSON.stringify(reg.rows) : JSON.stringify(reg.rows, null, 1) + '\n');
  }
  fs.writeFileSync(statePath, JSON.stringify(state, null, 1) + '\n');
  fs.writeFileSync(path.join(ROOT, 'data/notification-feed-status.json'), JSON.stringify(status, null, 1) + '\n');
  fs.writeFileSync(path.join(ROOT, 'update-notifications-report.md'), `# Notifications update ${TODAY}\n\n${status.feeds.map((f) => `- ${f.ok ? 'ok' : '**failed**'} ${f.name}: ${f.listed} listed, ${f.added} new${f.error ? ' (' + f.error + ')' : ''}`).join('\n')}\n`);
}
process.exit(status.feeds.length && status.feeds.every((f) => !f.ok && !f.skipped) ? 1 : 0);
