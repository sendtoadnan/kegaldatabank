// Opens every instrument page (and every Nth later Part, notifications tab and related page) at phone width in real Chrome:
// console/page errors, failed requests, horizontal overflow, empty reader. Usage: node sweep.mjs <baseUrl> <dist> [--all-parts]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const base = (process.argv[2] || 'http://localhost:8098').replace(/\/$/, '');
const dist = process.argv[3] || '/tmp/ldb-audit';
const acts = fs.readdirSync(path.join(dist, 'acts'));
const urls = [];
for (const a of acts) {
  urls.push(`/acts/${a}/index.html`);
  const files = fs.readdirSync(path.join(dist, 'acts', a));
  const parts = files.filter((f) => /^part-\d+\.html$/.test(f)); if (parts.length) urls.push(`/acts/${a}/${process.argv.includes('--all-parts') ? parts[parts.length - 1] : parts[0]}`);
  if (files.includes('notifications.html')) urls.push(`/acts/${a}/notifications.html`);
  if (files.includes('related.html')) urls.push(`/acts/${a}/related.html`);
}
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--no-sandbox'] });
const bad = []; let done = 0;
async function worker(list) {
  const p = await browser.newPage(); await p.setViewport(process.argv.includes('--desktop') ? { width: 1400, height: 900 } : { width: 375, height: 800, isMobile: true, hasTouch: true });
  let errs = []; p.on('console', (m) => { if (m.type() === 'error' && !/inline script violates the following Content Security Policy/.test(m.text())) errs.push(m.text().slice(0, 140)); });   // Netlify's own injected script (not ours) is blocked by our policy: known, see CLAUDE.md p.on('pageerror', (e) => errs.push('pageerror ' + e.message.slice(0, 140)));
  p.on('response', (r) => { if (r.status() >= 400) errs.push(`http ${r.status()} ${r.url().slice(0, 100)}`); });
  for (const u of list) {
    errs = [];
    try {
      await p.goto(base + u, { waitUntil: 'load', timeout: 45000 }); await new Promise((r) => setTimeout(r, 400));
      const m = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - window.innerWidth, prov: document.querySelectorAll('article.provision').length, h1: document.querySelector('h1')?.textContent.trim().slice(0, 50) || '' }));
      const issues = [...new Set(errs)]; if (m.over > 2) issues.push(`horizontal overflow ${m.over}px`); if (!m.h1) issues.push('no h1');
      if (/index\.html$/.test(u) && m.prov === 0) issues.push('no provisions shown');
      if (issues.length) bad.push([u, issues]);
    } catch (e) { bad.push([u, ['load failed: ' + e.message.slice(0, 80)]]); }
    done++;
  }
  await p.close();
}
const N = 4; const chunks = Array.from({ length: N }, (_, i) => urls.filter((_, k) => k % N === i));
await Promise.all(chunks.map(worker)); await browser.close();
console.log(`${done} pages opened at ${process.argv.includes('--desktop') ? '1400px (desktop)' : '375px (phone)'}; ${bad.length} with problems`);
for (const [u, i] of bad.slice(0, 60)) console.log(u, JSON.stringify(i));
