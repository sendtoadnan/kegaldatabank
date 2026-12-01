// Minimal static server for previewing dist/ locally: `npm run serve`.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib.mjs';

const DIST = process.env.LDB_DIST || path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT) || 8080;
// the same headers Netlify will send (netlify.toml, the block for /*), so a local preview shows what a browser will enforce
const GLOBAL_HEADERS = {};
try {
  const toml = fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8');
  const block = toml.split('[[headers]]').find((b) => /for\s*=\s*"\/\*"/.test(b)) || '';
  for (const m of block.matchAll(/^\s*([A-Za-z-]+)\s*=\s*"(.*)"\s*$/gm)) if (m[1] !== 'for') GLOBAL_HEADERS[m[1]] = m[2];
} catch (_) { /* no netlify.toml */ }
try {   // the policy with the inline-script hashes, written by the build
  const h = fs.readFileSync(path.join(DIST, '_headers'), 'utf8');
  for (const m of h.matchAll(/^\s+([A-Za-z-]+):\s*(.*)$/gm)) GLOBAL_HEADERS[m[1]] = m[2];
} catch (_) { /* no _headers */ }
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.pdf': 'application/pdf',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
};

http
  .createServer((req, res) => {
    if (process.env.LDB_LOG) console.log(req.method, req.url);
    let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.join(DIST, path.normalize(rel));
    if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      // like Netlify: the site's own 404.html with status 404
      const nf = path.join(DIST, '404.html');
      if (fs.existsSync(nf)) { res.writeHead(404, { ...GLOBAL_HEADERS, 'content-type': 'text/html; charset=utf-8' }); return fs.createReadStream(nf).pipe(res); }
      res.writeHead(404, { 'content-type': 'text/plain' });
      return res.end('Not found');
    }
    res.writeHead(200, { ...GLOBAL_HEADERS, 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  })
  .listen(PORT, () => console.log(`Serving dist/ at http://localhost:${PORT}`));
