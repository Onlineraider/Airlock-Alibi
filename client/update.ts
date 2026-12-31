// Keeps the game current. A website compares itself with version.json on its own
// server and reloads. The Android app looks at the GitHub releases and has its
// native side (Updater.java) fetch the newer game files.
import { nativeApp } from './lanhost';
import { t } from './i18n';
import { button, h, toast } from './ui/dom';

declare const __VERSION__: string;
declare const __BUILD__: string;
export const VERSION = typeof __VERSION__ === 'string' ? __VERSION__ : 'dev';
const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';

const APK = 'https://github.com/Onlineraider/Airlock-Alibi/releases/latest/download/airlock-alibi.apk';
const LATEST = 'https://api.github.com/repos/Onlineraider/Airlock-Alibi/releases/latest';
const DONE_KEY = 'airlock-alibi:updated';

interface Site { version: string; build: string }
type State =
  | { kind: 'current' }
  | { kind: 'site'; version: string; build: string }   // this website has newer files
  | { kind: 'app'; version: string }                   // newer game files for the Android app
  | { kind: 'loading' }
  | { kind: 'apk' };                                   // the app itself is too old for them

let state: State = { kind: 'current' };
const slots = new Set<() => void>();

declare global {
  interface Window { __update?: (result: 'apk' | 'failed') => void }
}

/** The Android app that hosts this page, if it can update itself. */
const updatable = () => (nativeApp()?.update ? nativeApp()! : null);

function set(next: State) {
  state = next;
  slots.forEach((paint) => paint());
}

const parts = (v: string) => v.split('.').map(Number);
export function newer(a: string, b: string): boolean {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d > 0;
  }
  return false;
}

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    return res.ok ? (await res.json()) as T : null;
  } catch {
    return null;
  }
}

const siteVersion = () => getJson<Site>(`version.json?t=${Date.now()}`);

async function releaseVersion(): Promise<string | null> {
  const release = await getJson<{ tag_name?: string }>(LATEST);
  const m = /^v(\d+\.\d+\.\d+)$/.exec(release?.tag_name ?? '');
  return m ? m[1] : null;
}

/** Looks for something newer. Answers false if nobody could be asked. */
export async function check(): Promise<boolean> {
  if (state.kind === 'loading') return true;
  if (updatable()) {
    if (VERSION === 'dev') return true;   // no release to compare a local build with
    const version = await releaseVersion();
    if (!version) return false;
    set(newer(version, VERSION) ? { kind: 'app', version } : { kind: 'current' });
  } else {
    const site = await siteVersion();
    if (!site?.build) return false;
    set(site.build !== BUILD ? { kind: 'site', version: site.version, build: site.build } : { kind: 'current' });
  }
  return true;
}

/** Loads the new files past every cache and starts again. */
async function reload() {
  await Promise.all(['./', 'index.html', 'app.js', 'app.css', 'config.js'].map((f) => fetch(f, { cache: 'reload' }).catch(() => null)));
  await navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
  location.reload();
}

function install() {
  if (state.kind === 'site') void reload();
  else if (state.kind === 'app') {
    const version = state.version;
    set({ kind: 'loading' });
    window.__update = (result) => {
      if (result === 'apk') set({ kind: 'apk' });
      else { set({ kind: 'app', version }); toast(t('updateFailed'), 3600); }
    };
    // the app reloads the page itself once the files are there
    updatable()!.update!(Number(parts(version)[2]));
  } else if (state.kind === 'apk') location.href = APK;   // opens in the phone's browser
}

/** A button that appears when there is something to get. */
export function updateNotice(): HTMLElement {
  const box = h('div', { class: 'update-notice', 'aria-live': 'polite' });
  let drawn = false;
  const paint = () => {
    if (!box.isConnected && drawn) { slots.delete(paint); return; }
    drawn = box.isConnected;
    const label = state.kind === 'site' || state.kind === 'app' ? t('updateTo', { v: state.version })
      : state.kind === 'apk' ? t('updateApk') : '';
    if (state.kind === 'loading') box.replaceChildren(h('p', {}, t('updateLoading')));
    else box.replaceChildren(...(label ? [button(label, install, 'key small primary')] : []));
  };
  slots.add(paint);
  paint();
  return box;
}

/** The version number, which also asks on demand. */
export function versionButton(): HTMLElement {
  return button(`Version ${VERSION}`, () => void askNow(), 'version', { title: t('updateAsk') });
}

async function askNow() {
  const ok = await check();
  if (!ok) return toast(t('updateOffline'), 3000);
  if (state.kind !== 'current') return;
  // a website can be behind GitHub without knowing: tell whoever looks after it
  if (!updatable() && VERSION !== 'dev') {
    const version = await releaseVersion();
    if (version && newer(version, VERSION)) return toast(t('updateSiteBehind', { v: version }), 4800);
  }
  toast(t('updateNewest'), 2600);
}

/**
 * Checks at the start and now and then. A website that turns out to be stale
 * right at the start reloads by itself, once, as long as nobody is busy.
 */
export function startUpdater(untouched: () => boolean) {
  void check().then(() => {
    if (state.kind !== 'site' || !untouched()) return;
    try {
      if (sessionStorage.getItem(DONE_KEY) === state.build) return;
      sessionStorage.setItem(DONE_KEY, state.build);
    } catch { return; }   // without storage this could go round in circles
    void reload();
  });
  let last = Date.now();
  const again = () => { if (document.visibilityState === 'visible' && Date.now() - last > 10 * 60_000) { last = Date.now(); void check(); } };
  document.addEventListener('visibilitychange', again);
  setInterval(again, 60_000);
}
