// External links from links.mjs --json: HEAD (then GET) each unique URL, 10 at a time, 2 per host. 404/410/DNS failure = broken;
// 401/403/429/5xx/timeouts = cannot be checked from a script (SECP's Cloudflare, for example) and are only counted.
import fs from 'node:fs';
const src = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const urls = [...new Set(src.externals.map(([u]) => u.split('#')[0]))];
const out = { ok: 0, broken: [], blocked: {}, timeout: 0 }; const perHost = new Map(); let i = 0;
const host = (u) => new URL(u).host;
async function one(u) {
  const h = host(u); while ((perHost.get(h) || 0) >= 2) await new Promise((r) => setTimeout(r, 100)); perHost.set(h, (perHost.get(h) || 0) + 1);
  try {
    for (const method of ['HEAD', 'GET']) {
      const c = new AbortController(); const t = setTimeout(() => c.abort(), 20000);
      let r; try { r = await fetch(u, { method, redirect: 'follow', signal: c.signal, headers: { 'user-agent': 'Mozilla/5.0 (link audit)' } }); } finally { clearTimeout(t); }
      if (r.status === 405 || r.status === 501) continue;
      if (r.ok) { out.ok++; if (method === 'GET') r.body?.cancel?.(); return; }
      if (r.status === 404 || r.status === 410) { if (method === 'HEAD') continue; out.broken.push([u, r.status]); return; }
      out.blocked[h + ' ' + r.status] = (out.blocked[h + ' ' + r.status] || 0) + 1; return;
    }
  } catch (e) { if (/ENOTFOUND/.test(String(e.cause || e))) out.broken.push([u, 'DNS']); else out.timeout++; }
  finally { perHost.set(h, perHost.get(h) - 1); }
}
async function run() { while (i < urls.length) { const u = urls[i++]; await one(u); } }
await Promise.all(Array.from({ length: 12 }, run));
fs.writeFileSync(process.argv[3] || '/tmp/dst/external.json', JSON.stringify({ n: urls.length, ...out }, null, 1));
console.log(urls.length, 'urls;', out.ok, 'ok;', out.broken.length, 'broken;', out.timeout, 'timeouts/unreachable;', Object.keys(out.blocked).length, 'host/status groups blocked');
