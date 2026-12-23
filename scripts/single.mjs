// Make one HTML file that holds the whole app and the map. It needs no server
// and no network. Usage: node scripts/single.mjs  ->  dist/by-heart.html
import { build } from 'vite';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url).pathname;
const made = await build({ root, configFile: false, base: './', logLevel: 'warn', publicDir: false,
  build: { write: false, target: 'es2022', assetsInlineLimit: 1e6, chunkSizeWarningLimit: 2000, modulePreload: false, rolldownOptions: { input: `${root}index.html` } } });
const files = Object.fromEntries((Array.isArray(made) ? made[0] : made).output.map((f) => [f.fileName, f]));
let html = String(files['index.html'].source);
const pull = (re, make) => { html = html.replace(re, (_, name) => make(files[name.replace(/^\.\//, '')])); };
// A string in the code must not end the script tag early.
pull(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/, (f) => { if (f.imports.length) throw new Error('more than one script'); globalThis.code = f.code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--'); return ''; });
pull(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/, (f) => `<style>${f.source}</style>`);
if (/(src|href)="\.\/assets/.test(html)) throw new Error('something is not inside the file');
const map = readFileSync(`${root}public/area.bin.gz`).toString('base64');
html = html.replace('</body>', () => `<script id="area-data" type="text/plain">${map}</script>\n<script type="module">${globalThis.code}</script>\n</body>`);
mkdirSync(`${root}dist`, { recursive: true });
writeFileSync(`${root}dist/by-heart.html`, html);
console.log(`dist/by-heart.html  ${(html.length / 1e6).toFixed(2)} MB`);
