// Checks adding sections of a law to a collection, in real Chrome: node tools/audit/collections_check.mjs <baseUrl>
import puppeteer from 'puppeteer-core';
const base = (process.argv[2] || 'http://localhost:8096').replace(/\/$/, '');
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--no-sandbox'] });
const errors = [], out = {};
const page = await browser.newPage(); await page.setViewport({ width: 1100, height: 900 });
page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto(base + '/workspace.html', { waitUntil: 'load', timeout: 30000 });
await page.evaluate(() => { localStorage.setItem('ldb-collections', JSON.stringify([{ name: 'Winding up matter', note: '', items: [], ts: Date.now() }])); });
await page.reload({ waitUntil: 'load' }); await wait(2000);
await page.evaluate(() => document.querySelector('[data-picksec="0"]').click()); await wait(300);
out.opened = await page.evaluate(() => ({ hidden: document.getElementById('pick-0').hidden, expanded: document.querySelector('[data-picksec="0"]').getAttribute('aria-expanded'), laws: document.querySelectorAll('#pick-0 .pick-law option').length }));
await page.evaluate(() => { const s = document.querySelector('#pick-0 .pick-law'); s.value = 'companies-act-2017'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await wait(2500);
out.loaded = await page.evaluate(() => ({ rows: document.querySelectorAll('#pick-0 .pick-row').length, msg: document.querySelector('#pick-0 .pick-msg').textContent }));
// type a range and tick
await page.evaluate(() => { const r = document.querySelector('#pick-0 .pick-r'); r.value = '293, 296-298, 99999'; document.querySelector('#pick-0 .pick-rb').click(); });
out.ticked = await page.evaluate(() => ({ n: document.querySelector('#pick-0 .pick-n').textContent, msg: document.querySelector('#pick-0 .pick-msg').textContent, add: document.querySelector('#pick-0 .pick-add').textContent }));
// filter by words and tick all shown
await page.evaluate(() => { const f = document.querySelector('#pick-0 .pick-f'); f.value = 'winding up of unregistered'; f.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#pick-0 .pick-all').click(); });
out.filtered = await page.evaluate(() => ({ shown: [...document.querySelectorAll('#pick-0 .pick-row')].filter((r) => !r.hidden).length, n: document.querySelector('#pick-0 .pick-n').textContent }));
await page.evaluate(() => document.querySelector('#pick-0 .pick-add').click()); await wait(800);
out.after = await page.evaluate(() => ({ items: [...document.querySelectorAll('#col-0 .col-item a')].map((a) => a.innerText.replace(/\s+/g, ' ')), stored: JSON.parse(localStorage.getItem('ldb-collections'))[0].items.length, panelOpen: !document.getElementById('pick-0').hidden, msg: document.querySelector('#pick-0 .pick-msg').textContent, alreadyMarked: document.querySelectorAll('#pick-0 .pick-row input:disabled').length }));
await page.screenshot({ path: '/tmp/t/collection.png' });
// links open the section
out.link = await page.evaluate(() => document.querySelector('#col-0 .col-item a').getAttribute('href'));
await page.evaluate(() => localStorage.removeItem('ldb-collections'));
console.log(JSON.stringify(out, null, 1)); console.log('errors:', errors.length ? errors : 'none');
await browser.close();
