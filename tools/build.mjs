// Builds the static site into dist/. Upload the contents of dist/ to any webspace.
import { build } from 'esbuild';
import { cpSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';

// shown in the game; the updater compares builds. CI numbers releases v1.1.N.
const version = process.env.GITHUB_RUN_NUMBER ? `1.1.${process.env.GITHUB_RUN_NUMBER}` : 'dev';
const id = `${version}-${process.env.GITHUB_SHA?.slice(0, 10) ?? Date.now().toString(36)}`;
// What the Android app must be able to do for these files. Raise together with
// Updater.SHELL when the page starts to need something new from the app.
const SHELL = 1;

rmSync('dist', { recursive: true, force: true });
cpSync('public', 'dist', { recursive: true });
await build({
  entryPoints: { app: 'client/main.ts' },
  bundle: true,
  minify: true,
  // the 3D view (three.js) becomes a file of its own, fetched only when it is used
  format: 'esm',
  splitting: true,
  chunkNames: '[name]-[hash]',
  target: ['es2020', 'safari15'],
  outdir: 'dist',
  define: { __VERSION__: JSON.stringify(version), __BUILD__: JSON.stringify(id) },
  loader: { '.woff2': 'file', '.woff': 'empty' },
  assetNames: 'fonts/[name]',
  legalComments: 'none',
  logLevel: 'warning',
});

// the licences of what is bundled travel with the website
const read = (p) => readFileSync(join('node_modules', p), 'utf8').trim();
writeFileSync('dist/licenses.txt', [
  ['three.js (3D view)', read('three/LICENSE')],
  ['qrcode-generator (invite codes), by Kazuhiko Arase', `The MIT License. Copyright (c) 2009 Kazuhiko Arase\n\n${read('three/LICENSE').replace(/^[\s\S]*?(?=Permission is hereby)/, '')}`],
  ['Oxanium (font)', read('@fontsource/oxanium/LICENSE')],
  ['Atkinson Hyperlegible (font)', read('@fontsource/atkinson-hyperlegible/LICENSE')],
].map(([name, text]) => `${'='.repeat(70)}\n${name}\n${'='.repeat(70)}\n\n${text}\n`).join('\n'));

// a new address for the entry files, so that no cache can hand out old ones
writeFileSync('dist/index.html', readFileSync('dist/index.html', 'utf8')
  .replace('href="app.css"', `href="app.css?v=${id}"`)
  .replace('src="app.js"', `src="app.js?v=${id}"`));
writeFileSync('dist/version.json', `${JSON.stringify({ version, build: id, shell: SHELL })}\n`);

const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const files = walk('dist').map((f) => relative('dist', f).replaceAll('\\', '/')).filter((f) => f !== 'sw.js' && f !== 'version.json' && !f.endsWith('.map'));
const hash = createHash('sha1');
for (const f of files) hash.update(readFileSync(join('dist', f)));
writeFileSync('dist/sw.js', readFileSync('dist/sw.js', 'utf8').replace('__VERSION__', hash.digest('hex').slice(0, 10)).replace('__FILES__', JSON.stringify(['./', ...files])));
const kb = files.reduce((a, f) => a + statSync(join('dist', f)).size, 0) / 1024;
console.log(`dist/ (${id}): ${files.length + 2} files, ${kb.toFixed(0)} KB`);
