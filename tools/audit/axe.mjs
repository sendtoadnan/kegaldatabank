// axe-core (WCAG 2.2 A/AA + best practice) on a list of pages in light and dark themes. Usage: node axe.mjs <baseUrl> [paths...]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const axeSrc = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const base = (process.argv[2] || 'http://localhost:8098').replace(/\/$/, '');
const pages = process.argv.slice(3).length ? process.argv.slice(3) : ['/index.html', '/contents.html', '/search.html?q=trustees', '/notifications.html', '/notices.html', '/forms.html', '/inspector.html', '/workspace.html', '/compare.html', '/shelf.html', '/sources.html', '/about.html', '/search-guide.html', '/404.html',
  '/acts/companies-act-2017/index.html', '/acts/debt-securities-trustees-regulations-2017/index.html', '/acts/ict-tax-on-services-ordinance-2001/index.html', '/acts/companies-deposit-rules-1987/index.html', '/acts/listed-companies-takeovers-ordinance-2002/index.html', '/acts/income-tax-ordinance-2001/index.html', '/acts/foreign-exchange-manual/index.html', '/acts/companies-act-2017/notifications.html', '/acts/companies-act-2017/related.html', '/acts/companies-regulations-2024/index.html'];
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new' });
let total = 0; const seen = new Map();
for (const path of pages) for (const theme of ['light', 'dark']) {
  const p = await browser.newPage(); await p.setViewport({ width: 1280, height: 900 });
  await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }]);
  if (process.env.SKIN) await p.evaluateOnNewDocument((k) => { try { localStorage.setItem('ldb-skin', k); } catch (_) {} }, process.env.SKIN);
  await p.goto(base + path, { waitUntil: 'load', timeout: 60000 }); await new Promise((r) => setTimeout(r, 1500));
  await p.evaluate(axeSrc);
  const r = await p.evaluate(() => axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } }));
  for (const v of r.violations) { total += v.nodes.length; const k = v.id + ' ' + theme; const e = seen.get(k) || { help: v.help, impact: v.impact, pages: [], sample: v.nodes[0].target.join(' ').slice(0, 90) + ' | ' + (v.nodes[0].failureSummary || '').split('\n')[1]?.slice(0, 100) }; e.pages.push(path); seen.set(k, e); }
  console.log(`${path} ${theme}: ${r.violations.length} violation(s), ${r.passes.length} rules passed${r.incomplete.length ? `, ${r.incomplete.length} need review` : ''}`);
  await p.close();
}
await browser.close();
console.log(`\n${total} violating nodes`); for (const [k, e] of seen) console.log(`- ${k} [${e.impact}] ${e.help} :: ${e.pages.length} page(s) e.g. ${e.pages[0]} :: ${e.sample}`);
