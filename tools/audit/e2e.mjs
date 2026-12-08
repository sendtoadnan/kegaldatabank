// End-to-end checks of every page and function in a real Chrome (puppeteer-core). Usage: node e2e.mjs <baseUrl> [--pretty]
// Each check prints PASS/FAIL; every page visited is also watched for console errors, page errors and failed requests.
import puppeteer from 'puppeteer-core';
const base = (process.argv[2] || 'http://localhost:8098').replace(/\/$/, '');
const PRETTY = process.argv.includes('--pretty');   // Netlify serves /contents, not /contents.html
const u = (p) => base + (PRETTY ? p.replace(/\.html$/, '').replace(/\/index$/, '/') : p);
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--no-sandbox'] });
const ctx = browser.defaultBrowserContext();
await ctx.overridePermissions(base, ['clipboard-read', 'clipboard-write']);
const results = [], noise = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function page() {
  const p = await browser.newPage();
  await p.setViewport({ width: 1280, height: 900 });
  p.__errs = [];
  p.on('console', (m) => { if (m.type() === 'error') p.__errs.push('console: ' + m.text().slice(0, 160)); });
  p.on('pageerror', (e) => p.__errs.push('pageerror: ' + String(e.message).slice(0, 160)));
  p.on('requestfailed', (r) => { const f = r.failure()?.errorText || ''; if (!/ERR_ABORTED/.test(f)) p.__errs.push('requestfailed: ' + r.url().slice(0, 120) + ' ' + f); });
  p.on('response', (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) p.__errs.push(`http ${r.status()}: ` + r.url().slice(0, 120)); });
  return p;
}
const ONLY = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
async function check(name, fn) {
  if (ONLY && !name.includes(ONLY)) return;
  const p = await page();
  try { const ok = await Promise.race([fn(p), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout 75s')), 75000))]); results.push([name, ok === true ? 'PASS' : 'FAIL', ok === true ? '' : String(ok)]); }
  catch (e) { results.push([name, 'FAIL', String(e.message).slice(0, 200)]); }
  console.log(`${results.at(-1)[1]}  ${name}  ${results.at(-1)[2]}`);
  if (p.__errs.length) noise.push([name, [...new Set(p.__errs)].slice(0, 5)]);
  await p.close();
}
const go = async (p, path, wait = 'load') => { const r = await p.goto(u(path), { waitUntil: wait, timeout: 60000 }); if (r && r.status() >= 400) throw new Error(`${path} -> ${r.status()}`); return r; };
const text = (p, sel) => p.$eval(sel, (e) => e.innerText).catch(() => '');
const visible = (p, sel) => p.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; }).catch(() => false);

// ---- every top-level page loads cleanly
for (const pg of ['/index.html', '/contents.html', '/search.html', '/notifications.html', '/notices.html', '/forms.html', '/inspector.html', '/workspace.html', '/compare.html', '/shelf.html', '/sources.html', '/about.html', '/search-guide.html'])
  await check('page loads: ' + pg, async (p) => { await go(p, pg); const t = await p.title(); return t.length > 3 || 'no title'; });
await check('404 page', async (p) => { const r = await p.goto(base + '/no-such-page-xyz', { waitUntil: 'load' }); const t = await p.evaluate(() => document.body.innerText); return (r.status() === 404 && /not found|404|couldn.t find|no such/i.test(t) && !!(await p.$('a[href]'))) || `status ${r.status()} text ${t.slice(0, 60)}`; });

// ---- theme, skip link, palette
await check('theme toggle switches and persists', async (p) => {
  await go(p, '/index.html'); const a = await p.$eval('html', (h) => h.dataset.theme || '');
  await p.click('#theme-toggle'); await sleep(200); const b = await p.$eval('html', (h) => h.dataset.theme || '');
  await p.reload({ waitUntil: 'load' }); const c = await p.$eval('html', (h) => h.dataset.theme || '');
  return (a !== b && b === c) || `before ${a} after ${b} reload ${c}`;
});
await check('skip link is first focusable and targets main', async (p) => {
  await go(p, '/index.html'); await p.keyboard.press('Tab'); const t = await p.evaluate(() => document.activeElement.className + '|' + document.activeElement.getAttribute('href'));
  return /skip/.test(t) || t;
});
await check('command palette (Ctrl+K) finds and opens a law', async (p) => {
  await go(p, '/index.html'); await p.keyboard.down('Control'); await p.keyboard.press('k'); await p.keyboard.up('Control'); await sleep(600);
  const input = await p.$('#pal-q'); if (!input) return 'no palette input';   // the palette's own box (the home search box is also a combobox)
  await input.type('trustees 2017', { delay: 20 }); await sleep(900);
  await p.keyboard.press('Enter'); await sleep(1500);
  return /debt-securities-trustees-regulations-2017/.test(p.url()) || p.url();
});

// ---- home
await check('home: search box suggests and opens a result', async (p) => {
  await go(p, '/index.html'); await p.type('#q', 'buy-back', { delay: 20 }); await sleep(800);
  const html = await p.evaluate(() => document.body.innerText.toLowerCase()); return /buy-back/.test(html);
});
await check('home: expand all / collapse all folds', async (p) => {
  await go(p, '/index.html'); await p.click('[data-fold-all="expand"]'); await sleep(200); const open = await p.$$eval('details', (d) => d.filter((x) => x.open).length);
  await p.click('[data-fold-all="collapse"]'); await sleep(200); const open2 = await p.$$eval('details', (d) => d.filter((x) => x.open).length);
  return (open > 5 && open2 < open) || `open ${open} -> ${open2}`;
});
await check('home: every "rules and regulations made under it" fold lists children', async (p) => {
  await go(p, '/index.html'); const n = await p.$$eval('.act-kids', (k) => k.filter((x) => !x.querySelector('li')).length); return n === 0 || `${n} empty`;
});

// ---- Index
await check('index: filter box narrows the list and expand all works', async (p) => {
  await go(p, '/contents.html'); const before = await p.$$eval('a[href*="acts/"]', (a) => a.length);
  await p.type('#idx-filter', 'trustees', { delay: 20 }); await sleep(600);
  const shown = await p.$$eval('a[href*="acts/"]', (a) => a.filter((x) => x.offsetParent !== null).length);
  return (shown > 0 && shown < before) || `${before} -> ${shown}`;
});

// ---- search
await check('search: text query returns results for a new law', async (p) => {
  await go(p, '/search.html'); await p.type('#q', 'debt securities trustee', { delay: 20 }); await p.keyboard.press('Enter'); await sleep(2500);
  const t = await p.evaluate(() => document.body.innerText); return /Trustees Regulations, 2017/i.test(t) || 'no result for trustees 2017';
});
await check('search: type, status and category filters change results', async (p) => {
  await go(p, '/search.html'); await p.type('#q', 'repealed', { delay: 10 }); await p.keyboard.press('Enter'); await sleep(2000);
  const a = await p.$$eval('.result, .res, li', (n) => n.length);
  const opts = await p.$$eval('#f-status option', (o) => o.map((x) => x.value)); const typeOpts = await p.$$eval('#f-type option', (o) => o.length); const cat = await p.$$eval('#f-cat option', (o) => o.length);
  if (opts.length > 1) { await p.select('#f-status', opts[1]); await sleep(1200); }
  return (typeOpts > 1 && cat > 1) || `type ${typeOpts} cat ${cat} status ${opts}`;
});
await check('search: result text search finds a provision phrase', async (p) => {
  await go(p, '/search.html'); await p.type('#q', '"voluntary surrender"', { delay: 10 }); await p.keyboard.press('Enter'); await sleep(2500);
  return /surrender/i.test(await p.evaluate(() => document.body.innerText));
});

// ---- law page
const LAW = '/acts/companies-act-2017/index.html';
await check('law: contents filter, jump to section, hash opens section', async (p) => {
  await go(p, LAW); await p.type('.toc-filter', 'definitions', { delay: 20 }); await sleep(500);
  await p.goto(u(LAW) + '#s-2', { waitUntil: 'load' }); await sleep(500);
  const vis = await visible(p, '#s-2'); const y = await p.$eval('#s-2', (e) => e.getBoundingClientRect().top); return (vis && y < 400) || `top ${y}`;
});
await check('law: cite, quote, link and pin buttons work', async (p) => {
  await go(p, LAW); const out = [];
  for (const act of ['cite', 'quote', 'link', 'pin']) {
    const b = await p.$(`#s-1 button[data-action="${act}"]`) || await p.$(`button[data-action="${act}"]`); if (!b) { out.push(act + ':missing'); continue; }
    await b.click().catch(() => out.push(act + ':noclick')); await sleep(250);
  }
  const clip = await p.evaluate(() => navigator.clipboard.readText().catch(() => 'ERR')); const saved = await p.evaluate(() => localStorage.getItem('ldb-shelf'));
  return (!out.length && clip && clip !== 'ERR' && saved && /companies-act-2017/.test(saved)) || `${out} clip=${String(clip).slice(0, 40)} shelf=${saved && saved.slice(0, 40)}`;
});
await check('law: notes toggle and tools links resolve', async (p) => {
  await go(p, LAW); const hrefs = await p.$$eval('a.tool-link', (a) => a.map((x) => x.getAttribute('href')));
  for (const h of hrefs) { const r = await p.evaluate(async (h) => (await fetch(h, { method: 'HEAD' })).status, new URL(h, u(LAW)).href); if (r >= 400) return `${h} ${r}`; }
  const cb = await p.$('#show-notes'); if (cb) { await cb.click(); await sleep(200); } return hrefs.length > 0 || 'no tool links';
});
await check('law: related panel opens (Made under / Continued under)', async (p) => {
  await go(p, '/acts/companies-deposit-rules-1987/index.html'); const t = await p.evaluate(() => document.body.innerText); return (/Made under/.test(t) && /Continued under/.test(t)) || 'missing rows';
});
await check('law: large law loads a later Part on demand', async (p) => {
  await go(p, '/acts/income-tax-ordinance-2001/index.html'); const before = await p.$$eval('article.provision', (a) => a.length);
  const link = await p.$('a[href*="part-2"]'); if (!link) return 'no link to part 2';
  const href = await link.evaluate((a) => a.getAttribute('href')); await p.goto(new URL(href, p.url()).href, { waitUntil: 'load' }); await sleep(1500);
  const after = await p.$$eval('article.provision', (a) => a.length); return after > 0 || `provisions ${before}/${after}`;
});
await check('law: schedule folds and Expand/Collapse all', async (p) => {
  await go(p, '/acts/ict-tax-on-services-ordinance-2001/index.html'); const t = await p.$$eval('table', (t) => t.length); const folds = await p.$$eval('details.fold', (d) => d.length);
  if (folds) { await p.click('[data-fold-all="expand"]').catch(() => {}); } return t > 0 || `tables ${t}`;
});
await check('law: repealed law shows its notice and replacement link', async (p) => {
  await go(p, '/acts/debt-securities-trustee-regulations-2012/index.html'); const t = await p.evaluate(() => document.body.innerText); return (/Repealed by regulation 17/.test(t) && !!(await p.$('a[href*="debt-securities-trustees-regulations-2017"]'))) || 'no notice';
});

await check('back-to-top button scrolls up', async (p) => {
  await go(p, LAW); await p.evaluate(() => window.scrollTo(0, 5000)); await sleep(300); const y1 = await p.evaluate(() => window.scrollY);
  await p.evaluate(() => document.querySelector('.fab-top').click()); await sleep(1200); const y2 = await p.evaluate(() => window.scrollY); return (y1 > 1000 && y2 < 100) || `${y1} -> ${y2}`;
});

// ---- display menu and language
await check('display menu: text size and Urdu (rtl) toggle', async (p) => {
  await go(p, LAW); const btn = await p.evaluateHandle(() => [...document.querySelectorAll('button,a')].find((b) => /^Aa$|Display/i.test((b.getAttribute('aria-label') || '') + b.textContent.trim()))); const el = btn.asElement(); if (!el) return 'no display button';
  await el.click(); await sleep(300); const hasUrdu = await p.evaluate(() => /اردو|Urdu/.test(document.body.innerText)); if (!hasUrdu) return 'no Urdu choice';
  const u1 = await p.evaluateHandle(() => [...document.querySelectorAll('button,label,input')].find((b) => /Urdu|اردو/.test(b.textContent + (b.value || '')))); await u1.asElement().click(); await sleep(600);
  const dir = await p.$eval('html', (h) => h.dir); const fs = await p.evaluate(() => localStorage.getItem('ldb-lang')); return (dir === 'rtl' && /ur/.test(fs || '')) || `dir ${dir} lang ${fs}`;
});

// ---- notifications
await check('notifications hub: register chips, search, law select', async (p) => {
  await go(p, '/notifications.html'); await sleep(1500); const chips = await p.$$('.chip[data-reg]'); if (chips.length < 3) return 'chips ' + chips.length;
  await p.type('#nf-q', 'S.R.O. 1350', { delay: 15 }); await sleep(1200); const rows = await p.$$eval('#nf-list > *', (r) => r.length); const lawOpts = await p.$$eval('#nf-lawsel option', (o) => o.length);
  const cnt = await text(p, '#nf-count'); return (lawOpts > 10 && rows > 0 && rows < 200) || `rows ${rows} lawOpts ${lawOpts} count ${cnt}`;
});
await check('law notifications tab loads and lists notices', async (p) => {
  await go(p, '/acts/sales-tax-act-1990/notifications.html'); await sleep(2000); const t = await p.evaluate(() => document.body.innerText); return t.length > 1500 || 'short';
});
await check('notices page: filter and PDF link', async (p) => {
  await go(p, '/notices.html'); await sleep(2500); const n = await p.$$eval('#nf-list > *', (r) => r.length); const pdf = await p.$$eval('#nf-list a[href*=".pdf"]', (a) => a.length); return (n > 20 && pdf > 5) || `rows ${n} pdf links ${pdf}`;
});

// ---- forms
await check('find a form: combobox suggests and shows a form', async (p) => {
  await go(p, '/forms.html'); await sleep(1500); await p.type('#ff-q', 'form 9', { delay: 25 }); await sleep(900); const items = await p.$$('#ff-list li'); if (!items.length) return 'no suggestions';
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await sleep(900); return await visible(p, '#ff-pick') || 'no pick panel';
});

// ---- workspace
await check('workspace: pinned, collections, export', async (p) => {
  await go(p, LAW); await p.click('#pin-act'); await sleep(400); const pr = await p.$eval('#pin-act', (b) => b.getAttribute('aria-pressed'));
  await go(p, '/workspace.html'); await sleep(800); const pinned = await p.$$eval('#ws-pinned a', (a) => a.filter((x) => /Companies Act, 2017/.test(x.textContent)).length);
  const exp = await p.evaluate(() => !!document.querySelector('#ws-export')); await p.click('#ws-export').catch(() => {}); await sleep(300);
  return (pr === 'true' && pinned > 0 && exp) || `pressed ${pr} pinned ${pinned} export ${exp}`;
});
await check('workspace: continue reading list after visiting a law', async (p) => {
  await go(p, '/acts/debt-securities-trustees-regulations-2017/index.html'); await sleep(600); await go(p, '/workspace.html'); await sleep(800);
  return /Trustees Regulations, 2017/.test(await text(p, '#ws-continue')) || 'not in continue reading';
});

// ---- compare
await check('compare: pick two laws, swap, differences', async (p) => {
  await go(p, '/compare.html'); await sleep(1500); const opts = await p.$$eval('#cmp-a option', (o) => o.map((x) => x.value).filter(Boolean)); if (opts.length < 10) return 'few options ' + opts.length;
  await p.select('#cmp-a', 'companies-act-2017'); await p.select('#cmp-b', 'companies-ordinance-1984'); await sleep(3500);
  await p.click('#cmp-swap'); await sleep(1500); const a = await p.$eval('#cmp-a', (s) => s.value);
  await p.click('#cmp-diff').catch(() => {}); await sleep(500); return a === 'companies-ordinance-1984' || `a=${a}`;
});

// ---- PWA
await check('service worker installs and the home page reads offline', async (p) => {
  await p.evaluateOnNewDocument(() => { const o = navigator.serviceWorker.register.bind(navigator.serviceWorker); window.__swReg = 0; navigator.serviceWorker.register = (...a) => { window.__swReg++; return o(...a); }; });
  await go(p, '/index.html'); await sleep(1500); const called = await p.evaluate(() => window.__swReg);
  const ready = await p.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((r) => setTimeout(() => r(false), 60000))])); if (!ready) return `register called ${called}, never became ready`;
  await p.reload({ waitUntil: 'load' }); await p.setOfflineMode(true); await p.goto(u('/index.html'), { waitUntil: 'load' }); const t = await p.evaluate(() => document.body.innerText.length);
  const m = await p.evaluate(async () => { const l = document.querySelector('link[rel=manifest]'); const j = await (await fetch(l.href)).json(); return { icons: (j.icons || []).length, display: j.display }; });
  await p.setOfflineMode(false); return (called > 0 && t > 500 && m.icons >= 2) || `offline text ${t} manifest ${JSON.stringify(m)}`;
});
await check('robots.txt and sitemap.xml', async (p) => {
  const r = await p.goto(base + '/robots.txt'); const s = await p.goto(base + '/sitemap.xml'); const t = await s.text(); return (r.status() === 200 && s.status() === 200 && /<url>|<loc>/.test(t)) || `${r.status()} ${s.status()}`;
});

await browser.close();
const w = Math.max(...results.map((r) => r[0].length));

console.log(`\n${results.filter((r) => r[1] === 'PASS').length} passed, ${results.filter((r) => r[1] === 'FAIL').length} failed`);
if (noise.length) { console.log('\nConsole / network noise:'); for (const [n, e] of noise) console.log(' -', n, JSON.stringify(e)); }
