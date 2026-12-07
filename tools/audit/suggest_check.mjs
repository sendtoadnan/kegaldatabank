// Checks the search suggestions in real Chrome: node tools/audit/suggest_check.mjs <baseUrl>
import puppeteer from 'puppeteer-core';
const base = (process.argv[2] || 'http://localhost:8096').replace(/\/$/, '');
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--no-sandbox'] });
const errors = [], out = {};
async function open(path) {
  const page = await browser.newPage(); await page.setViewport({ width: 1100, height: 800 });
  page.on('pageerror', (e) => errors.push(path + ' ' + e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(path + ' ' + m.text()));
  await page.goto(base + path, { waitUntil: 'load', timeout: 20000 }); return page;
}
const state = (page, sel) => page.evaluate((s) => {
  const p = document.querySelector(s).closest('.sg-host').querySelector('.sg-panel');
  return { open: !p.hidden, ghost: document.querySelector(s).closest('.sg-host').querySelector('.sg-ghost').innerText, chips: [...p.querySelectorAll('.sg-chip')].map((c) => c.innerText.replace(/\s+/g, ' ')), rows: [...p.querySelectorAll('.sg-row')].slice(0, 9).map((r) => r.innerText.replace(/\s+/g, ' ').trim()) };
}, sel);
async function type(page, sel, text) { await page.evaluate((s, t) => { const i = document.querySelector(s); i.focus(); i.value = t; i.dispatchEvent(new Event('input', { bubbles: true })); }, sel, text); await new Promise((r) => setTimeout(r, 1800)); }

console.log('start');
let page = await open('/index.html'); console.log('home loaded');
await type(page, '#q', 'easy ex'); out.home = await state(page, '#q');
await page.screenshot({ path: '/tmp/t/home.png' });
await page.keyboard.press('Tab'); out.afterTab = await page.evaluate(() => document.getElementById('q').value);
await type(page, '#q', 'sro 1350'); out.sro = await state(page, '#q');
await type(page, '#q', 'section 225'); out.sec = await state(page, '#q');
await type(page, '#q', 'eazy exit'); out.typo = (await state(page, '#q')).rows.slice(0, 2);
await page.keyboard.press('Escape'); out.escClosed = await page.evaluate(() => document.querySelector('.sg-panel').hidden);
await page.close();

page = await open('/contents.html');
await type(page, '#idx-filter', 'easy ex'); out.index = await state(page, '#idx-filter');
await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
await new Promise((r) => setTimeout(r, 500));
out.indexAfterPick = await page.evaluate(() => ({ value: document.getElementById('idx-filter').value, shown: [...document.querySelectorAll('.idx-item')].filter((x) => !x.hidden).length }));
await page.screenshot({ path: '/tmp/t/index.png' });
await page.close();

page = await open('/notifications.html');
await type(page, '#nf-q', 'striking'); out.hub = await state(page, '#nf-q');
await page.close();
page = await open('/inspector.html');
await type(page, '#insp-q', 'easy'); out.insp = (await state(page, '#insp-q')).rows.slice(0, 3);
await page.close();
page = await open('/search.html');
await type(page, '#q', 'aml'); out.search = (await state(page, '#q')).rows.slice(0, 4);
await page.screenshot({ path: '/tmp/t/search.png' });
await page.close();

// boxes with their own words: command palette, Find a form, Compare jump boxes, the in-law filter
const ghostOf = (page, sel) => page.evaluate((s) => { const i = document.querySelector(s); const g = i.closest('.sg-host') && i.closest('.sg-host').querySelector('.sg-ghost'); const p = i.closest('.sg-host') && i.closest('.sg-host').querySelector('.sg-panel'); return { ghost: g ? g.innerText : null, rows: p ? [...p.querySelectorAll('.sg-row')].slice(0, 5).map((r) => r.innerText.replace(/\s+/g, ' ').trim()) : null }; }, sel);
page = await open('/index.html');
await page.evaluate(() => document.getElementById('palette-open').click());
await new Promise((r) => setTimeout(r, 500));
await type(page, '#pal-q', 'easy ex'); await new Promise((r) => setTimeout(r, 2500));
out.palette = await page.evaluate(() => ({ ghost: document.querySelector('.pal-box .sg-ghost') && document.querySelector('.pal-box .sg-ghost').innerText, items: [...document.querySelectorAll('.pal-list li')].slice(0, 10).map((l) => l.innerText.replace(/\s+/g, ' ').trim()) }));
await page.close();
page = await open('/forms.html'); await new Promise((r) => setTimeout(r, 2500));
await type(page, '#ff-q', 'form 9'); out.forms = await ghostOf(page, '#ff-q'); await page.close();
page = await open('/acts/companies-act-2017/index.html');
await type(page, '#toc-filter', 'winding'); out.toc = await ghostOf(page, '#toc-filter'); await page.close();
page = await open('/compare.html?a=companies-act-2017&b=companies-ordinance-1984'); await new Promise((r) => setTimeout(r, 4000));
await type(page, '.cmp-jump', 'winding'); out.compare = await ghostOf(page, '.cmp-jump');
await page.evaluate(() => { const r = document.querySelector('.sg-row'); if (r) r.click(); }); await new Promise((r) => setTimeout(r, 800));
out.compareAfterPick = await page.evaluate(() => document.querySelector('.cmp-jump').value);
await page.close();
console.log(JSON.stringify(out, null, 1)); console.log('errors:', errors.length ? errors : 'none');
await browser.close();
