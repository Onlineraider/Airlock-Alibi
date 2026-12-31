// Every menu at the sizes people play on, in the browser and as the app, and the
// controls of 2d and 3d matches.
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
  if (size.touch) {
    // browsers send no click for a second finger: the buttons must work while the joystick is held
    await page.waitForTimeout(800);
    const cdp = await context.newCDPSession(page);
    const fingers = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    const stick = { x: size.width * 0.15, y: size.height * 0.7, id: 1 };
    const map = await page.locator('.hud .key.tool').nth(1).boundingBox();
    await fingers('touchStart', [stick]);
    await fingers('touchMove', [{ ...stick, x: stick.x + 40 }]);
    await fingers('touchStart', [{ ...stick, x: stick.x + 40 }, { x: map.x + map.width / 2, y: map.y + map.height / 2, id: 2 }]);
    await page.waitForTimeout(80);
    await fingers('touchMove', [{ ...stick, x: stick.x + 41 }]);
    check(await page.locator('.map-frame').waitFor({ timeout: 3000 }).then(() => true, () => false), `${size.name}: a second finger presses buttons while walking`);
    await fingers('touchEnd', []);
    await page.keyboard.press('Tab');
    await page.locator('.map-frame').waitFor({ state: 'detached', timeout: 3000 });
  }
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

// ------------------------------------------------------------ 2d and 3d matches
// The host picks: 2d starts from above with sight all around, 3d starts in first
// person and lights only a cone, in either view.
for (const size of SIZES) {
  console.log(`2d and 3d ${size.name}`);
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: size.touch });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    // test browsers capture the pointer erratically: check dragging without it, and the captured mouse below
    Element.prototype.requestPointerLock = () => Promise.reject(new Error('off in tests'));
    // low quality: these browsers draw 3D without a graphics card
    if (!localStorage.getItem('airlock-alibi:prefs')) localStorage.setItem('airlock-alibi:prefs', JSON.stringify({ lang: 'de', name: 'Test', music: 0, sfx: 0, ambience: 0, shake: false, quality: 'low', server: '127.0.0.1:9' }));
  });
  await page.goto(URL_);
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click();
  const view = () => page.evaluate(() => JSON.parse(localStorage.getItem('airlock-alibi:prefs')).setup?.view);
  const looking = () => page.evaluate(() => document.querySelector('.view3d.marks').dataset.look.split(' ').map(Number));
  const shown = () => page.evaluate(() => [...document.querySelectorAll('.view3d')].filter((c) => getComputedStyle(c).display !== 'none').length);
  const map = () => page.evaluate(() => document.querySelector('.view3d.marks').dataset.map);
  // Without a graphics card 3D draws a few frames a second, and the game advances
  // by at most a twentieth of a second per frame: wait for results, not for clocks.
  const SLOW = 180000;
  const up = () => page.waitForFunction(() => document.querySelector('.view3d.marks')?.dataset.map, null, { timeout: SLOW });
  const becomes = (test, arg) => page.waitForFunction(test, arg, { timeout: 60000 }).then(() => true, () => false);
  const yawBelow = (limit) => becomes((v) => Number(document.querySelector('.view3d.marks').dataset.look.split(' ')[0]) < v, limit);
  const quit = async () => {
    await click('Menü');
    await click('Zum Hauptmenü');
    await page.locator('.title-screen').waitFor({ timeout: SLOW });
  };
  const start = async () => {
    await click('Sofort spielen');
    await page.locator('.hud.playing').waitFor({ timeout: SLOW });
  };

  // a 2d match
  await start();
  await page.waitForTimeout(600);
  check((await shown()) === 0, `${size.name}: a 2d match starts from above`);
  await click('Ansicht wechseln');
  await up();
  check((await shown()) === 2 && (await map()) === 'circle', `${size.name}: 3D in a 2d match has sight all around`);
  await quit();

  // a 3d match, picked while setting one up
  await click('Einzelspieler');
  await page.getByRole('radio', { name: '3D, Lichtkegel', exact: true }).click();
  check((await view()) === '3d', `${size.name}: the choice is remembered`);
  await click('Zurück');
  await start();
  await up();
  await page.waitForTimeout(600);
  check((await shown()) === 2, `${size.name}: a 3d match starts in first person`);
  check((await map()) === 'cone', `${size.name}: the radar shows the cone only`);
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
    await page.waitForTimeout(300);
    await touch('touchEnd', []);
  } else {
    await page.mouse.move(700, 360);
    await page.mouse.down();
    await page.mouse.move(860, 320, { steps: 8 });
    await page.mouse.up();
  }
  await becomes((v) => Number(document.querySelector('.view3d.marks').dataset.look.split(' ')[0]) - v > 0.4, before[0]);
  const after = await looking();
  check(after[0] - before[0] > 0.4 && after[1] > before[1], `${size.name}: dragging turns the head (${before} -> ${after})`);
  if (!size.touch) {
    // a captured mouse looks around without a button, and one wild jump is ignored
    const from = await looking();
    await page.evaluate(() => {
      Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => document.getElementById('world') });
      for (const movementX of [60, 4000, 60]) document.dispatchEvent(new MouseEvent('mousemove', { movementX }));
    });
    await becomes((v) => Number(document.querySelector('.view3d.marks').dataset.look.split(' ')[0]) - v > 0.3, from[0]);
    const turned = (await looking())[0] - from[0];
    await page.evaluate(() => { delete document.pointerLockElement; });
    check(turned > 0.3 && turned < 0.5, `${size.name}: the captured mouse turns, without jumps (${turned.toFixed(2)})`);
  }
  const held = (await looking())[0];
  await page.keyboard.down('ArrowLeft');
  const turns = await yawBelow(held - 0.3);
  await page.keyboard.up('ArrowLeft');
  check(turns, `${size.name}: the arrow keys turn`);

  await click('Menü');
  const over = await page.evaluate(() => [...document.querySelectorAll('.game-menu')].some((e) => e.scrollHeight > e.clientHeight + 1 || e.getBoundingClientRect().bottom > innerHeight));
  check(!over, `${size.name}: the match menu fits in 3D`);
  if (shots) await page.screenshot({ path: `${shots}/${size.name}-3d-menu.png` });
  await click('Von oben (2D)');
  check((await shown()) === 0 && (await page.locator('.game-menu').count()) === 0, `${size.name}: the menu switches the view and closes`);
  // from above the flashlight stays: point it with the mouse or the second thumb
  if (size.touch) {
    const cdp = await context.newCDPSession(page);
    const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y, id]) => ({ x, y, id })) });
    const x = size.width * 0.7, y = size.height / 2;
    await touch('touchStart', [[x, y, 1]]);
    await touch('touchMove', [[x - 45, y + 10, 1]]);
    await page.waitForTimeout(1500);
    check((await page.locator('.joy.aim.live').count()) === 1, `${size.name}: the second thumb points the flashlight`);
    if (shots) await page.screenshot({ path: `${shots}/${size.name}-flashlight.png` });
    await touch('touchEnd', []);
    check((await page.locator('.joy.aim.live').count()) === 0, `${size.name}: the aiming ring goes away`);
  } else {
    await page.mouse.move(size.width / 2 - 250, size.height / 2 + 40, { steps: 4 });
    await page.waitForTimeout(1500);
    if (shots) await page.screenshot({ path: `${shots}/${size.name}-flashlight.png` });
  }
  await page.keyboard.press('KeyC');
  check((await shown()) === 2, `${size.name}: C switches back`);
  // the light points where it was aimed from above (to the left)
  check(await becomes(() => Math.abs(Math.abs(Number(document.querySelector('.view3d.marks').dataset.look.split(' ')[0])) - Math.PI / 2) < 0.6), `${size.name}: both views share the direction (${await looking()})`);
  if (shots) await page.screenshot({ path: `${shots}/${size.name}-first-person.png` });
  await quit();
  await page.waitForTimeout(1200);
  check((await shown()) === 0, `${size.name}: the menus show the station from above`);
  check(errors.length === 0, `${size.name}: no page errors ${errors.join('; ')}`);
  await context.close();
}

await browser.close();
server.close();
console.log(`${passed} checks passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
