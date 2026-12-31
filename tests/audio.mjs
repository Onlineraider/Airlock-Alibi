// Renders all music and room sounds without speakers: nothing silent, nothing clipping,
// and the music during a match stays well behind the title theme.
// Run: node tests/audio.mjs
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
mkdirSync('.tmp', { recursive: true });
await build({ entryPoints: ['tests/audio.entry.ts'], bundle: true, format: 'iife', outfile: '.tmp/au.js', logLevel: 'error' });
writeFileSync('.tmp/au.html', '<!doctype html><meta charset="utf-8"><script src="au.js"></script>');

const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('file://' + resolve('.tmp/au.html'));

let failed = 0;
const check = (ok, name) => { if (!ok) { failed++; console.log('FAIL', name); } };
const db = (v) => (20 * Math.log10(v || 1e-9)).toFixed(1).padStart(6);
const { tracks, places, rooms } = await page.evaluate(() => ({ tracks: window.test.tracks, places: window.test.places, rooms: window.test.rooms }));
for (const r of rooms) check(places.includes(r), `room "${r}" has a sound`);

const level = {};
console.log('                 peak    rms (dBFS, default volume)');
for (const [kind, ids] of [['track', tracks], ['room', places]]) {
  for (const id of ids) {
    const m = await page.evaluate(([kind, id]) => window.test.measure({ [kind]: id }, kind === 'room' ? 30 : id === 'menu' ? 90 : 45), [kind, id]);
    level[`${kind}:${id}`] = m.rms;
    console.log(`${kind.padEnd(5)} ${id.padEnd(11)} ${db(m.peak)} ${db(m.rms)}`);
    check(m.rms > 0.0005, `${kind} ${id} is audible`);
    check(m.peak < 0.98, `${kind} ${id} does not clip`);
  }
}
for (const id of ['crew1', 'crew2', 'crew3', 'saboteur']) check(level[`track:${id}`] < level['track:menu'] * 0.75, `${id} stays behind the title theme`);
// The chase music tells the hiders how close the seeker is: every step nearer is louder.
const chase = [];
for (const danger of [0, 0.25, 0.5, 0.75, 1]) {
  const m = await page.evaluate((danger) => window.test.measure({ track: 'chase', level: danger }, 30), danger);
  console.log(`chase ${String(danger).padEnd(11)} ${db(m.peak)} ${db(m.rms)}`);
  check(m.peak < 0.98, `chase at ${danger} does not clip`);
  chase.push(m.rms);
}
for (let i = 1; i < chase.length; i++) check(chase[i] > chase[i - 1] * 1.15, `chase gets clearly louder at step ${i}`);
check(chase[4] > chase[0] * 4, 'chase right next to the seeker is far louder than from afar');
check(!errors.length, `no page errors: ${errors.join('; ')}`);
await browser.close();
console.log(failed ? `${failed} checks failed` : `all audio checks passed (${tracks.length} pieces, ${places.length} room sounds)`);
process.exit(failed ? 1 : 0);
