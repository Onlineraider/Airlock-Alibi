// The updater: the website noticing new files, the app's button, and the native
// part that fetches them. Builds dist/ as version 1.1.7 first.
//   node tests/update.mjs   (needs a JDK, zip and Chromium)
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
let failed = 0, passed = 0;
const check = (cond, label) => { if (cond) passed++; else { failed++; console.log('  FAIL:', label); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

execFileSync('node', ['tools/build.mjs'], { stdio: 'ignore', env: { ...process.env, GITHUB_RUN_NUMBER: '7', GITHUB_SHA: 'testbuild0' } });
const built = JSON.parse(readFileSync('dist/version.json', 'utf8'));
check(built.version === '1.1.7', 'the build knows its version');
check(readFileSync('dist/index.html', 'utf8').includes(`app.js?v=${built.build}`), 'entry files have an address per build');

// ------------------------------------------------------------ the native part
rmSync('.tmp/updater', { recursive: true, force: true });
mkdirSync('.tmp/updater/classes', { recursive: true });
execFileSync('zip', ['-qr', '../.tmp/updater/web.zip', '.'], { cwd: 'dist' });
execFileSync('javac', ['-nowarn', '-d', '.tmp/updater/classes', 'android/app/src/main/java/app/airlockalibi/Updater.java', 'android/test/UpdaterTest.java'], { stdio: ['ignore', 'ignore', 'pipe'] });
try {
  process.stdout.write(execFileSync('java', ['-cp', '.tmp/updater/classes', 'UpdaterTest', '.tmp/updater', '.tmp/updater/web.zip'], { stdio: ['ignore', 'pipe', 'ignore'] }));
  passed++;
} catch (e) {
  process.stdout.write(e.stdout ?? '');
  check(false, 'the app updater (see above)');
}

// ------------------------------------------------------------ the pages
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
let onServer = null;      // another version.json than the one that was built
let marker = 'old';
const server = createServer((req, res) => {
  let path = req.url.split('?')[0];
  if (path === '/') path = '/index.html';
  try {
    let body = path === '/marker.txt' ? Buffer.from(marker)
      : path === '/version.json' && onServer ? Buffer.from(JSON.stringify(onServer)) : readFileSync(join('dist', path));
    // a webspace that lets browsers keep files for a long time
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'text/plain', 'cache-control': path === '/version.json' ? 'no-store' : 'max-age=86400' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const errors = [];

async function open(app) {
  const context = await browser.newContext({ viewport: { width: 844, height: 390 }, serviceWorkers: 'allow' });
  await context.addInitScript((isApp) => {
    localStorage.setItem('airlock-alibi:prefs', JSON.stringify({ lang: 'de', name: 'Test', music: 0, sfx: 0, ambience: 0 }));
    if (!isApp) return;
    window.__calls = [];
    window.AirlockHost = { update: (n) => window.__calls.push(`update ${n}`), booted: () => window.__calls.push('booted'), share: () => '{}', send() {}, close() {}, lobbies() {}, invite() {} };
  }, app);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  let loads = 0;
  page.on('load', () => loads++);
  return { context, page, loads: () => loads };
}
const notice = (page) => page.locator('.update-notice button');
const version = (page) => page.getByRole('button', { name: 'Version 1.1.7' });

{ // a website that is up to date
  const { context, page, loads } = await open(false);
  let latest = 'v1.1.7';
  await context.route('https://api.github.com/**', (route) => route.fulfill({ json: { tag_name: latest }, headers: { 'access-control-allow-origin': '*' } }));
  await page.goto(url);
  await sleep(1500);
  check(await notice(page).count() === 0 && loads() === 1, 'up to date: nothing to see');
  const says = (text) => page.getByText(text).waitFor({ timeout: 4000 }).then(() => true, () => false);
  await version(page).click();
  check(await says('Du hast die neueste Version'), 'asking says that all is current');
  latest = 'v1.1.12';
  await version(page).click();
  check(await says('Auf GitHub gibt es schon 1.1.12'), 'a webspace behind GitHub is pointed out');

  // new files arrive while the page is open
  onServer = { version: '1.1.8', build: 'next', shell: 1 };
  await version(page).click();
  await notice(page).waitFor({ timeout: 5000 });
  check((await notice(page).textContent()) === 'Auf 1.1.8 aktualisieren', 'the button names the new version');
  onServer = null;
  await Promise.all([page.waitForEvent('load'), notice(page).click()]);
  await sleep(800);
  check(loads() === 2 && await notice(page).count() === 0, 'pressing it loads the new files');
  await context.close();
}

{ // stale right at the start: reloads by itself, but never in circles
  onServer = { version: '1.1.8', build: 'next', shell: 1 };
  const { context, page, loads } = await open(false);
  await page.goto(url);
  await sleep(4000);
  check(loads() === 2, `a stale page reloads by itself once (${loads()} loads)`);
  check(await notice(page).count() === 1, 'and offers the button if that did not help');
  onServer = null;
  await context.close();
}

{ // the offline cache must not hand out old files
  const { context, page } = await open(false);
  await page.goto(url);
  const read = () => page.evaluate(() => fetch('marker.txt').then((r) => r.text()));
  await page.evaluate(async () => { await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  check(await read() === 'old', 'the page runs under its service worker');
  marker = 'new';
  check(await read() === 'new', 'a changed file arrives although the server allows keeping it for a day');
  onServer = { version: '1.1.8', build: 'next', shell: 1 };
  check((await page.evaluate(() => fetch('version.json').then((r) => r.json()))).build === 'next', 'version.json always comes from the server');
  onServer = null;
  await context.close();
}

{ // inside the Android app
  const { context, page, loads } = await open(true);
  let latest = 'v1.1.7';
  await context.route('https://api.github.com/**', (route) => route.fulfill({ json: { tag_name: latest }, headers: { 'access-control-allow-origin': '*' } }));
  await page.goto(url);
  await sleep(1200);
  check(await page.evaluate(() => window.__calls.includes('booted')), 'the page reports that it started');
  check(await notice(page).count() === 0, 'app up to date: nothing to see');
  latest = 'v1.1.12';
  await version(page).click();
  await notice(page).waitFor({ timeout: 5000 });
  check((await notice(page).textContent()) === 'Auf 1.1.12 aktualisieren', 'the app offers the newer release');
  await notice(page).click();
  check(await page.evaluate(() => window.__calls.includes('update 12')), 'the app is told which one to fetch');
  check(await page.getByText('Update wird geladen').isVisible(), 'and the page says that it is loading');
  await page.evaluate(() => window.__update('failed'));
  check(await notice(page).count() === 1, 'after a failure the button is back');
  await notice(page).click();
  await page.evaluate(() => window.__update('apk'));
  check((await notice(page).textContent()) === 'Neue App herunterladen', 'files for a newer app lead to the APK');
  check(loads() === 1, 'the app never reloads by itself');
  await context.close();
}

check(!errors.length, `no page errors: ${errors.join('; ')}`);
await browser.close();
server.close();
console.log(`${passed} checks passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
