// Every menu at the sizes people play on, in the browser and as the app, and the
// controls of the first-person view.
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

// ------------------------------------------------------------ first person
for (const size of SIZES) {
  console.log(`first person ${size.name}`);
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: size.touch });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    // test browsers capture the pointer erratically: check dragging without it, and the captured mouse below
    Element.prototype.requestPointerLock = () => Promise.reject(new Error('off in tests'));
    if (!localStorage.getItem('airlock-alibi:prefs')) localStorage.setItem('airlock-alibi:prefs', JSON.stringify({ lang: 'de', name: 'Test', music: 0, sfx: 0, ambience: 0, shake: false, server: '127.0.0.1:9' }));
  });
  await page.goto(URL_);
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click();
  const view = () => page.evaluate(() => JSON.parse(localStorage.getItem('airlock-alibi:prefs')).view);
  const looking = () => page.evaluate(() => document.querySelector('.view3d.marks').dataset.look.split(' ').map(Number));
  const shown = () => page.evaluate(() => [...document.querySelectorAll('.view3d')].filter((c) => getComputedStyle(c).display !== 'none').length);

  await click('Einstellungen');
  await page.getByRole('radio', { name: '3D', exact: true }).click();
  check((await view()) === 'first', `${size.name}: the setting is saved`);
  await click('Zurück');
  await click('Sofort spielen');
  await page.locator('.hud.playing').waitFor({ timeout: 20000 });
  await page.waitForTimeout(600);
  check((await shown()) === 2, `${size.name}: the 3D view is up`);
  const before = await looking();
  if (size.touch) {
    const cdp = await context.newCDPSession(page);
    const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y, id]) => ({ x, y, id })) });
    const y = size.height / 2;
    // one thumb holds the joystick while the other looks around
    await touch('touchStart', [[100, 300, 1]]);
    await touch('touchMove', [[100, 260, 1]]);
    await touch('touchStart', [[100, 260, 1], [500, y, 2]]);
    for (let i = 1; i <= 8; i++) await touch('touchMove', [[100, 260, 1], [500 + i * 20, y - i * 5, 2]]);
    check((await page.locator('.joy.live').count()) === 1, `${size.name}: the joystick is held while looking`);
    await page.waitForTimeout(200);
    await touch('touchEnd', []);
  } else {
    await page.mouse.move(700, 360);
    await page.mouse.down();
    await page.mouse.move(860, 320, { steps: 8 });
    await page.mouse.up();
  }
  await page.waitForTimeout(200);
  const after = await looking();
  check(after[0] - before[0] > 0.4 && after[1] > before[1], `${size.name}: dragging turns the head (${before} -> ${after})`);
  if (!size.touch) {
    // a captured mouse looks around without a button, and one wild jump is ignored
    const start = await looking();
    await page.evaluate(() => {
      Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => document.getElementById('world') });
      for (const movementX of [60, 4000, 60]) document.dispatchEvent(new MouseEvent('mousemove', { movementX }));
    });
    await page.waitForTimeout(200);
    const turned = (await looking())[0] - start[0];
    await page.evaluate(() => { delete document.pointerLockElement; });
    check(turned > 0.3 && turned < 0.5, `${size.name}: the captured mouse turns, without jumps (${turned.toFixed(2)})`);
  }
  const held = (await looking())[0];
  await page.keyboard.down('ArrowLeft');
  await page.waitForTimeout(400);
  await page.keyboard.up('ArrowLeft');
  await page.waitForTimeout(150);
  check((await looking())[0] < held - 0.3, `${size.name}: the arrow keys turn`);

  const map = () => page.evaluate(() => document.querySelector('.view3d.marks').dataset.map);
  check((await map()) === 'circle', `${size.name}: the radar is on to begin with`);
  await click('Menü');
  const over = await page.evaluate(() => [...document.querySelectorAll('.game-menu')].some((e) => e.scrollHeight > e.clientHeight + 1 || e.getBoundingClientRect().bottom > innerHeight));
  check(!over, `${size.name}: the match menu fits in 3D`);
  await click('Radar aus');
  await page.waitForTimeout(200);
  check((await map()) === 'front', `${size.name}: the radar can be switched off in the match`);
  await click('Menü');
  await click('Radar an');
  await click('Ansicht wechseln');
  check((await shown()) === 0 && (await view()) === 'first', `${size.name}: the button switches this match only`);
  await page.keyboard.press('KeyC');
  await page.waitForTimeout(200);
  check((await shown()) === 2, `${size.name}: C switches back`);
  await click('Menü');
  await click('Von oben (2D)');
  check((await shown()) === 0 && (await page.locator('.game-menu').count()) === 0, `${size.name}: the menu switches the view and closes`);
  await click('Menü');
  await click('Ich-Perspektive (3D)');
  if (shots) await page.screenshot({ path: `${shots}/${size.name}-first-person.png` });
  await click('Menü');
  await click('Zum Hauptmenü');
  await page.locator('.title-screen').waitFor({ timeout: 5000 });
  await page.waitForTimeout(1200);
  check((await shown()) === 0, `${size.name}: the menus show the station from above`);
  // a switched view does not change how the next match starts
  await click('Sofort spielen');
  await page.locator('.hud.playing').waitFor({ timeout: 20000 });
  check((await shown()) === 2, `${size.name}: the next match starts in the default view`);
  await click('Menü');
  await click('Zum Hauptmenü');
  await page.locator('.title-screen').waitFor({ timeout: 5000 });
  check(errors.length === 0, `${size.name}: no page errors ${errors.join('; ')}`);
  await context.close();
}

await browser.close();
server.close();
console.log(`${passed} checks passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
