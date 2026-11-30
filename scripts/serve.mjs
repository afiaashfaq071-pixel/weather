// Tiny static file server used by `npm run preview` (and imported by scripts/dev.mjs).
//   node scripts/serve.mjs [dir] [--port 4173] [--host 127.0.0.1]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.map': 'application/json',
};

export function createServer(dir, { onRequest } = {}) {
  const base = path.resolve(dir);
  return http.createServer((req, res) => {
    if (onRequest?.(req, res)) return;
    const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
    let file = path.join(base, urlPath);
    // Block path traversal.
    if (file !== base && !file.startsWith(base + path.sep)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) file = path.join(base, 'index.html'); // single-page-app fallback
    if (!fs.existsSync(file)) {
      res.writeHead(404).end('Not found – run `npm run build` first.');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
}

export function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    const tryPort = (p) => {
      server.once('error', (e) => (e.code === 'EADDRINUSE' && p < port + 20 ? tryPort(p + 1) : reject(e)));
      server.listen(p, host, () => resolve(p));
    };
    tryPort(port);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const dir = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'dist';
  const host = opt('--host', '127.0.0.1');
  const port = await listen(createServer(path.resolve(root, dir)), Number(opt('--port', process.env.PORT ?? 4173)), host);
  console.log(`Preview ready → http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
}
