// Build pipeline: Tailwind CSS v4 (JS API) + esbuild.
//   node build.mjs          → production build into dist/ (index.html + app.js + app.css, plus single-file atmosphere.html)
//   imported by scripts/dev.mjs with { dev: true } for unminified, source-mapped output.
import { build } from 'esbuild';
import { compile } from 'tailwindcss';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(root, 'dist');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

/** Tailwind v4: collect candidate class tokens from the sources and compile only what is used. */
async function buildCss() {
  const candidates = new Set();
  for (const file of [...walk(path.join(root, 'src')), path.join(root, 'index.html')]) {
    if (!/\.(tsx?|html)$/.test(file)) continue;
    for (const tok of fs.readFileSync(file, 'utf8').split(/[\s"'`{};=<>]+/)) if (tok) candidates.add(tok);
  }
  const twDir = path.join(root, 'node_modules', 'tailwindcss');
  const compiler = await compile(fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8'), {
    base: path.join(root, 'src'),
    loadStylesheet: async (id, base) => {
      let p;
      if (id === 'tailwindcss') p = path.join(twDir, 'index.css');
      else if (id.startsWith('tailwindcss/')) p = path.join(root, 'node_modules', id.endsWith('.css') ? id : `${id}.css`);
      else p = path.resolve(base, id);
      return { path: p, base: path.dirname(p), content: fs.readFileSync(p, 'utf8') };
    },
  });
  return compiler.build([...candidates]);
}

export async function buildAll({ dev = false } = {}) {
  fs.rmSync(dist, { recursive: true, force: true });
  fs.mkdirSync(dist, { recursive: true });

  const css = await buildCss();
  fs.writeFileSync(path.join(dist, 'app.css'), css);

  await build({
    entryPoints: [path.join(root, 'src/main.tsx')],
    bundle: true,
    minify: !dev,
    sourcemap: dev ? 'inline' : false,
    format: 'iife',
    target: 'es2020',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': dev ? '"development"' : '"production"' },
    outfile: path.join(dist, 'app.js'),
    logLevel: 'warning',
  });

  // Static assets (PWA manifest + icons) are copied verbatim to the root of dist/.
  const publicDir = path.join(root, 'public');
  if (fs.existsSync(publicDir)) fs.cpSync(publicDir, dist, { recursive: true });

  const tpl = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const liveReload = dev ? '<script>new EventSource("/__reload").onmessage=()=>location.reload()</script>' : '';
  fs.writeFileSync(
    path.join(dist, 'index.html'),
    tpl.replace('<!--STYLES-->', '<link rel="stylesheet" href="./app.css" />').replace('<!--SCRIPT-->', `<script src="./app.js" defer></script>${liveReload}`),
  );

  let js = '';
  if (!dev) {
    // Fully self-contained single-file build (handy for sharing / opening straight from disk).
    js = fs.readFileSync(path.join(dist, 'app.js'), 'utf8').replace(/<\/script/gi, '<\\/script');
    fs.writeFileSync(path.join(dist, 'atmosphere.html'), tpl.replace('<!--STYLES-->', `<style>${css}</style>`).replace('<!--SCRIPT-->', `<script defer>${js}</script>`));
  }
  return { cssKb: css.length / 1024, jsKb: fs.statSync(path.join(dist, 'app.js')).size / 1024 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { cssKb, jsKb } = await buildAll();
    console.log(`Built dist/ — CSS ${cssKb.toFixed(1)} kB, JS ${jsKb.toFixed(1)} kB`);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
