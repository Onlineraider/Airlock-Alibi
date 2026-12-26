// Every menu at the sizes people play on, in the browser and as the app.
// Run after `npm run build`: node tests/ui.mjs [folder for screenshots]
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { audit } from './audit.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
for (const name of Object.keys(process.env)) if (/^(https?|all)_proxy$/i.test(name)) delete process.env[name];

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = createServer((req, res) => {
  const path = normalize(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html';
  try {
    const data = readFileSync(join('dist', path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const URL_ = `http://127.0.0.1:${server.address().port}/`;

let failed = 0, passed = 0;
const check = (cond, label) => { if (cond) passed++; else { failed++; console.log('  FAIL:', label); } };
const browser = await chromium.launch();

const SIZES = [
  { name: 'phone', width: 866, height: 411, touch: true, lang: 'de', app: true },
  { name: 'small', width: 640, height: 320, touch: true, lang: 'en', app: true },
  { name: 'desktop', width: 1280, height: 720, touch: false, lang: 'de', app: false },
];

for (const size of SIZES) {
  console.log(`${size.name} ${size.width}x${size.height}`);
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: size.touch });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(([lang, app]) => {
    // a server address nothing answers: these checks must not reach the real one
    localStorage.setItem('airlock-alibi:prefs', JSON.stringify({ lang, name: 'Wwwwwwwwwwww', music: 0, sfx: 0, ambience: 0, shake: false, server: '127.0.0.1:9' }));
    if (app) window.AirlockHost = { share: () => JSON.stringify({ port: 8765, addresses: ['192.168.178.234'] }), send() {}, close() {}, lobbies() {}, invite() {} };
  }, [size.lang, size.app]);
  await page.goto(URL_);

  const t = size.lang === 'de'
    ? { single: 'Einzelspieler', multi: 'Mehrspieler', settings: 'Einstellungen', back: 'Zurück', rules: 'Alle Regeln', done: 'Fertig', me: 'Deine Figur', lan: 'WLAN', tabs: ['Farbe', 'Muster', 'Kleidung', 'Kopf', 'Extras'], hat: 'Zylinder', quick: 'Sofort spielen', menu: 'Menü', resume: 'Weiterspielen', quit: 'Zum Hauptmenü' }
    : { single: 'Singleplayer', multi: 'Multiplayer', settings: 'Settings', back: 'Back', rules: 'All rules', done: 'Done', me: 'Your character', lan: 'Wi-Fi', tabs: ['Colour', 'Pattern', 'Clothes', 'Head', 'Extras'], hat: 'Top hat', quick: 'Play now', menu: 'Menu', resume: 'Keep playing', quit: 'Quit to title' };
  const click = (name) => page.getByRole('button', { name, exact: true }).or(page.getByRole('tab', { name, exact: true })).first().click();
  const look = async (label, scope) => {
    const problems = await audit(page, scope);
    check(!problems.length, `${size.name} ${label}: ${problems.join(', ')}`);
    if (shots) await page.screenshot({ path: `${shots}/${size.name}-${label}.png` });
  };

  await look('title');
  // the wardrobe: every rail, and a choice that sticks
  await click(t.me);
  for (const tab of t.tabs) {
    await click(tab);
    await look(`wardrobe-${tab}`, '#modal');
  }
  await click(t.tabs[3]);
  await page.getByRole('radio', { name: t.hat, exact: true }).click();
  check((await page.evaluate(() => (JSON.parse(localStorage.getItem('airlock-alibi:prefs')).look >> 12) & 63)) === 5, `${size.name}: the chosen hat is saved`);
  await click(t.done);
  await click(t.single);
  await look('setup');
  await click(t.rules);
  await look('setup-rules', '#modal');
  await click(t.done);
  await click(t.me);
  await look('character', '#modal');
  await click(t.done);
  await click(t.back);
  await click(t.settings);
  await look('settings');
  await click(t.back);
  await click(t.multi);
  await look('multiplayer');
  if (size.app) {
    await click(t.lan);
    await look('multiplayer-lan');
  }
  await click(t.back);

  // the match menu: once an invisible button lay over the whole screen
  await click(t.quick);
  await page.locator('.hud.playing').waitFor({ timeout: 20000 });
  await click(t.menu);
  await look('match-menu', '.game-menu');
  const fits = await page.evaluate(() => { const p = document.querySelector('.game-menu'); return p.scrollHeight <= p.clientHeight + 1; });
  check(fits, `${size.name}: the match menu fits without scrolling`);
  await page.mouse.click(12, size.height - 12);
  await page.mouse.click(size.width / 2, 8);
  await page.waitForTimeout(500);
  check((await page.locator('.hud.playing').count()) === 1, `${size.name}: tapping beside the menu keeps you in the match`);
  await click(t.resume);
  check((await page.locator('.game-menu').count()) === 0, `${size.name}: the menu closes`);
  await click(t.menu);
  await click(t.quit);
  await page.locator('.title-screen').waitFor({ timeout: 5000 });
  check(errors.length === 0, `${size.name}: no page errors ${errors.join('; ')}`);
  await context.close();
}

await browser.close();
server.close();
console.log(`${passed} checks passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
