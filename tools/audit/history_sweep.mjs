// Sweeps the section History panel on every law, rule and regulation, in real Chrome.
//   node tools/audit/history_sweep.mjs <baseUrl> [--phone] [--only id,id] [--limit N]
// For every "History (n)" button (all Parts opened) it clicks the button and checks that the panel (desktop) or the sheet (--phone)
// names the right section, lists as many items as the button promised, keeps date order, and raises no script error.
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2);
const base = (args.find((a) => /^https?:/.test(a)) || 'http://localhost:8096').replace(/\/$/, '');
const phone = args.includes('--phone');
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] || '' : '');
const only = opt('--only').split(',').filter(Boolean);
const limit = +opt('--limit') || 0;
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--no-sandbox'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const pal = await (await fetch(base + '/palette-index.json')).json();
let ids = only.length ? only : pal.map((a) => a.id);
if (limit) ids = ids.slice(0, limit);
const problems = [], summary = { laws: 0, withPanel: 0, badges: 0, checked: 0 };

async function sweep(id) {
  const page = await browser.newPage();
  await page.setViewport(phone ? { width: 420, height: 900, isMobile: true, hasTouch: true } : { width: 1500, height: 900 });
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  try {
    await page.goto(`${base}/acts/${id}/index.html`, { waitUntil: 'load', timeout: 45000 });
    await wait(1500);
    const hasPanel = await page.evaluate(() => !!document.querySelector('.act-layout[data-notif]'));
    summary.laws++;
    if (!hasPanel) return;
    summary.withPanel++;
    // open every Part so the lazily loaded ones are on the page
    const parts = await page.evaluate(() => { const ds = [...document.querySelectorAll('details.part')]; ds.forEach((d) => { d.open = true; }); return ds.length; });
    await wait(2500 + parts * 700);
    const total = await page.evaluate(() => document.querySelectorAll('.nf-badge').length);
    summary.badges += total;
    for (let i = 0; i < total; i++) {
      const r = await page.evaluate(async (i, phone) => {
        const b = document.querySelectorAll('.nf-badge')[i]; if (!b) return { gone: true };
        const prov = b.closest('.provision') || b.closest('#schedules'), title0 = prov.id === 'schedules' ? 'the Schedules, annexures and forms' : (prov.dataset.title || ''), want = +(/\((\d+)\)/.exec(b.textContent) || [])[1], no = prov.dataset.no || '', unit = document.querySelector('.act-layout').dataset.unit || 'Section';
        b.click(); await new Promise((r) => setTimeout(r, phone ? 80 : 700));   // desktop: long enough for the scroll tracker to try to override the choice
        const root = phone ? document.querySelector('.nf-sheet.open .nf-sheet-body') : document.getElementById('nf-panel-list');
        const title = phone ? (root && root.querySelector('h2') ? root.querySelector('h2').textContent : '') : document.getElementById('nf-panel-sec').textContent;
        const evs = root ? [...root.querySelectorAll('.tl-ev')] : [];
        const dates = evs.map((e) => (e.querySelector('time') || {}).getAttribute && e.querySelector('time').getAttribute('datetime')).filter((d) => d && /^\d{4}-\d\d-\d\d$/.test(d));
        const cap = phone ? 120 : 60;
        if (phone) { const c = document.querySelector('.nf-sheet-close'); if (c) c.click(); }
        return { id: prov.id, no, unit, title0, want, title, count: evs.length, cap, sorted: JSON.stringify(dates) === JSON.stringify([...dates].sort()) || JSON.stringify(dates) === JSON.stringify([...dates].sort().reverse()), hasChips: !!(root && root.querySelector('.tl-bar')) };
      }, i, phone);
      summary.checked++;
      if (r.gone) continue;
      const exp = r.no ? `History of ${r.unit} ${r.no}`.trim() : `History of ${r.title0 || r.unit}`;
      if (!r.title.startsWith(exp)) problems.push({ law: id, section: r.id, kind: 'wrong-section-label', detail: `expected "${exp}", got "${r.title.slice(0, 60)}"` });
      if (r.count !== Math.min(r.want, r.cap)) problems.push({ law: id, section: r.id, kind: 'count', detail: `button says ${r.want}, list has ${r.count}` });
      if (!r.sorted) problems.push({ law: id, section: r.id, kind: 'order', detail: 'dates not in order' });
    }
    if (errs.length) problems.push({ law: id, kind: 'script-error', detail: errs.slice(0, 2).join(' | ') });
  } catch (e) {
    problems.push({ law: id, kind: 'load', detail: String(e.message).slice(0, 120) });
  } finally { await page.close(); }
}
const queue = [...ids];
await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) { const id = queue.shift(); await sweep(id); process.stderr.write(`\r${ids.length - queue.length}/${ids.length} `); } }));
const by = {}; problems.forEach((p) => { (by[p.kind] ||= []).push(p); });
console.log(JSON.stringify({ mode: phone ? 'phone' : 'desktop', base, summary, problemCounts: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, v.length])), problems: problems.slice(0, 60) }, null, 1));
await browser.close();
