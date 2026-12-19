// Bundles src/ and assets/person.glb into one self-contained index.html (opens straight from disk, no server needed).
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';

const js = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  write: false,
  legalComments: 'none',
});

const css = await build({
  entryPoints: ['src/style.css'],
  bundle: true,
  minify: true,
  write: false,
});

const model = readFileSync('assets/person.glb').toString('base64');

const html = readFileSync('src/page.html', 'utf8')
  .replace('/*MODEL*/', () => `window.MODEL_B64="${model}";`)
  .replace('/*STYLE*/', () => css.outputFiles[0].text)
  .replace('/*SCRIPT*/', () => js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script'));

writeFileSync('index.html', html);
console.log(`index.html written (${(html.length / 1024).toFixed(0)} KB)`);
