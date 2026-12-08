// Checks the section history panel, the collection section picker's search, and the Compare tool, in real Chrome:
//   node tools/audit/history_compare_check.mjs <baseUrl>
import puppeteer from 'puppeteer-core';
const base = (process.argv[2] || 'http://localhost:8096').replace(/\/$/, '');
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--no-sandbox'] });
const errors = [], out = {};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function open(path, w = 1400) {
  const page = await browser.newPage(); await page.setViewport({ width: w, height: 1000 });
  page.on('pageerror', (e) => errors.push(path + ' ' + e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(path + ' ' + m.text()));
  await page.goto(base + path, { waitUntil: 'load', timeout: 30000 }); return page;
}
// 1. history of a section
let page = await open('/acts/companies-act-2017/index.html'); await wait(3000);
out.badges = await page.evaluate(() => [...document.querySelectorAll('.nf-badge')].slice(0, 4).map((b) => b.closest('.provision').id + ': ' + b.textContent));
const target = await page.evaluate(() => { const bs = [...document.querySelectorAll('.nf-badge')]; const b = bs.find((x) => /History \((\d+)\)/.test(x.textContent) && +/\((\d+)\)/.exec(x.textContent)[1] >= 6) || bs[0]; return b ? b.closest('.provision').id : null; });
out.target = target;
await page.evaluate((id) => document.querySelector('#' + id + ' .nf-badge').click(), target); await wait(800);
const readPanel = () => page.evaluate(() => ({ label: document.getElementById('nf-panel-sec').textContent, dates: [...document.querySelectorAll('#nf-panel-list .tl-ev time')].map((t) => t.getAttribute('datetime') || t.textContent), years: [...document.querySelectorAll('#nf-panel-list .tl-year')].map((y) => y.textContent), chips: [...document.querySelectorAll('#nf-panel-list .tl-chip')].map((c) => c.innerText.replace(/\s+/g, ' ')) }));
out.panelAsc = await readPanel();
const asc = out.panelAsc.dates.filter((d) => /^\d{4}-/.test(d)); out.ascSorted = JSON.stringify(asc) === JSON.stringify([...asc].sort());
await page.evaluate(() => document.querySelector('#nf-panel-list [data-tl-o]').click()); await wait(300);
out.panelDesc = await readPanel(); const desc = out.panelDesc.dates.filter((d) => /^\d{4}-/.test(d)); out.descSorted = JSON.stringify(desc) === JSON.stringify([...desc].sort().reverse());
await page.evaluate(() => { const c = [...document.querySelectorAll('#nf-panel-list [data-tl-f]')].find((x) => x.dataset.tlF === 'note'); if (c) c.click(); }); await wait(300);
out.notesOnly = await page.evaluate(() => [...document.querySelectorAll('#nf-panel-list .tl-ev')].map((e) => e.className));
await page.evaluate(() => localStorage.removeItem('ldb-tl-order'));
await page.screenshot({ path: '/tmp/t/history.png' }); await page.close();

// 1a. desktop, real mouse: the History button of a long section must keep that section in the panel (the scroll tracker once overrode it)
for (const [w, h] of [[1440, 800], [1728, 1000]]) {
  page = await open('/acts/companies-act-2017/index.html', w); await page.setViewport({ width: w, height: h }); await wait(3000);
  await page.addStyleTag({ content: 'html{scroll-behavior:auto !important}' });
  await page.evaluate(() => { const y = document.getElementById('s-2').getBoundingClientRect().top + scrollY - 140; window.scrollTo(0, y); }); await wait(800);
  const pos = await page.evaluate(() => { const r = document.querySelector('#s-2 .nf-badge').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.mouse.click(pos.x, pos.y); await wait(2000);
  out['desktopClick_' + w] = await page.evaluate(() => ({ label: document.getElementById('nf-panel-sec').textContent.slice(0, 30), events: document.querySelectorAll('#nf-panel-list .tl-ev').length }));
  await page.evaluate(() => window.scrollBy(0, 300)); await wait(800);
  out['desktopAfterScroll_' + w] = await page.evaluate(() => document.getElementById('nf-panel-sec').textContent.slice(0, 30));
  await page.close();
}

// 1b. the same history on a phone: the sheet, its order and type buttons (the sheet must stay on its section), and the tab opened before any section is chosen
page = await open('/acts/companies-act-2017/index.html', 420); await wait(3000);
const sheet = () => page.evaluate(() => ({ title: (document.querySelector('.nf-sheet.open .nf-sheet-body h2') || {}).textContent, events: document.querySelectorAll('.nf-sheet.open .tl-ev').length }));
await page.evaluate(() => { localStorage.removeItem('ldb-tl-order'); document.querySelector('#s-2 .nf-badge').click(); }); await wait(700);
out.phoneOpen = await sheet();
await page.evaluate(() => document.querySelector('.nf-sheet.open [data-tl-o]').click()); await wait(400);
await page.evaluate(() => [...document.querySelectorAll('.nf-sheet.open [data-tl-f]')].find((b) => b.dataset.tlF === 'rule').click()); await wait(400);
out.phoneOrderThenRules = await sheet();
await page.evaluate(() => window.scrollBy(0, 1500)); await wait(900);
out.phoneAfterPageScroll = (await sheet()).title;
await page.evaluate(() => localStorage.removeItem('ldb-tl-order')); await page.close();
page = await open('/acts/companies-act-2017/index.html', 420); await wait(3000);
await page.evaluate(() => document.getElementById('nf-open').click()); await wait(700);
out.phoneTabAtLoad = await sheet(); await page.close();

// 2. Compare
page = await open('/compare.html?a=companies-act-2017&b=companies-ordinance-1984&diff=1&sync=0'); await wait(5000);
out.cmp = await page.evaluate(() => ({ url: location.search, diff: document.getElementById('cmp-diff').checked, sync: document.getElementById('cmp-sync').checked, finders: document.querySelectorAll('.cmp-find').length, life: document.getElementById('cmp-life').innerText, nextDisabled: document.getElementById('cmp-next').disabled }));
await page.evaluate(() => { document.getElementById('cmp-next').click(); }); await wait(800);
out.afterNext = await page.evaluate(() => document.getElementById('cmp-nav-msg').textContent);
await page.keyboard.press(']'); await wait(500); out.afterKey = await page.evaluate(() => document.getElementById('cmp-nav-msg').textContent);
// find a law by typing on the left
await page.evaluate(() => { const i = document.querySelector('.cmp-find'); i.focus(); i.value = 'easy ex'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await wait(600);
out.findRows = await page.evaluate(() => [...document.querySelectorAll('.sg-panel .sg-row')].slice(0, 3).map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
await page.evaluate(() => { const r = document.querySelector('.sg-panel .sg-row'); if (r) r.click(); }); await wait(4000);
out.afterFind = await page.evaluate(() => ({ left: document.getElementById('cmp-a').value, url: location.search, life: document.getElementById('cmp-life').innerText }));
await page.screenshot({ path: '/tmp/t/compare.png' }); await page.close();

// 3. collection picker: find the law, search inside the text
page = await open('/workspace.html'); 
await page.evaluate(() => localStorage.setItem('ldb-collections', JSON.stringify([{ name: 'Test', note: '', items: [], ts: Date.now() }]))); await page.reload({ waitUntil: 'load' }); await wait(2500);
await page.evaluate(() => document.querySelector('[data-picksec="0"]').click()); await wait(400);
await page.evaluate(() => { const i = document.querySelector('#pick-0 .pick-find'); i.focus(); i.value = 'companies act'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await wait(800);
out.pickFind = await page.evaluate(() => [...document.querySelectorAll('#pick-0 .sg-row')].slice(0, 3).map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
await page.evaluate(() => { const r = [...document.querySelectorAll('#pick-0 .sg-row')].find((x) => /^Companies Act, 2017/.test(x.innerText.trim())) || document.querySelector('#pick-0 .sg-row'); r.click(); }); await wait(2500);
await page.evaluate(() => { const f = document.querySelector('#pick-0 .pick-f'); f.value = 'liquidator'; f.dispatchEvent(new Event('input', { bubbles: true })); });
out.pickHeadingsOnly = await page.evaluate(() => document.querySelector('#pick-0 .pick-shown').textContent);
await page.evaluate(() => { const c = document.querySelector('#pick-0 .pick-txt'); c.click(); }); await wait(300);
out.pickInText = await page.evaluate(() => ({ shown: document.querySelector('#pick-0 .pick-shown').textContent, snip: [...document.querySelectorAll('#pick-0 .pick-row:not([hidden]) .pick-snip')].slice(0, 2).map((x) => x.textContent) }));
await page.evaluate(() => localStorage.removeItem('ldb-collections'));
await page.close();
console.log(JSON.stringify(out, null, 1)); console.log('errors:', errors.length ? errors : 'none');
await browser.close();
