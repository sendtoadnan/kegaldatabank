// Lighthouse (mobile and desktop) on a list of pages. Usage: node lighthouse.mjs <baseUrl> [paths...]
// Uses the installed Google Chrome. Prints the four category scores, Core Web Vitals and the failing audits.
import lighthouse from 'lighthouse';
import * as chromeLauncher from 'chrome-launcher';
const base = process.argv[2] || 'http://localhost:8098';
const pages = process.argv.slice(3).length ? process.argv.slice(3) : ['/', '/contents.html', '/search.html', '/notifications.html', '/forms.html', '/inspector.html', '/workspace.html', '/compare.html', '/acts/companies-act-2017/index.html', '/acts/debt-securities-trustees-regulations-2017/index.html', '/acts/income-tax-ordinance-2001/index.html', '/404.html'];
const chrome = await chromeLauncher.launch({ chromePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', chromeFlags: ['--headless=new', '--no-sandbox'] });
const rows = [];
for (const p of pages) for (const form of ['mobile', 'desktop']) {
  const cfg = form === 'desktop' ? { extends: 'lighthouse:default', settings: { formFactor: 'desktop', screenEmulation: { mobile: false, width: 1350, height: 940, deviceScaleFactor: 1, disabled: false }, throttling: { rttMs: 40, throughputKbps: 10240, cpuSlowdownMultiplier: 1 } } } : undefined;
  const r = await lighthouse(base + p, { port: chrome.port, output: 'json', logLevel: 'error', onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'] }, cfg);
  const l = r.lhr, c = l.categories, a = l.audits;
  const fails = Object.values(a).filter((x) => x.score !== null && x.score < 0.9 && x.scoreDisplayMode !== 'informative' && x.scoreDisplayMode !== 'notApplicable' && !/^(metrics|diagnostics|network|main-thread|resource-summary|total-byte-weight|third-party|script-treemap|screenshot|final)/.test(x.id)).map((x) => `${x.id}(${Math.round(x.score * 100)})`);
  rows.push({ p, form, perf: Math.round(c.performance.score * 100), a11y: Math.round(c.accessibility.score * 100), bp: Math.round(c['best-practices'].score * 100), seo: Math.round(c.seo.score * 100), lcp: Math.round(a['largest-contentful-paint']?.numericValue ?? 0), cls: +(a['cumulative-layout-shift']?.numericValue ?? 0).toFixed(3), tbt: Math.round(a['total-blocking-time']?.numericValue ?? 0), fails: fails.slice(0, 6).join(' ') });
  const x = rows.at(-1);
  if (process.env.SHIFTS && a['layout-shifts']?.details?.items?.length) for (const it of a['layout-shifts'].details.items.slice(0, 5)) console.log('   shift', (it.score ?? 0).toFixed(3), it.node?.snippet?.slice(0, 110) || '');
  console.log(`${form.padEnd(7)} ${p.padEnd(58)} perf ${x.perf} a11y ${x.a11y} bp ${x.bp} seo ${x.seo} | LCP ${x.lcp}ms CLS ${x.cls} TBT ${x.tbt}ms ${x.fails ? '| ' + x.fails : ''}`);
}
await chrome.kill();
