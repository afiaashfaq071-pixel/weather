// Dev server: builds unminified with source maps, serves dist/, rebuilds on change and live-reloads the page.
//   node scripts/dev.mjs [--port 5173] [--host 127.0.0.1]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAll } from '../build.mjs';
import { createServer, listen } from './serve.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);

const clients = new Set();
async function rebuild(reason) {
  const t = Date.now();
  try {
    await buildAll({ dev: true });
    console.log(`[dev] rebuilt in ${Date.now() - t} ms${reason ? ` (${reason})` : ''}`);
    clients.forEach((res) => res.write('data: reload\n\n'));
  } catch (err) {
    console.error('[dev] build failed:\n', err.message ?? err);
  }
}

await rebuild();
const server = createServer(path.join(root, 'dist'), {
  onRequest(req, res) {
    if (req.url !== '/__reload') return false;
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return true;
  },
});
const host = opt('--host', '127.0.0.1');
const port = await listen(server, Number(opt('--port', process.env.PORT ?? 5173)), host);
console.log(`[dev] http://${host === '0.0.0.0' ? 'localhost' : host}:${port}  (watching src/ and index.html)`);

let timer;
const onChange = (_evt, file) => {
  clearTimeout(timer);
  timer = setTimeout(() => rebuild(String(file ?? '')), 120);
};
fs.watch(path.join(root, 'src'), { recursive: true }, onChange);
fs.watch(path.join(root, 'index.html'), onChange);
