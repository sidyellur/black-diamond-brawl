// Pack the 3D game into one self-contained HTML file for a private preview.
//   node scripts/preview.mjs <out.html>
// Preview hosts strip query strings, so the trail, seed and distance move to
// session storage. The source and the production build are untouched.
import { build } from 'vite';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const out = resolve(process.argv[2] ?? '.verify/preview.html');
const swap = {
  name: 'preview-location',
  enforce: 'pre',
  transform(code, id) {
    if (!/\/src\//.test(id)) return null;
    if (id.endsWith('/classic.ts')) return 'export const start = () => {};';
    return code
      .replace(/(?<![\w.])(window\.)?location\.search\b/g, 'globalThis.__preview.search')
      .replace(/(?<![\w.])(window\.)?location\.href\b/g, 'globalThis.__preview.href')
      .replace(/(?<![\w.])(window\.)?location\.assign\(/g, 'globalThis.__preview.go(');
  }
};
const result = await build({
  logLevel: 'error',
  plugins: [swap],
  build: {
    write: false,
    sourcemap: false,
    assetsInlineLimit: 1e8,
    modulePreload: false,
    rollupOptions: { input: resolve('src/main.ts'), output: { format: 'es', inlineDynamicImports: true } }
  }
});
const chunks = [result].flat()[0].output;
const js = chunks.find((c) => c.type === 'chunk').code;
const css = chunks.filter((c) => c.type === 'asset' && c.fileName.endsWith('.css')).map((c) => c.source).join('\n');
const html = readFileSync('index.html', 'utf8');
const style = html.match(/<style>([\s\S]*?)<\/style>/)[1];
const body = html.match(/<body>([\s\S]*?)<script type="module"/)[1];
const shim = `{
  const key = 'bdb-preview';
  let search = '';
  try { search = sessionStorage.getItem(key) || ''; } catch { search = ''; }
  globalThis.__preview = {
    search,
    href: 'https://preview.invalid/' + search,
    go(href) {
      try { sessionStorage.setItem(key, new URL(href, 'https://preview.invalid/').search); } catch {}
      location.reload();
    }
  };
}`;
const safe = (s) => s.replace(/<\/(script|style)/gi, '<\\/$1');
writeFileSync(out, `<title>Black Diamond preview</title>
<meta name="claude:search" content="A playable preview build of a 3D downhill snowboarding race game. Steer, jump, trick and check four rivals down a snowy mountain, with touch or keyboard controls.">
<style>${style}\n${safe(css)}</style>
${body}
<script>${shim}</script>
<script type="module">${safe(js)}</script>
`);
console.log(out, (Buffer.byteLength(readFileSync(out)) / 1e6).toFixed(2) + ' MB');
