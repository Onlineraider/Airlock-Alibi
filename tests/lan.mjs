// Playing on the local network the way the Android app does it: the app's Java
// server runs on a desktop JVM, a browser page stands in for the app's WebView,
// and guests join over the network address.
// Run after `npm run build`: node tests/lan.mjs   (needs a JDK and Chromium)
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { createInterface } from 'node:readline';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const PORT = Number(process.env.PORT ?? 8799);
const IP = Object.values(networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal)?.address;
if (!IP) { console.log('This test needs a network address other than 127.0.0.1.'); process.exit(1); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0;
const check = (cond, label) => { if (cond) passed++; else { failed++; console.log('  FAIL:', label); } };

// ------------------------------------------------------------ the Java side

mkdirSync('.tmp/java', { recursive: true });
execFileSync('javac', ['-nowarn', '-d', '.tmp/java', 'android/app/src/main/java/app/airlockalibi/LanServer.java', 'android/test/Harness.java'], { stdio: ['ignore', 'ignore', 'inherit'] });
const java = spawn('java', ['-cp', '.tmp/java', 'Harness', 'dist', String(PORT)], { stdio: ['pipe', 'pipe', 'inherit'] });
const say = (line) => java.stdin.write(`${line}\n`);
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');

let ready;
const started = new Promise((r) => (ready = r));
const queue = [];
let host = null, pumping = false;

/** Hand the server's events to the page, in order. */
async function pump() {
  if (pumping || !host) return;
  pumping = true;
  while (queue.length) {
    const [type, ...args] = queue.shift();
    await host.evaluate(([t, a]) => window.__lan?.[t](...a), [type, args]).catch(() => {});
  }
  pumping = false;
}
createInterface({ input: java.stdout }).on('line', (line) => {
  const [type, id, a, b] = line.split(' ');
  if (type === 'ready') return ready(Number(id));
  if (type === 'open') queue.push(['open', Number(id), a, b]);
  if (type === 'message') queue.push(['message', Number(id), Buffer.from(a, 'base64').toString('utf8')]);
  if (type === 'closed') queue.push(['closed', Number(id)]);
  void pump();
});

// ------------------------------------------------------------ the pages

const port = await started;
// guests reach the host directly, never through a proxy that may be configured here
for (const name of Object.keys(process.env)) if (/^(https?|all)_proxy$/i.test(name)) delete process.env[name];
const browser = await chromium.launch();
const errors = [];
const invites = [];

async function open(name, url, viewport, app) {
  const context = await browser.newContext({ viewport, hasTouch: viewport.height < 500 });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.addInitScript((n) => {
    localStorage.setItem('airlock-alibi:prefs', JSON.stringify({ lang: 'de', name: n, music: 0, sfx: 0, ambience: 0, shake: false }));
  }, name);
  if (app) {
    await page.exposeFunction('__share', (on) => {
      say(`share ${on ? 1 : 0}`);
      return JSON.stringify({ port, addresses: [IP] });
    });
    await page.exposeFunction('__send', (id, text) => say(`send ${id} ${b64(text)}`));
    await page.exposeFunction('__close', (id, code) => say(`close ${id} ${code}`));
    await page.exposeFunction('__lobbies', (json) => say(`lobbies ${b64(json)}`));
    await page.exposeFunction('__invite', (text) => invites.push(text));
    await page.addInitScript(() => {
      window.AirlockHost = {
        share: (on) => window.__share(on), send: (id, text) => void window.__send(id, text),
        close: (id, code) => void window.__close(id, code), lobbies: (json) => void window.__lobbies(json), invite: (text) => void window.__invite(text),
      };
    });
  }
  await page.goto(url);
  return page;
}

const button = (page, name) => page.getByRole('button', { name, exact: true });
const seats = (page) => page.locator('.roster li.is-human').count();
const until = async (fn, ms = 10000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await sleep(150); }
  return false;
};

console.log('hosting');
host = await open('Gastgeber', `http://127.0.0.1:${port}/index.html`, { width: 900, height: 420 }, true);
let ticking = false;
const clock = setInterval(() => {
  if (ticking) return;
  ticking = true;
  void host.evaluate(() => window.__lan?.tick()).catch(() => {}).finally(() => (ticking = false));
}, 50);

await button(host, 'Mehrspieler').click();
await host.screenshot({ path: '.tmp/lan-menu.png' });
await button(host, 'Lobby auf diesem Gerät hosten').click();
check(await until(async () => (await host.locator('.lanbox .qr svg').count()) === 1), 'the host sees a QR code');
const code = (await host.locator('.codebar strong').textContent()) ?? '';
check(/^[A-Z]{5}$/.test(code), 'and a room code');
check((await host.locator('.lanbox li').first().textContent()) === `${IP}:${port}`, 'and the address');
await host.screenshot({ path: '.tmp/lan-host.png' });
await button(host, 'Einladen').click();
check(await until(() => invites.some((t) => t.includes(`http://${IP}:${port}/?room=${code}`))), 'the invitation holds the address');

console.log('a browser joins');
const guest = await open('Gast', `http://${IP}:${port}/?room=${code}`, { width: 844, height: 390 }, false);
check((await guest.locator('input.code').inputValue()) === code, 'the code is filled in');
check((await guest.getByText('Adresse des Mehrspieler-Servers').count()) === 0, 'guests are not asked for a server');
await button(guest, 'Beitreten').first().click();
check(await until(async () => (await seats(host)) === 2 && (await seats(guest)) === 2), 'both sit in the lobby');
await guest.screenshot({ path: '.tmp/lan-guest.png' });

console.log('another app joins by address');
const app2 = await open('App2', `http://127.0.0.1:${port}/index.html`, { width: 900, height: 420 }, true);
await button(app2, 'Mehrspieler').click();
await app2.locator('.lan input').fill(`${IP}:${port}`);
await button(app2, 'Verbinden').click();
check(await until(async () => (await app2.locator('.lobbies li', { hasText: 'Gastgeber' }).count()) === 1), 'it sees the hosted lobby');
await app2.locator('.lobbies li', { hasText: 'Gastgeber' }).getByRole('button').click();
check(await until(async () => (await seats(host)) === 3), 'and joins it');
check(await app2.evaluate(() => window.__back()), 'back button leaves the lobby');
check(await until(async () => (await seats(host)) === 2), 'the seat is free again');
await app2.context().close();

console.log('match');
await button(host, 'Mit Bots füllen').click();
await button(host, 'Runde starten').click();
const phase = (page) => page.evaluate(() => window.__airlock?.session.view?.phase);
check(await until(async () => (await phase(host)) === 'play' && (await phase(guest)) === 'play', 20000), 'both are in the match');
const at = () => guest.evaluate(() => ({ x: window.__airlock.session.view.you.x, y: window.__airlock.session.view.you.y }));
const before = await at();
await guest.keyboard.down('d');
await sleep(900);
await guest.keyboard.up('d');
await guest.keyboard.down('a');
await sleep(400);
await guest.keyboard.up('a');
await guest.keyboard.down('s');
await sleep(600);
await guest.keyboard.up('s');
const after = await at();
check(Math.hypot(after.x - before.x, after.y - before.y) > 20, 'the guest can walk');
await host.screenshot({ path: '.tmp/lan-match.png' });
check(await host.evaluate(() => window.__back()), 'back button opens the menu');
check((await button(host, 'Weiterspielen').count()) === 1, 'the menu is open');
check(await host.evaluate(() => window.__back()), 'and closes it again');

console.log('network tests against the app’s server');
for (const test of ['tests/publiclobby.mjs', 'tests/hidemp.mjs']) {
  const run = spawn('node', [test], { env: { ...process.env, SERVER: `ws://127.0.0.1:${port}` } });
  let out = '';
  run.stdout.on('data', (d) => (out += d));
  run.stderr.on('data', (d) => (out += d));
  const status = await new Promise((r) => run.on('close', r));
  console.log(`  ${test}: ${out.trim().split('\n').join('\n  ')}`);
  check(status === 0, test);
}

console.log('the host leaves');
await host.evaluate(() => window.__back());
await button(host, 'Zum Hauptmenü').click();
check(await until(async () => (await guest.getByRole('alert').count()) === 1), 'the guest is told');
check(await until(async () => (await host.locator('.title-screen').count()) === 1), 'the host is back at the title');
check((await host.evaluate(() => window.__back())) === false, 'back on the title screen closes the app');
await sleep(500);
const reachable = await fetch(`http://${IP}:${port}/lobbies`, { signal: AbortSignal.timeout(3000) }).then(() => true, () => false);
check(!reachable, 'the server is closed to the network afterwards');
const own = await fetch(`http://127.0.0.1:${port}/lobbies`).then((r) => r.json());
check(own.lobbies.length === 0, 'and lists nothing');

check(errors.length === 0, `no page errors ${errors.join('; ')}`);
clearInterval(clock);
await browser.close();
say('quit');
console.log(`${passed} checks passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
