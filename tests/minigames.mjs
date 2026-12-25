// Solves every task and repair minigame through real pointer input.
// Run after `npm run build`: node tests/minigames.mjs
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
mkdirSync('.tmp', { recursive: true });
await build({ entryPoints: ['tests/minigames.entry.ts'], bundle: true, format: 'iife', outfile: '.tmp/mg.js', logLevel: 'error' });
writeFileSync('.tmp/mg.html', '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="../dist/app.css"><div id="app"><div id="root" style="position:absolute;inset:0"></div></div><script src="mg.js"></script>');

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript(() => {
  localStorage.setItem('airlock-alibi:prefs', JSON.stringify({ lang: 'de' }));
  const orig = CanvasRenderingContext2D.prototype.fillText;
  window.texts = [];
  CanvasRenderingContext2D.prototype.fillText = function (s, ...a) { if (/^\d{5}$/.test(s)) window.texts.push(s); return orig.call(this, s, ...a); };
});
await page.goto('file://' + resolve('.tmp/mg.html'));

const box = async () => page.locator('.task-panel canvas').boundingBox();
let b;
const P = (x, y) => [b.x + (x / 520) * b.width, b.y + (y / 360) * b.height];
const click = async (x, y) => { await page.mouse.move(...P(x, y)); await page.mouse.down(); await page.mouse.up(); };
const drag = async (x1, y1, x2, y2, steps = 4) => { await page.mouse.move(...P(x1, y1)); await page.mouse.down(); await page.mouse.move(...P(x2, y2), { steps }); await page.mouse.up(); };
const hold = async (x, y, ms) => { await page.mouse.move(...P(x, y)); await page.mouse.down(); await page.waitForTimeout(ms); await page.mouse.up(); };
const done = () => page.evaluate(() => window.test.state.done);
const wait = (ms) => page.waitForTimeout(ms);
const pixel = (x, y) => page.evaluate(([x, y]) => [...document.querySelector('.task-panel canvas').getContext('2d').getImageData(x * 2, y * 2, 1, 1).data], [x, y]);

const solvers = {
  async wires() { for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) await drag(62, 66 + i * 76, 458, 66 + j * 76); },
  async download() { await click(260, 290); await wait(5600); },
  async upload() { await click(260, 290); await wait(5600); },
  async keypad() { await wait(200); const code = await page.evaluate(() => window.texts.at(-1)); for (const d of code) { const i = '1234567890'.indexOf(d); const k = i === 9 ? 10 : i; await click(294 + (k % 3) * 80, 110 + Math.floor(k / 3) * 68); } await click(454, 314); },
  async oxygen() { for (const d of '48213') { const i = '1234567890'.indexOf(d); await click(294 + (i % 3) * 80, 110 + Math.floor(i / 3) * 68); } await click(454, 314); },
  async filter() { for (let y = 70; y <= 290 && !(await done()); y += 28) for (let x = 210; x <= 440; x += 30) await drag(x, y, 60, 180, 2); },
  async calibrate() { for (let i = 0; i < 200 && !(await done()); i++) { await click(260, 298); await wait(70); } },
  async sort() { for (let i = 0; i < 6; i++) for (let k = 0; k < 3; k++) await drag(60 + i * 80, 80 + (i % 2) * 50, 95 + k * 165, 284); },
  async switches() { for (let n = 1; n < 64 && !(await done()); n++) { const bit = Math.log2(n & -n); await click(72 + Math.min(4, bit) * 94, 190); } },
  async align() { for (let v = 0; v <= 1 && !(await done()); v += 0.055) { await drag(55 + v * 410, 305, 55 + v * 410, 305, 1); await wait(1100); } },
  async asteroids() { for (let i = 0; i < 40 && !(await done()); i++) for (let y = 60; y < 320; y += 44) for (let x = 120; x < 440; x += 160) await click(x + (i % 4) * 30, y); },
  async scan() { await wait(8600); },
  async swipe() { await page.mouse.move(...P(95, 216)); await page.mouse.down(); for (let i = 1; i <= 10; i++) { await page.mouse.move(...P(95 + i * 36, 216)); await wait(80); } await page.mouse.up(); },
  async sequence() {
    const pads = [[145, 45], [295, 45], [145, 195], [295, 195]];
    for (let round = 0; round < 4 && !(await done()); round++) {
      const seq = [];
      let lit = -1, quiet = 0;
      const want = round + 2;
      for (let n = 0; n < 200 && (seq.length < want || quiet < 4); n++) {
        const now = [];
        for (let i = 0; i < 4; i++) { const p = await pixel(...pads[i]); if (p[3] > 200) now.push(i); }
        const cur = now.length === 1 ? now[0] : -1;
        if (cur !== -1 && cur !== lit && seq.length < want) seq.push(cur);
        quiet = cur === -1 && seq.length >= want ? quiet + 1 : 0;
        lit = cur;
        await wait(40);
      }
      await wait(500);
      for (const i of seq) { await click(pads[i][0] + 40, pads[i][1] + 40); await wait(300); }
    }
  },
  async water() { for (let i = 0; i < 3; i++) await hold(100 + i * 160, 325, 1750); },
  async samples() { await wait(3000); for (let i = 0; i < 5 && !(await done()); i++) { await click(70 + i * 92, 200); await wait(500); } },
  async fuelfill() { await hold(390, 235, 3400); },
  async fuelpour() { await hold(390, 328, 3400); },
  async lights() { for (const i of [0, 2, 3]) await click(72 + i * 94, 190); },
  async comms() { await drag(55 + 0.5 * 410, 295, 55 + 0.23 * 410, 295); },
  async reactor() { await hold(260, 180, 400); },
};

const ids = await page.evaluate(() => window.test.ids);
let failed = 0;
for (const id of ids) {
  await page.evaluate((k) => window.test.open(k), id);
  await wait(250);
  b = await box();
  await page.screenshot({ path: `.tmp/mg-${id}.png` });
  await solvers[id]();
  const ok = await done();
  if (!ok) failed++;
  console.log(ok ? 'ok  ' : 'FAIL', id);
}
console.log(`${ids.length - failed}/${ids.length} minigames solved, ${errors.length} page errors`, errors.slice(0, 5));
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
