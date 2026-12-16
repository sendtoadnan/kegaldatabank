import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadLibrary, validateLibrary, citation, parseParagraph, provisionAnchor } from '../scripts/lib.mjs';
import { build } from '../scripts/build.mjs';
import { parseStatute } from '../scripts/import-text.mjs';
import { datesIn, linksIn, latestEdition, toMarkdown, rowsIn, savedFrom, check } from '../scripts/check_updates.mjs';
import { loadExtras, validateExtras, sectionRefs, handCheck } from '../scripts/related.mjs';

test('library data is valid', () => {
  const errors = validateLibrary(loadLibrary());
  assert.deepEqual(errors, []);
});

test('validation catches broken instruments', () => {
  const { catalog, acts } = loadLibrary();
  const bad = structuredClone(acts[0]);
  bad.categories = ['nope'];
  bad.parent = 'missing-act';
  bad.verification = { status: 'verified' };
  bad.parts[0].sections.push({ ...bad.parts[0].sections[0] });
  const errors = validateLibrary({ catalog, acts: [bad] });
  assert.ok(errors.some((e) => e.includes('unknown category')));
  assert.ok(errors.some((e) => e.includes('parent "missing-act"')));
  assert.ok(errors.some((e) => e.includes('verification.verifiedBy')));
  assert.ok(errors.some((e) => e.includes('duplicate provision number')));
});

test('citation and anchors', () => {
  const act = { unit: 'Section', title: 'Income Tax Ordinance, 2001', number: 'Ordinance No. XLIX of 2001' };
  assert.equal(citation(act, '111'), 'Section 111 of the Income Tax Ordinance, 2001 (Ordinance No. XLIX of 2001)');
  assert.equal(provisionAnchor('7A'), 's-7a');
  assert.deepEqual(parseParagraph('>>(i) text'), { level: 2, text: '(i) text' });
  assert.deepEqual(parseParagraph('(1) text'), { level: 0, text: '(1) text' });
});

// a large law's later Parts are separate files (part-N.html), fetched when opened: read the page together with them
// One build of the whole site, shared by every test that reads it and removed at the end: the site is about 2 GB, so a build per test
// filled the disk of the Netlify build (ENOSPC, 13 Dec 2026).
let shared = null;
function sharedBuild() {
  if (!shared) { const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ldb-')); shared = { outDir, result: build({ outDir }) }; }
  return shared;
}
after(() => { if (shared) fs.rmSync(shared.outDir, { recursive: true, force: true }); });

function pageWithParts(outDir, rel) {
  const dir = path.join(outDir, rel);
  let html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  for (const f of fs.readdirSync(dir).filter((n) => /^part-\d+\.html$/.test(n))) html += fs.readFileSync(path.join(dir, f), 'utf8');
  return html;
}

test('build writes pages, search index and offline cache', () => {
  const { outDir, result: { files, index } } = sharedBuild();
  for (const f of ['index.html', 'search.html', 'shelf.html', 'about.html', 'search-index.json', 'sw.js', 'manifest.webmanifest', 'assets/app.js', 'assets/styles.css']) {
    assert.ok(files.includes(f), `missing ${f}`);
  }
  const { acts } = loadLibrary();
  for (const a of acts) assert.ok(files.includes(`acts/${a.id}/index.html`));
  const insp = fs.readFileSync(path.join(outDir, 'inspector.html'), 'utf8');
  for (const a of acts) assert.ok(insp.includes(`id="i-${a.id}"`), `${a.id} is not on the Inspector page`);
  assert.match(fs.readFileSync(path.join(outDir, 'acts/companies-regulations-2024/index.html'), 'utf8'), /inspector\.html#i-companies-regulations-2024/, 'a law page links to its history');

  const ca = pageWithParts(outDir, 'acts/companies-act-2017');
  assert.match(ca, /id="s-183"/);
  assert.match(ca, /data-cite="Section 183 of the Companies Act, 2017 \(Act No\. XIX of 2017\)"/);
  assert.match(ca, /Companies Regulations, 2024/, 'parent page lists subsidiary instruments');
  assert.match(ca, /Verified/, 'pages show a verification status');
  assert.match(ca, /href="\.\.\/\.\.\/sources\/companies-act-2017\.pdf#page=\d+"/, 'provisions link to the official PDF page');

  const sta = pageWithParts(outDir, 'acts/sales-tax-act-1990');
  assert.match(sta, /<sup class="fnref"><a href="#s-3-fn-/, 'amendment markers link to their notes');
  assert.match(sta, /id="s-3-fn-[^"]+"><span class="fn-no">142<\/span> Substituted for seventeen/, 'note text is attached to its section');
  assert.doesNotMatch(sta, /\{fn:/, 'no raw markers leak into pages');
  assert.ok(fs.existsSync(path.join(outDir, 'sources/sales-tax-act-1990.pdf')), 'source PDF is published');

  const ito = pageWithParts(outDir, 'acts/income-tax-ordinance-2001');
  assert.doesNotMatch(ito, /Placeholder, not official text/, 'the ITO is loaded from the FBR edition');
  assert.match(ito, /id="s-111"/);
  assert.match(ito, /data-cite="Section 111 of the Income Tax Ordinance, 2001 \(Ordinance No\. XLIX of 2001\)"/);
  assert.match(ito, /Income Tax Rules, 2002/, 'the ITO page lists the Rules made under it');
  assert.ok(fs.existsSync(path.join(outDir, 'sources/income-tax-ordinance-2001.pdf')), 'ITO source PDF is published');
  const itr = pageWithParts(outDir, 'acts/income-tax-rules-2002');
  assert.match(itr, /id="s-231fa"/);
  assert.match(itr, /First Schedule, Part I/, 'schedules link to the official PDF');
  const aml = pageWithParts(outDir, 'acts/aml-act-2010');
  assert.doesNotMatch(aml, /Placeholder, not official text/, 'the AML Act is loaded from the FMU edition');
  assert.match(aml, /id="s-7a"/);
  assert.match(aml, /Schedule I — Predicate offences/, 'AML schedules link to the official PDF');
  const fer = pageWithParts(outDir, 'acts/federal-excise-rules-2005');
  assert.match(fer, /id="s-93"/);
  assert.match(fer, /printed as a scanned image in the source edition/, 'image-only rules point to the PDF');
  const fea = pageWithParts(outDir, 'acts/federal-excise-act-2005');
  assert.match(fea, /Federal Excise Rules, 2005/, 'the FED Act page lists its Rules');
  const benami = pageWithParts(outDir, 'acts/benami-transactions-act-2017');
  assert.match(benami, /data-cite="Section 24 of the Benami Transactions \(Prohibition\) Act, 2017 \(Act No\. V of 2017\)"/);
  assert.match(benami, /Adjudication of Benami property/, 'words in separate font runs keep their spaces');
  const third = pageWithParts(outDir, 'acts/cdc-regulations');
  assert.match(third, /Chapter 8A/, 'the CDC Regulations are read into chapters');
  assert.ok(acts.every((a) => !a.placeholder), 'no placeholder pages remain');

  assert.ok(index.provisions.some((p) => p.act === 'aml-act-2010' && p.no === '3' && p.text.includes('proceeds of crime')));
  assert.ok(index.provisions.every((p) => !/\{fn:/.test(p.text + p.title)), 'search text has no markers');
  const notes = JSON.parse(fs.readFileSync(path.join(outDir, 'search-notes.json'), 'utf8'));
  assert.ok(notes.some((n) => n.a === 'sales-tax-act-1990' && n.k === 's-3' && /seventeen/.test(n.t)), 'amendment notes are searchable');
  assert.ok(notes.every((n) => n.id && n.t), 'every searchable note links to its place on the page');
  const search = fs.readFileSync(path.join(outDir, 'search.html'), 'utf8');
  assert.match(search, /id="in-text" checked/);
  assert.match(search, /id="in-notes"/);
  assert.match(ito, /id="show-notes"/, 'instrument pages can show all amendment notes');
  const sources = fs.readFileSync(path.join(outDir, 'sources.html'), 'utf8');
  assert.match(sources, /Sources and updates/);
  assert.match(sources, /fbr\.gov\.pk/);
  assert.match(sources, /Checked by hand/);
  assert.match(sources, /evidence\/secp-acts-2026-10-04\.png/);
  assert.ok(fs.existsSync(path.join(outDir, 'evidence', 'secp-acts-2026-10-04.png')));
  const related = fs.readFileSync(path.join(outDir, 'acts', 'companies-act-2017', 'related.html'), 'utf8');
  assert.match(related, /Companies \(Investment in Associated Companies or Associated Undertakings\) Regulations, 2017/);
  assert.match(related, /still to identify/);
  const caPage = pageWithParts(outDir, 'acts/companies-act-2017');
  assert.match(caPage, /Checked on regulator website/);
  const s199 = caPage.slice(caPage.indexOf('id="s-199"'), caPage.indexOf('id="s-200"'));
  assert.match(s199, /prov-related[\s\S]*Investment in Associated Companies/, 'section 199 lists its regulations');
  // the Content-Security-Policy (_headers) lets inline scripts run only by hash, so no page may carry an inline event handler such as onclick=
  for (const f of ['index.html', 'contents.html', 'search.html', 'acts/companies-act-2017/index.html']) assert.doesNotMatch(fs.readFileSync(path.join(outDir, f), 'utf8').replace(/<script[\s\S]*?<\/script>/g, ''), /\son(click|change|submit|load|error|input|keydown)=/, `${f} has an inline event handler`);
  const headers = fs.readFileSync(path.join(outDir, '_headers'), 'utf8');
  assert.doesNotMatch(headers.match(/script-src[^;]*/)[0], /unsafe-inline/);
  assert.match(headers, /script-src 'self' 'sha256-/);
  const sw = fs.readFileSync(path.join(outDir, 'sw.js'), 'utf8');
  assert.doesNotMatch(sw, /search-notes\.json/, 'the notes index is cached on first use, not precached');
  assert.doesNotMatch(sw, /__VERSION__|__PRECACHE__/);
  assert.match(sw, /"\.\/search-index\.json"/);
  // cache.addAll() rejects the whole list on a duplicate or a missing file, and the service worker then never installs (found 2 Dec 2026: notices.html listed twice)
  const pre = JSON.parse(sw.match(/PRECACHE = (\[.*?\]);/)[1]);
  assert.equal(new Set(pre).size, pre.length, 'the offline cache list has a duplicate');
  assert.ok(pre.includes('./notifications/lifecycle.json'), "the Inspector's Notifications tab works offline");
  // search suggestions: laws and names cached offline, notifications and section headings fetched on demand
  assert.ok(pre.includes('./suggest-core.json') && !pre.includes('./suggest-more.json'), 'suggest-core.json is precached, suggest-more.json is not');
  const sg = JSON.parse(fs.readFileSync(path.join(outDir, 'suggest-core.json'), 'utf8'));
  assert.equal(sg.laws.length, acts.length, 'every instrument is in the suggestions');
  assert.ok(sg.laws.some((l) => l.id === 'companies-easy-exit-regulations-2014' && l.st === 'r' && l.rb), 'a repealed law carries its status and replacement');
  const more = JSON.parse(fs.readFileSync(path.join(outDir, 'suggest-more.json'), 'utf8'));
  assert.ok(more.notifs.length > 1000 && more.secs.length > 1000, 'notification and section suggestions are present');
  assert.match(fs.readFileSync(path.join(outDir, 'index.html'), 'utf8'), /assets\/suggest\.js/, 'pages load the suggestions script');
  // history of a section: notes and rules beside the notifications, in notifications/by-law/<law>.json
  const byLaw = JSON.parse(fs.readFileSync(path.join(outDir, 'notifications/by-law/companies-act-2017.json'), 'utf8'));
  assert.ok(byLaw.tl && Object.keys(byLaw.tl).length > 50, 'sections of the Companies Act have a history');
  const s2 = byLaw.tl['s-2'];
  assert.ok(s2 && s2.notes.length >= 1 && s2.rules.length >= 1, 'section 2 has amendment notes and rules that cite it');
  assert.ok(s2.notes.every((n) => /^(\d{4}(-\d\d-\d\d)?)?$/.test(n[0])), 'note dates are ISO dates or years');
  for (const f of pre) assert.ok(fs.existsSync(path.join(outDir, f)), `offline cache lists a missing file ${f}`);

  // every repealed instrument is tagged wherever it is listed; notifications have a lifecycle
  {
    const lc = JSON.parse(fs.readFileSync(new URL('../data/lifecycle.json', import.meta.url), 'utf8'));
    const repealed = lc.instruments.filter((v) => v.status === 'repealed');
    assert.ok(repealed.length > 10);
    const contents = fs.readFileSync(path.join(outDir, 'contents.html'), 'utf8');
    for (const v of repealed) {
      const row = contents.split('<li class="idx-item"').find((c) => c.includes(`href="acts/${v.id}/index.html"><span class="idx-title">`)) || '';
      assert.match(row.slice(0, row.indexOf('</li>')), /life-tag" data-life="repealed"/, `${v.id}: no Repealed tag on the Index`);
      const page = fs.readFileSync(path.join(outDir, 'acts', v.id, 'index.html'), 'utf8');
      assert.match(page, /class="life-strip is-repealed"/, `${v.id}: no repeal strip on its page`);
      // the home page's list and every "More in" panel tag it too
      const home = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
      const rowHome = home.split('<li class="act-row').find((c) => c.includes(`href="acts/${v.id}/index.html">\n          <span class="act-title">`));
      if (rowHome) assert.match(rowHome.slice(0, rowHome.indexOf('</li>')), /life-tag" data-life="repealed"/, `${v.id}: no Repealed tag on the home list`);
    }
    // the Inspector's Notifications tab reads notifications/lifecycle.json
    const n = JSON.parse(fs.readFileSync(path.join(outDir, 'notifications/lifecycle.json'), 'utf8'));
    assert.ok(n.rows.length > 100, 'notifications with a history');
    const ids = new Set(n.rows.map((r) => r.i));
    for (const r of n.rows) {
      assert.ok(['none', 'amended', 'withdrawn', 'draft'].includes(r.st), `${r.i}: unknown state ${r.st}`);
      for (const x of [...r.by, ...r.on]) assert.ok(ids.has(x[0]), `${r.i}: names ${x[0]}, which has no lifecycle row`);
      if (r.st === 'amended' || r.st === 'withdrawn') assert.ok(r.by.length, `${r.i}: ${r.st} with nothing that ${r.st} it`);
    }
    const insp = fs.readFileSync(path.join(outDir, 'inspector.html'), 'utf8');
    assert.match(insp, /role="tab" id="tab-notif"/);
  }
});

test('importer turns statute text into provisions', () => {
  const text = `THE SAMPLE ACT, 2024
PART I
PRELIMINARY
1. Short title and commencement.—(1) This Act may be called the Sample Act, 2024.
(2) It shall come into force at once.
2. Definitions.— In this Act,—
(a) "board" means the board of directors;
(b) "company" means a company registered
under this Act;
(i) including a foreign company; and
CHAPTER II — OFFENCES
3. Penalty.—Whoever contravenes this Act shall be punishable with fine.`;
  const act = parseStatute(text, { id: 'sample-act-2024', title: 'Sample Act, 2024', category: 'corporate' });
  assert.equal(act.parts.length, 2);
  assert.equal(act.parts[0].heading, 'Part I — Preliminary');
  assert.equal(act.parts[1].heading, 'Chapter II — Offences');
  const [s1, s2] = act.parts[0].sections;
  assert.equal(s1.no, '1');
  assert.equal(s1.title, 'Short title and commencement');
  assert.deepEqual(s1.text, ['(1) This Act may be called the Sample Act, 2024.', '(2) It shall come into force at once.']);
  assert.equal(s2.text[1], '>(a) "board" means the board of directors;');
  assert.equal(s2.text[2], '>(b) "company" means a company registered under this Act;');
  assert.equal(s2.text[3], '>>(i) including a foreign company; and');
  assert.equal(act.parts[1].sections[0].title, 'Penalty');
  assert.equal(act.verification.status, 'unverified');
});

test('extracted instruments have complete, ordered numbering', () => {
  const { acts } = loadLibrary();
  for (const a of acts.filter((x) => x.sourcePdf && !x.pdfOnly)) {
    const nos = a.parts.flatMap((p) => p.sections.map((s) => s.no));
    if (a.numbering === 'codes') {
      // regulations numbered by series ("R-1", "G-1", "O-1", as in SBP Prudential Regulations): each series in order, no gaps
      const series = {};
      for (const n of nos) { const m = /^([A-Z]{1,3})-(\d+)$/.exec(n); if (m) (series[m[1]] = series[m[1]] || []).push(+m[2]); }
      assert.ok(Object.keys(series).length, `${a.id}: no coded regulations`);
      for (const [k, v] of Object.entries(series)) assert.deepEqual(v, v.map((_, i) => i + 1), `${a.id}: series ${k} not 1..${v.length} in order`);
      assert.equal(new Set(nos).size, nos.length, `${a.id}: duplicate provision numbers`);
      continue;
    }
    const base = nos.map((n) => parseInt(n, 10));
    for (let i = 1; i < base.length; i++) assert.ok(base[i] >= base[i - 1], `${a.id}: ${nos[i]} follows ${nos[i - 1]}`);
    const have = new Set(base);
    const gaps = [];
    const documented = new Set(a.numberingGaps || []);
    for (let n = 1; n <= Math.max(...base); n++) if (!have.has(n) && !documented.has(n)) gaps.push(n);
    assert.deepEqual(gaps, [], `${a.id}: numbering gaps`);
    assert.equal(new Set(nos).size, nos.length, `${a.id}: duplicate provision numbers`);
  }
});

test('amendment notes are cited by their provision or read as amendment notes', () => {
  // A note no marker cites is kept only when it reads like an amendment note; table and form cells
  // picked up from page bottoms must not appear as notes.
  const amendment = /substitut|insert|omit|add(ed|ition)|renumber|amend|delet|re-?lettered|corrigendum|repeal|S\.?\s?R\.?\s?O|Finance|Ordinance|\bAct\b|Notification|Gazette|PTCL|w\.e\.f/i;
  const { acts } = loadLibrary();
  for (const a of acts) {
    for (const p of a.parts) {
      for (const s of p.sections) {
        const cited = new Set([...(s.title + ' ' + s.text.join(' ')).matchAll(/\{fn:([^}]+)\}/g)].map((m) => m[1]));
        for (const f of s.fn || []) {
          assert.ok(cited.has(f.n) || amendment.test(f.text), `${a.id} ${s.no}: note ${f.n} is neither cited nor an amendment note: ${f.text.slice(0, 60)}`);
        }
      }
    }
  }
  const str = acts.find((a) => a.id === 'sales-tax-rules-2006');
  assert.ok(str.frontNotes.length > 0, 'notes on the enacting notification are kept');
  assert.ok(str.parts.some((p) => (p.fn || []).length), 'notes on chapter headings are kept');
});

test('update check reads edition dates from regulator pages', () => {
  assert.deepEqual(datesIn('Income Tax Ordinance, 2001 Amended upto 30.06.2026'), ['2026-06-30']);
  assert.deepEqual(datesIn('Sales Tax Act 1990 amended upto 30-06-2026'), ['2026-06-30']);
  assert.deepEqual(datesIn('The Sales Tax Rules, 2006 updated upto 31st July, 2026'), ['2026-07-31']);
  assert.deepEqual(datesIn('Insurance Rules 2017- Updated as of March 3, 2025'), ['2025-03-03']);
  assert.deepEqual(datesIn('Anti-Money-Laundering-Act-2010-amended-upto-Sep. 2020.pdf'.replace(/-/g, ' ')), ['2020-09-30']);
  const html = `<a href="/Docs/a.pdf">Customs Act, 1969 as amended up to 30th June, 2025</a>
    <a href="https://download1.fbr.gov.pk/Docs/b.pdf" target="_blank">Customs Act, 1969 as amended up to 30th June, 2026</a>
    <a href="/Docs/c.pdf">Customs Rules, 2001 (Updated Up to 30.06.2027)</a>`;
  const latest = latestEdition(linksIn(html, 'https://www.fbr.gov.pk/categ/customs-act-1969/130'), 'Customs Act');
  assert.equal(latest.date, '2026-06-30');
  assert.equal(latest.url, 'https://download1.fbr.gov.pk/Docs/b.pdf');
  const md = toMarkdown([{ id: 'x', title: 'X Act', edition: '2025-06-30', page: 'https://example.org', status: 'newer', latest }], '2026-10-01');
  assert.match(md, /\*\*1\*\* with a newer edition/);
});


test('related instruments and hand checks', () => {
  const library = loadLibrary();
  const extras = loadExtras();
  assert.deepEqual(validateExtras(library, extras), []);
  assert.deepEqual(sectionRefs('under sub-section (1) of section 512 of the Act'), ['512']);
  assert.deepEqual(sectionRefs('sections 83 and 83A of the Companies Act, 2017'), ['83', '83A']);
  assert.deepEqual(sectionRefs('section 3 of the Ordinance'), []);
  const ca = library.acts.find((a) => a.id === 'companies-act-2017');
  assert.equal(handCheck(ca, extras.checks).status, 'current');
  const old = { ...ca, lastAmended: '2020-01-01' };
  assert.equal(handCheck(old, extras.checks).status, 'newer', 'a listing dated after the edition means a newer edition');
  const bad = structuredClone(extras);
  bad.checks[0].covers['no-such-law'] = { listed: 'x' };
  bad.registers[0].instruments.push({ title: 'X', status: 'in-force', sections: ['9999'] });
  const errors = validateExtras(library, bad);
  assert.ok(errors.some((e) => e.includes('unknown instrument "no-such-law"')));
  assert.ok(errors.some((e) => e.includes('section 9999')));
});

test('update check reads listing pages saved from a browser', async () => {
  const html = `<!-- saved from url=(0036)https://www.secp.gov.pk/laws/rules/ -->
    <table><tr><td>04/02/2026</td><td>S.R.O 877(I)-2012 – Takaful Rules 2012 (Updated as of Oct 22, 2015)</td><td><a href="/document/t/">Download</a></td></tr>
    <tr><td>03/03/2025</td><td>Insurance Rules 2017- Updated as of March 3, 2025</td><td><a href="/document/i/">Download</a></td></tr></table>`;
  assert.equal(savedFrom(html), 'https://www.secp.gov.pk/laws/rules/');
  const rows = rowsIn(html, 'https://www.secp.gov.pk/laws/rules/');
  assert.equal(rows[0].text, 'S.R.O 877(I)-2012 – Takaful Rules 2012 (Updated as of Oct 22, 2015)', 'the posting date is not read as the edition');
  const saved = new Map([['https://www.secp.gov.pk/laws/rules/', { html, file: 'rules.html' }]]);
  const manifest = [
    { id: 't', title: 'Takaful Rules', amendedUpTo: '2015-10-22', watch: { page: 'https://secp.gov.pk/laws/rules', match: 'Takaful Rules' } },
    { id: 'i', title: 'Insurance Rules', amendedUpTo: '2023-12-31', watch: { page: 'https://www.secp.gov.pk/laws/rules/', match: 'Insurance Rules,? 2017' } },
  ];
  const [t, i] = await check(manifest, { saved });
  assert.equal(t.status, 'current');
  assert.equal(i.status, 'newer');
  assert.equal(i.latest.date, '2025-03-03');
  assert.match(i.from, /rules\.html/);
});

test('search by meaning covers every passage', () => {
  const { outDir, result: { aiMissing, files } } = sharedBuild();
  assert.equal(aiMissing, 0, 'text changed: run npm run build, then node make_vectors.mjs in tools/ai');
  assert.ok(files.includes('ai-vectors.bin') && files.includes('ai-passages.json'));
  const meta = JSON.parse(fs.readFileSync(path.join(outDir, 'ai-passages.json'), 'utf8'));
  assert.equal(fs.statSync(path.join(outDir, 'ai-vectors.bin')).size, meta.prov.length * meta.dims);
});

test('Find a form lists the forms of every law, including those that were once missing', () => {
  const { outDir } = sharedBuild();
  const idx = JSON.parse(fs.readFileSync(path.join(outDir, 'forms-index.json'), 'utf8'));
  assert.ok(idx.rows.length > 500, 'forms index is populated');
  for (const no of ['ee2', 'ee3', 'ee4']) assert.ok(idx.rows.some((r) => r.i === 'companies-easy-exit-regulations-2014' && r.nk === no), `Easy Exit form ${no} is listed`);
  assert.ok(idx.rows.some((r) => r.ty === 'Form' && r.nk === '9' && /Companies \(General Provisions and Forms\)/.test(r.lt)), 'Form 9 of the Companies Act forms is listed');
  const page = fs.readFileSync(path.join(outDir, 'forms.html'), 'utf8');
  assert.match(page, /role="combobox"/);
  assert.match(page, /assets\/forms\.js/);
});

test('Companies Act register entries are linked to the library or to Notifications, not reported as missing', () => {
  const { outDir } = sharedBuild();
  const rel = fs.readFileSync(path.join(outDir, 'acts/companies-act-2017/related.html'), 'utf8');
  assert.doesNotMatch(rel, /Not in library yet/, 'the old blunt wording is gone');
  assert.match(rel, /In Notifications/);
  const part = pageWithParts(outDir, 'acts/companies-act-2017');
  const s244 = part.slice(part.indexOf('id="s-244"'), part.indexOf('id="s-245"'));
  assert.match(s244, /direction-no-16-of-2017\.pdf/, 'section 244 links the direction it is about');
  assert.match(s244, /made under this section/, 'notices the hub links to the section are listed with how they relate');
  const sec = fs.readFileSync(path.join(outDir, 'acts/securities-act-2015/index.html'), 'utf8');
  assert.match(sec, /More in Securities market/, 'a law page lists the other instruments of its subject');
});


test('the Inspector covers every instrument, and no law repealed by another is shown in force', () => {
  const { acts } = loadLibrary();
  const lc = JSON.parse(fs.readFileSync(new URL('../data/lifecycle.json', import.meta.url), 'utf8'));
  const ids = new Set(lc.instruments.map((v) => v.id));
  for (const a of acts) assert.ok(ids.has(a.id), `${a.id} is missing from data/lifecycle.json: run python3 tools/lifecycle.py`);
  for (const v of lc.instruments) {
    const codes = v.issues.map((i) => i.code);
    assert.ok(!codes.includes('repealed-shown-in-force'), `${v.id}: repealed by another instrument but shown in force`);
    assert.ok(!codes.includes('replacement-missing'), `${v.id}: replaced by an instrument not in the library`);
    if (v.status === 'repealed') assert.equal(v.state, 'repealed', `${v.id}: status and state disagree`);
  }
});

test('schedule search text matches each instrument\'s schedules and new instruments start Unverified', () => {
  // data/schedule-text/<id>.json is made by scripts/extract_schedule_text.py; when schedules are added or
  // put inline it must be re-run, or search shows words twice or points to pages that moved.
  const { acts } = loadLibrary();
  const byId = new Map(acts.map((a) => [a.id, a]));
  const dir = 'data/schedule-text';
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    const st = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const a = byId.get(st.id);
    assert.ok(a, `${f}: no instrument ${st.id}`);
    if (st.pdfOnly) continue;
    assert.deepEqual(st.schedules.map((s) => s.title), (a.schedules || []).map((s) => s.title), `${st.id}: schedule text is stale: run scripts/extract_schedule_text.py ${st.id}`);
  }
  // a verified instrument names who checked it (or the editor's declaration): no tool may mark text verified on its own
  for (const a of acts) if (a.verification?.status === 'verified') assert.ok(a.verification.verifiedBy, `${a.id}: verified without verifiedBy`);
});

test('Jurisdiction page lists every instrument once, Acts before rules; design dropdown and lazy home lists are present', () => {
  const { outDir } = sharedBuild();
  const { acts } = loadLibrary();
  const j = fs.readFileSync(path.join(outDir, 'jurisdictions.html'), 'utf8');
  for (const a of acts) assert.equal(j.split(`href="acts/${a.id}/index.html"`).length - 1, 1, `${a.id} is not listed exactly once on the Jurisdiction page`);
  for (const name of ['Federal', 'Punjab', 'Sindh', 'Khyber Pakhtunkhwa', 'Balochistan']) assert.ok(j.includes(`>${name} <span`), `${name} section missing`);
  const idx = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
  assert.match(idx, /id="skin-select"/);
  for (const v of ['chambers', 'harbour', 'contrast']) assert.ok(idx.includes(`value="${v}"`), `design ${v} missing`);
  assert.ok(idx.includes('class="cat-lazy"') && fs.existsSync(path.join(outDir, 'cat-fragments/federal-laws.json')), 'long home lists are fetched on opening');
  assert.ok(idx.length < 600000, 'the home page stays light');
});

test('daily notification feeds are well formed and every notification regulator is named', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const cfg = JSON.parse(fs.readFileSync(path.join(root, 'data/notifications-feeds.json'), 'utf8'));
  const ids = new Set();
  for (const f of cfg.feeds) {
    assert.ok(!ids.has(f.id), `feed ${f.id} twice`); ids.add(f.id);
    assert.match(f.url, /^https:\/\//, `${f.id}: https only`);
    assert.ok(f.reg && f.kind && f.name, `${f.id}: reg, kind and name are required`);
    if (f.include) new RegExp(f.include); if (f.exclude) new RegExp(f.exclude);
  }
  const { outDir } = sharedBuild();
  const idx = JSON.parse(fs.readFileSync(path.join(outDir, 'notifications/index.json'), 'utf8'));
  for (const f of fs.readdirSync(path.join(root, 'data/notifications')).filter((x) => x.endsWith('.json'))) {
    const reg = f.replace(/\.json$/, '');
    assert.ok(idx.regs[reg] && idx.regsFull[reg], `regulator ${reg} has no name in the Notifications hub`);
    for (const r of JSON.parse(fs.readFileSync(path.join(root, 'data/notifications', f), 'utf8'))) assert.equal(r.reg, reg, `${r.id} is in the wrong file`);
  }
});

