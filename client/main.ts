// App shell: title screen with a living station behind it, setup, lobby, matches.
import '@fontsource/oxanium/latin-600.css';
import '@fontsource/oxanium/latin-800.css';
import '@fontsource/atkinson-hyperlegible/latin-400.css';
import '@fontsource/atkinson-hyperlegible/latin-700.css';
import './style.css';
import qrcode from 'qrcode-generator';
import { COLORS, DEFAULT_SETTINGS, cleanName, maxImpostorsFor, sanitizeSettings } from '../shared/constants';
import type { LobbyListing, LobbyState, ErrorCode } from '../shared/protocol';
import type { Difficulty, GameMode, RolePref, Settings, ViewMode } from '../shared/types';
import { TILE, WORLD_H, WORLD_W, roomCenter } from '../shared/map';
import { audio } from './audio';
import { PIECES, PLACES, type TrackId } from './music';
import { prefs, savePrefs } from './prefs';
import { t, type Key } from './i18n';
import { Input } from './input';
import { Renderer } from './render/renderer';
import { paintPortrait, paintFigure } from './render/chars';
import { ITEMS, SLOTS, packLook, randomLook, unpackLook, type Slot } from '../shared/looks';
import { LocalSession, NetSession, fetchLobbies, makeCode } from './session';
import { Play } from './play';
import { clearMutes } from './ui/meeting';
import { button, h, portrait, toast } from './ui/dom';
import { nativeApp, startHosting, stopHosting, type LanInfo } from './lanhost';

declare global {
  interface Window { AIRLOCK_CONFIG?: { server?: string; site?: string; lan?: boolean }; __airlock?: unknown; __back?: () => boolean; }
}

const app = document.getElementById('app')!;
const canvas = h('canvas', { id: 'world' });
const joy = h('div', { class: 'joy', 'aria-hidden': 'true' }, h('i'));
const screen = h('div', { id: 'screen' });
const playRoot = h('div', { id: 'play' });
const modal = h('div', { id: 'modal' });
const doors = h('div', { class: 'airlock-doors', 'aria-hidden': 'true' }, h('i'), h('i'));
const rotate = h('div', { class: 'rotate' });
app.append(canvas, playRoot, joy, screen, modal, doors, rotate);

const renderer = new Renderer(canvas);
const input = new Input();
input.attach(canvas, joy);

let play: Play | null = null;
let net: NetSession | null = null;
let attract: LocalSession | null = null;
let current: () => void = () => {};
let shown = '';

// Set while this app plays on a WLAN server: its own one or somebody else's.
let lanServer = '';
let hosting: LanInfo | null = null;
let mpTab: 'online' | 'lan' = 'online';
const LAN_PORT = 8765;

const serverAddress = () => lanServer || prefs.server.trim() || window.AIRLOCK_CONFIG?.server?.trim() || '';
/** Whether the lobbies on screen are those of a server in the local network. */
const onLan = () => !!lanServer || !!window.AIRLOCK_CONFIG?.lan;

/** Leave the local network again: close the own server, forget a remote one. */
function endLan() {
  hosting = null;
  lanServer = '';
  stopHosting();
}

// ------------------------------------------------------------ background scene

let camIndex = 0, camTime = 0;
const TOUR = ['atrium', 'reactor', 'bridge', 'cargo', 'garden', 'lab', 'comms', 'engine'];

function startAttract() {
  attract = new LocalSession({
    name: 'x', color: 0, look: randomLook(Math.random), rolePref: 'crew', lang: prefs.lang, spectate: true,
    settings: { ...DEFAULT_SETTINGS, botCount: 9, impostors: 1, killCooldown: 60, emergencyMeetings: 0, taskCount: 8 },
  });
}

function drawAttract(dt: number, time: number) {
  if (!attract) startAttract();
  const s = attract!;
  s.update(dt);
  const v = s.view!;
  // the backdrop never shows meetings or endings: start over instead
  if (v.phase !== 'play' && v.phase !== 'reveal') { startAttract(); return; }
  camTime += dt;
  if (camTime > 9) { camTime = 0; camIndex = (camIndex + 1) % TOUR.length; renderer.flash('#070b18', 0.95); }
  const c = roomCenter(TOUR[camIndex]);
  const x = Math.max(12 * TILE, Math.min(WORLD_W - 12 * TILE, c.x + Math.sin(time * 0.13) * 160));
  const y = Math.max(7 * TILE, Math.min(WORLD_H - 7 * TILE, c.y + Math.cos(time * 0.11) * 90));
  for (const p of v.players) p.visible = true;
  renderer.render({ view: v, selfX: x, selfY: y, selfMoving: false, selfFacing: 1, time, dt, markers: [], highlight: null, targetId: null, focus: { x, y, zoom: 0.95 }, cinematic: true });
}

// ------------------------------------------------------------ loop

let last = performance.now(), clock = 0;
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  clock += dt;
  try {
    if (play) play.update(dt);
    else drawAttract(dt, clock);
  } catch (err) {
    console.error(err);
  }
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------ navigation

/** Airlock doors slide shut, the screen changes, they open again. */
function transition(fn: () => void) {
  if (!prefs.shake) { fn(); return; }
  doors.classList.add('closed');
  audio.door(0.5);
  setTimeout(() => { fn(); setTimeout(() => doors.classList.remove('closed'), 90); }, 260);
}

function show(name: string, render: () => void) {
  // a sheet belongs to the screen it was opened on; redraws of that screen keep it
  if (name !== shown) closeSheet();
  shown = name;
  current = render;
  screen.hidden = false;
  render();
}

interface Parts {
  /** shown at the right end of the header */
  tools?: (Node | null)[];
  body: (Node | null)[];
  /** always visible below the scrolling body */
  foot?: (Node | null)[];
}

/** A menu: header and footer stay put, only the middle scrolls. */
function panel(title: string, back: (() => void) | null, { tools, body, foot }: Parts) {
  screen.className = 'menu-screen';
  const el = h('div', { class: 'panel' },
    h('header', {}, back ? button('←', back, 'key small', { 'aria-label': t('back') }) : null, h('h2', {}, title),
      tools ? h('div', { class: 'head-tools' }, ...tools) : null),
    h('div', { class: 'panel-body' }, ...body),
    foot ? h('footer', {}, ...foot) : null);
  screen.replaceChildren(el);
  return el;
}

function closeSheet() {
  // leaving a text field this way still reports what was typed
  if (modal.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  modal.replaceChildren();
}

/** A window on top of a menu, for everything that would only clutter it. */
function sheet(title: string, ...children: (Node | null)[]) {
  modal.replaceChildren(h('div', { class: 'overlay sheet', onclick: (e: Event) => { if (e.target === e.currentTarget) closeSheet(); } },
    h('div', { class: 'panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('header', {}, h('h2', {}, title), h('div', { class: 'head-tools' }, button(t('done'), closeSheet, 'key small primary'))),
      h('div', { class: 'panel-body' }, ...children))));
}

function title() {
  endLan();
  show('title', () => {
    audio.setRoom(null);
    audio.setTrack('menu');
    screen.className = 'title-screen';
    const friends = [0, 3, 5, 4, 7].filter((c) => c !== prefs.color).slice(0, 3);
    const looks = [prefs.look, ...friends.map(() => randomLook(Math.random))];
    const hero = h('div', { class: 'hero', 'aria-hidden': 'true' }, ...[prefs.color, ...friends].map((c, i) => {
      const cv = h('canvas', { class: 'face' });
      cv.dataset.color = String(c);
      cv.style.animationDelay = `${i * -0.7}s`;
      return cv;
    }));
    const menu = h('nav', {},
      button(t('quick'), () => quickPlay(), 'key primary big'),
      button(t('single'), () => transition(() => setup()), 'key big'),
      button(t('multi'), () => transition(() => multiplayer()), 'key big'),
      h('div', { class: 'row' },
        button(t('howto'), () => info('howto', 'howtoBody'), 'key small'),
        button(t('settings'), () => settings(), 'key small'),
        button(t('jukebox'), () => jukebox(), 'key small'),
        button(t('credits'), () => info('credits', 'creditsBody'), 'key small')));
    screen.replaceChildren(
      h('div', { class: 'brand' }, h('h1', {}, h('span', {}, 'Airlock'), h('span', {}, 'Alibi')), h('p', {}, t('tagline')), hero,
        button(t('character'), () => wardrobe(() => {
          looks[0] = prefs.look;
          (hero.firstElementChild as HTMLCanvasElement).dataset.color = String(prefs.color);
        }), 'key small dress')),
      menu);
    const faces = [...hero.querySelectorAll('canvas')];
    const moods = ['idle', 'sus', 'idle', 'happy'] as const;
    const tick = () => {
      if (!hero.isConnected) return;
      const time = performance.now() / 1000;
      faces.forEach((cv, i) => paintPortrait(cv, Number(cv.dataset.color), moods[(i + Math.floor(time / 3.3 + i * 0.37)) % 4], time + i * 2, false, looks[i]));
      setTimeout(tick, 70);
    };
    requestAnimationFrame(tick);
  });
}

function info(titleKey: Key, bodyKey: 'howtoBody' | 'creditsBody') {
  show(titleKey, () => { panel(t(titleKey), () => title(), { body: [h('div', { class: 'prose', html: t(bodyKey) })] }); });
}

/** Every piece of music and every room sound, to listen to outside a match. */
function jukebox() {
  let on = 'track:menu';      // the title theme is already playing
  const listen = (id: string, room: boolean) => {
    audio.setTrack(room ? 'none' : (id as TrackId));
    audio.setRoom(room ? id : null);
  };
  show('jukebox', () => {
    const lang = prefs.lang === 'de' ? 1 : 0;
    const buttons: HTMLButtonElement[] = [];
    const entry = (id: string, room: boolean, name: string, note: string) => {
      const key = `${room ? 'room' : 'track'}:${id}`;
      const b = button('', () => {
        on = on === key ? '' : key;
        if (on) listen(id, room);
        else { audio.setTrack('none'); audio.setRoom(null); }
        buttons.forEach((x) => { x.classList.toggle('on', x.dataset.key === on); x.setAttribute('aria-pressed', String(x.dataset.key === on)); });
      }, `key tune${on === key ? ' on' : ''}`, { 'aria-pressed': String(on === key) });
      b.dataset.key = key;
      b.append(h('b', {}, name), note ? h('small', {}, note) : '');
      buttons.push(b);
      return b;
    };
    const el = panel(t('jukebox'), () => title(), { body: [
      h('h3', {}, t('music')),
      h('div', { class: 'tunes' }, ...Object.entries(PIECES).map(([id, p]) => entry(id, false, p.title[lang], p.where[lang]))),
      h('h3', {}, t('ambience')),
      h('div', { class: 'tunes' }, ...Object.entries(PLACES).map(([id, p]) => entry(id, true, p.title[lang], ''))),
    ] });
    el.classList.add('wide');
  });
}

function segmented<T extends string | number | boolean>(label: string, options: [T, string][], value: T, set: (v: T) => void) {
  const row = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label });
  const paint = (val: T) => row.replaceChildren(...options.map(([v, text]) =>
    button(text, () => { set(v); paint(v); }, `chip${v === val ? ' on' : ''}`, { role: 'radio', 'aria-checked': String(v === val) })));
  paint(value);
  return h('div', { class: 'field' }, h('span', {}, label), row);
}

function stepper(label: string, value: number, min: number, max: number, step: number, set: (v: number) => void, format: (v: number) => string = String) {
  const out = h('output', {}, format(value));
  const change = (d: number) => { value = Math.round(Math.max(min, Math.min(max, value + d)) * 100) / 100; out.textContent = format(value); set(value); };
  return h('div', { class: 'field' }, h('span', {}, label),
    h('div', { class: 'stepper' }, button('−', () => change(-step), 'key small', { 'aria-label': `${label} −` }), out, button('+', () => change(step), 'key small', { 'aria-label': `${label} +` })));
}

type Tab = 'color' | Slot;

/** Name, suit colour and everything that can be worn. */
function wardrobe(onChange: () => void) {
  const lang = prefs.lang === 'de' ? 'de' : 'en';
  let tab: Tab = 'color';
  let cheer = 0;                 // the figure is pleased for a moment after a change
  const figure = h('canvas', { class: 'figure', 'aria-hidden': 'true' });
  const name = h('input', { type: 'text', maxLength: 12, value: prefs.name, placeholder: t('name'), 'aria-label': t('name'), autocomplete: 'nickname',
    oninput: () => { prefs.name = cleanName(name.value); savePrefs(); }, onchange: onChange });
  const tabs = h('div', { class: 'seg tabs', role: 'tablist' });
  const caption = h('p', { class: 'rail-name', 'aria-live': 'polite' });
  const grid = h('div', { class: 'rail' });

  const changed = () => { savePrefs(); cheer = performance.now() + 900; fill(); onChange(); };
  const wear = (slot: Slot, i: number) => { prefs.look = packLook({ ...unpackLook(prefs.look), [slot]: i }); changed(); };

  function fill() {
    const now = unpackLook(prefs.look);
    const scroll = grid.scrollTop;
    tabs.replaceChildren(...(['color', ...SLOTS] as Tab[]).map((id) =>
      button(t(`tab_${id}`), () => { tab = id; fill(); grid.scrollTop = 0; }, `chip${tab === id ? ' on' : ''}`, { role: 'tab', 'aria-selected': String(tab === id) })));
    grid.className = `rail ${tab}`;
    grid.setAttribute('role', 'radiogroup');
    grid.setAttribute('aria-label', t(`tab_${tab}`));
    if (tab === 'color') {
      caption.textContent = COLORS[prefs.color][lang];
      grid.replaceChildren(...COLORS.map((c, i) => {
        const b = button('', () => { prefs.color = i; changed(); }, `swatch${i === prefs.color ? ' on' : ''}`, { role: 'radio', 'aria-checked': String(i === prefs.color), 'aria-label': c[lang] });
        b.style.background = c.hex;
        return b;
      }));
      return;
    }
    const slot: Slot = tab;
    caption.textContent = ITEMS[slot][now[slot]][lang];
    const body = slot === 'skin' || slot === 'wear';
    grid.replaceChildren(...ITEMS[slot].map((item, i) => {
      const cv = h('canvas', { 'aria-hidden': 'true' });
      cv.style.width = slot === 'wear' ? '66px' : '52px'; cv.style.height = '62px';
      // show the item on your own figure, without whatever would hide it
      const look = packLook({ ...now, ...(body ? { hat: 0, face: 0 } : slot === 'face' ? { hat: 0 } : {}), [slot]: i });
      // patterns cover helmet and suit; clothes are seen best from closer up
      if (body) paintFigure(cv, prefs.color, look, 0, 'idle', slot === 'wear' ? -36 : -76, slot === 'wear' ? 40 : 52);
      else paintPortrait(cv, prefs.color, 'idle', 0, false, look);
      const on = now[slot] === i;
      return button(cv, () => wear(slot, i), `tile${on ? ' on' : ''}`, { role: 'radio', 'aria-checked': String(on), 'aria-label': item[lang], title: item[lang] });
    }));
    grid.scrollTop = scroll;
  }
  fill();

  const random = button(t('surprise'), () => { prefs.look = randomLook(Math.random); changed(); }, 'key small');
  sheet(t('character'), h('div', { class: 'wardrobe-body' },
    h('div', { class: 'mirror' }, figure, name, random),
    h('div', { class: 'closet' }, tabs, caption, grid)));
  modal.querySelector('.panel')!.classList.add('wardrobe');

  const tick = () => {
    if (!figure.isConnected) return;
    const now = performance.now();
    paintFigure(figure, prefs.color, prefs.look, now / 1000, now < cheer ? 'happy' : 'idle');
    setTimeout(tick, 70);
  };
  requestAnimationFrame(tick);
}

/** Your name and suit, small in the header; tapping it opens the editor. */
function characterChip(changed: () => void = () => {}) {
  const chip = button('', () => wardrobe(() => { paint(); changed(); }), 'key small who', { 'aria-label': t('character') });
  const paint = () => chip.replaceChildren(portrait(prefs.color, 22, 'idle', false, prefs.look), h('span', {}, myName()));
  paint();
  return chip;
}

/** Rule controls shared between singleplayer setup and the lobby. */
function ruleFields(s: Settings, set: (p: Partial<Settings>) => void) {
  const sec = (v: number) => `${v}s`;
  if (s.mode === 'hide') {
    return [
      stepper(t('hideTime'), s.hideTime, 90, 300, 10, (v) => set({ hideTime: v }), sec),
      stepper(t('hideVents'), s.hideVents, 0, 5, 1, (v) => set({ hideVents: v })),
      stepper(t('speed'), s.playerSpeed, 0.75, 1.5, 0.25, (v) => set({ playerSpeed: v }), (v) => `${v}×`),
      stepper(t('tasks'), s.taskCount, 2, 8, 1, (v) => set({ taskCount: v })),
    ];
  }
  return [
    stepper(t('speed'), s.playerSpeed, 0.75, 1.5, 0.25, (v) => set({ playerSpeed: v }), (v) => `${v}×`),
    stepper(t('killcd'), s.killCooldown, 10, 60, 5, (v) => set({ killCooldown: v }), sec),
    stepper(t('tasks'), s.taskCount, 2, 8, 1, (v) => set({ taskCount: v })),
    stepper(t('discuss'), s.discussionTime, 5, 90, 5, (v) => set({ discussionTime: v }), sec),
    stepper(t('votetime'), s.votingTime, 20, 180, 10, (v) => set({ votingTime: v }), sec),
    stepper(t('meetings'), s.emergencyMeetings, 0, 3, 1, (v) => set({ emergencyMeetings: v })),
    stepper(t('meetcd'), s.emergencyCooldown, 0, 60, 5, (v) => set({ emergencyCooldown: v }), sec),
    stepper(t('limit'), s.matchLimit, 0, 30, 5, (v) => set({ matchLimit: v }), (v) => (v ? `${v} min` : t('off'))),
    segmented(t('confirm'), [[true, t('on')], [false, t('off')]], s.confirmEjects, (v) => set({ confirmEjects: v })),
  ];
}

/** How a match is seen and how far around: the host's choice. */
function sightField(s: Settings, set: (p: Partial<Settings>) => void) {
  return segmented<ViewMode>(t('sightMode'), [['2d', t('sight2d')], ['3d', t('sight3d')]], s.view, (v) => set({ view: v }));
}

const singleSettings = () => sanitizeSettings(prefs.setup, DEFAULT_SETTINGS);
let rolePref: RolePref = 'random';

function setup() {
  show('setup', () => {
    const s = singleSettings();
    const set = (p: Partial<Settings>) => { prefs.setup = { ...prefs.setup, ...p }; savePrefs(); };
    const impOptions = () => {
      const now = singleSettings();
      const max = maxImpostorsFor(now.botCount + 1);
      return segmented(t('impostors'), Array.from({ length: max }, (_, i) => [i + 1, String(i + 1)] as [number, string]), Math.min(now.impostors, max), (v) => set({ impostors: v }));
    };
    const hide = s.mode === 'hide';
    let imps = hide ? null : impOptions();
    const el = panel(t('single'), () => transition(title), {
      tools: [characterChip()],
      body: [h('div', { class: 'columns' },
        h('div', {},
          segmented<GameMode>(t('gameMode'), [['classic', t('modeClassic')], ['hide', t('modeHide')]], s.mode, (v) => { set({ mode: v }); setup(); }),
          sightField(s, set),
          stepper(t('bots'), s.botCount, 3, 11, 1, (v) => { set({ botCount: v }); if (imps) { const next = impOptions(); imps.replaceWith(next); imps = next; } }),
          imps),
        h('div', {},
          segmented<Difficulty>(t('difficulty'), [['easy', t('easy')], ['normal', t('normal')], ['hard', t('hard')]], s.difficulty, (v) => set({ difficulty: v })),
          segmented<RolePref>(t('role'), [['random', t('random')], ['crew', hide ? t('roleHider') : t('crew')], ['imp', hide ? t('roleSeeker') : t('imp')]], rolePref, (v) => (rolePref = v))))],
      foot: [
        button(t('allRules'), () => sheet(t('allRules'), ...ruleFields(singleSettings(), set)), 'key'),
        button(t('start'), () => startLocal(singleSettings(), rolePref), 'key primary big'),
      ],
    });
    el.classList.add('wide');
  });
}

const myName = () => prefs.name || (prefs.lang === 'de' ? 'Du' : 'You');

function quickPlay() {
  // the view is the one you last hosted with
  startLocal(sanitizeSettings({ botCount: 7, impostors: 2, difficulty: 'normal', view: singleSettings().view }), 'random');
}

function enterMatch(create: () => Play) {
  transition(() => {
    play?.dispose();
    closeSheet();
    shown = 'match';
    screen.hidden = true;
    screen.replaceChildren();
    renderer.actors.clear();
    attract = null;
    play = create();
    app.classList.add('in-match');
    window.__airlock = play;
  });
}

function leaveMatch() {
  play?.dispose();
  play = null;
  app.classList.remove('in-match');
  audio.setRoom(null);
  audio.setTrack('menu');
}

function startLocal(s: Settings, pref: RolePref) {
  enterMatch(() => {
    const session = new LocalSession({ name: myName(), color: prefs.color, look: prefs.look, rolePref: pref, settings: s, lang: prefs.lang });
    return new Play(playRoot, session, renderer, input, {
      quit: () => transition(() => { leaveMatch(); title(); }),
      again: () => startLocal(s, pref),
      againLabel: t('again'),
    });
  });
}

// ------------------------------------------------------------ multiplayer

let joinCode = new URLSearchParams(location.search).get('room')?.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5) ?? '';

const forgetRoom = () => history.replaceState(null, '', location.pathname);

/** The live list of open lobbies; refreshes itself while it is on screen. */
function lobbyBrowser(): { el: HTMLElement; quickJoin: () => Promise<void> } {
  const list = h('ul', { class: 'lobbies', 'aria-live': 'polite' }, h('li', { class: 'empty' }, t('listLoading')));
  const server = serverAddress();
  let rows: LobbyListing[] = [];
  let painted = '';
  const joinable = (l: LobbyListing) => !l.running && l.humans < l.max;
  const paint = (data: LobbyListing[] | null) => {
    const key = JSON.stringify(data);
    if (key === painted) return;      // don't pull buttons away from under a finger
    painted = key;
    rows = data ?? [];
    if (!data) { list.replaceChildren(h('li', { class: 'empty' }, t('listError'))); return; }
    if (!data.length) { list.replaceChildren(h('li', { class: 'empty' }, t('noLobbies'))); return; }
    list.replaceChildren(...data.map((l) => {
      const li = h('li', { class: joinable(l) ? '' : 'closed' },
        portrait(l.color, 34, 'idle', false, l.look),
        h('div', {}, h('b', {}, t('lobbyOf', { p: l.host })),
          h('small', {}, `${l.mode === 'hide' ? `${t('modeHide')}, ` : ''}${l.view === '3d' ? '3D, ' : ''}${t(l.humans === 1 ? 'lobbyCount1' : 'lobbyCount', { n: l.players, max: l.max, h: l.humans })}, ${l.lang === 'de' ? 'Deutsch' : 'English'}`)),
        joinable(l) ? button(t('join'), () => connect(l.code, false), 'key small') : h('span', { class: 'state' }, t(l.running ? 'lobbyRunning' : 'lobbyFull')));
      li.style.setProperty('--c', COLORS[l.color]?.hex ?? '#888');
      return li;
    }));
  };
  const started = Date.now();
  const poll = async () => {
    if (!list.isConnected) return;
    // a forgotten tab must not eat the free daily allowance
    if (!document.hidden && Date.now() - started < 10 * 60_000) {
      const data = await fetchLobbies(server);
      if (!list.isConnected) return;
      paint(data);
    }
    window.setTimeout(poll, 6000);
  };
  window.setTimeout(poll, 0);
  const quickJoin = async () => {
    const data = (await fetchLobbies(server)) ?? rows;
    if (!list.isConnected) return;
    // same language first, then the busiest
    const best = data.filter(joinable).sort((a, b) => Number(b.lang === prefs.lang) - Number(a.lang === prefs.lang) || b.humans - a.humans)[0];
    if (best) connect(best.code, false);
    else connect(makeCode(), true, true);
  };
  const el = h('div', { class: 'browser' },
    h('div', { class: 'list-head' },
      h('h3', {}, t(onLan() ? 'lanLobbies' : 'publicLobbies')),
      nativeApp() && lanServer ? button(t('disconnect'), () => { lanServer = ''; multiplayer(); }, 'key small') : null),
    nativeApp() && lanServer ? h('p', { class: 'dim' }, t('lanAt', { a: lanServer.replace(/^ws:\/\//, '') })) : null,
    list);
  return { el, quickJoin };
}

function serverField(changed: () => void) {
  const server = h('input', { type: 'text', value: prefs.server, placeholder: window.AIRLOCK_CONFIG?.server || 'airlock-alibi.NAME.workers.dev', 'aria-label': t('serverUrl'), autocomplete: 'off',
    onchange: () => { prefs.server = server.value.trim(); savePrefs(); changed(); } });
  return h('div', { class: 'group' }, h('h3', {}, t('serverUrl')), server, h('p', { class: 'dim' }, t('serverHint')));
}

/** Join or create a lobby on the server in use (online or in the local network). */
function lobbyHome(): HTMLElement {
  const code = h('input', { type: 'text', class: 'code', maxLength: 5, value: joinCode, placeholder: 'ABCDE', 'aria-label': t('roomCode'), autocapitalize: 'characters', autocomplete: 'off',
    oninput: () => { code.value = code.value.toUpperCase().replace(/[^A-Z]/g, ''); joinCode = code.value; } });
  const needServer = !serverAddress();
  const browser = needServer ? null : lobbyBrowser();
  return h('div', { class: needServer ? '' : 'columns mp' },
    h('div', { class: 'mp-actions' },
      browser ? button(t('quickJoin'), () => void browser.quickJoin(), 'key primary big') : null,
      // inside one network there is no difference between public and private
      onLan()
        ? button(t('newLobby'), () => connect(makeCode(), true, true), 'key')
        : h('div', { class: 'group' }, h('h3', {}, t('newLobby')),
          h('div', { class: 'pair' },
            button(t('public'), () => connect(makeCode(), true, true), 'key'),
            button(t('private'), () => connect(makeCode(), true), 'key'))),
      h('div', { class: 'group' }, h('h3', {}, t('joinByCode')),
        h('form', { class: 'entry', onsubmit: (e: Event) => { e.preventDefault(); if (joinCode.length === 5) connect(joinCode, false); else code.focus(); } },
          code, h('button', { class: 'key', type: 'submit' }, t('join')))),
      needServer ? serverField(() => multiplayer()) : null),
    browser?.el ?? null);
}

/** The app's WLAN tab before connecting anywhere: be the host, or join one. */
function lanStart(): HTMLElement {
  const address = h('input', { type: 'text', value: prefs.lanAddress, placeholder: '192.168.0.12:8765', 'aria-label': t('lanAddress'), autocomplete: 'off', inputmode: 'url' });
  return h('div', {},
    h('div', { class: 'columns' },
      h('section', { class: 'box' },
        h('h3', {}, t('hostTitle')), h('p', { class: 'dim' }, t('hostText')),
        button(t('lanHost'), () => void hostLan(), 'key primary')),
      h('section', { class: 'box' },
        h('h3', {}, t('joinTitle')), h('p', { class: 'dim' }, t('joinText')),
        h('form', { class: 'entry', onsubmit: (e: Event) => { e.preventDefault(); joinLan(address.value); } },
          address, h('button', { class: 'key', type: 'submit' }, t('lanJoin'))))),
    h('p', { class: 'dim lan-hint' }, t('lanHint')));
}

function multiplayer(message = '') {
  show('multi', () => {
    audio.setTrack('menu');
    if (lanServer) mpTab = 'lan';
    const tab = (id: 'online' | 'lan', label: string) => button(label, () => {
      mpTab = id;
      if (id === 'online') lanServer = '';
      multiplayer();
    }, `chip${mpTab === id ? ' on' : ''}`, { role: 'tab', 'aria-selected': String(mpTab === id) });
    const el = panel(t('multi'), () => transition(title), {
      tools: [
        nativeApp() ? h('div', { class: 'seg', role: 'tablist' }, tab('online', t('tabOnline')), tab('lan', t('tabLan'))) : null,
        characterChip(),
      ],
      body: [
        message ? h('p', { class: 'error', role: 'alert' }, message) : null,
        window.AIRLOCK_CONFIG?.lan ? h('p', { class: 'public-note' }, t('lanGuest')) : null,
        nativeApp() && mpTab === 'lan' && !lanServer ? lanStart() : lobbyHome(),
      ],
    });
    el.classList.add('wide');
  });
}

async function hostLan() {
  try {
    hosting = await startHosting();
  } catch (err) {
    console.error(err);
    endLan();
    multiplayer(t('err_server'));
    return;
  }
  lanServer = `ws://127.0.0.1:${hosting.port}`;
  connect(makeCode(), true, true);
}

/** Use somebody else's app as the server: its lobbies then show up in the list. */
function joinLan(text: string) {
  const invited = /room=([A-Za-z]{5})/.exec(text)?.[1].toUpperCase();
  let address = text.trim().replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, '');
  if (!address) return;
  if (!/:\d+$/.test(address)) address += `:${LAN_PORT}`;
  prefs.lanAddress = address;
  savePrefs();
  lanServer = `ws://${address}`;
  joinCode = invited ?? '';
  multiplayer();
}

/** The address under which others can open this lobby, if there is one. */
function inviteLink(code: string): string {
  if (hosting) return hosting.addresses.length ? `http://${hosting.addresses[0]}:${hosting.port}/?room=${code}` : '';
  if (lanServer) return `${lanServer.replace(/^ws/, 'http')}/?room=${code}`;
  if (!nativeApp()) return `${location.origin}${location.pathname}?room=${code}`;
  // inside the app this page has no public address of its own
  const site = window.AIRLOCK_CONFIG?.site?.trim();
  return site ? `${/^https?:/.test(site) ? '' : 'https://'}${site}?room=${code}` : '';
}

function invite(code: string) {
  const link = inviteLink(code);
  const host = nativeApp();
  if (host) { host.invite([t('inviteText', { c: code }), link].filter(Boolean).join(' ')); return; }
  // pages served over plain http (a WLAN server) have no clipboard access
  const byHand = () => void window.prompt(t('copyThis'), link);
  if (navigator.clipboard) void navigator.clipboard.writeText(link).then(() => toast(t('copied')), byHand);
  else byHand();
}

/** For the host of a WLAN lobby: how the others get in. */
function showLanInvite(code: string) {
  const { addresses, port } = hosting!;
  if (!addresses.length) {
    sheet(t('inviteShare'), h('p', {}, t('lanNone')),
      button(t('lanAgain'), () => void startHosting().then((info) => { if (hosting) { hosting = info; current(); showLanInvite(code); } }), 'key small'));
    return;
  }
  const qr = qrcode(0, 'M');
  qr.addData(inviteLink(code));
  qr.make();
  sheet(t('inviteShare'), h('div', { class: 'lanbox' },
    h('div', { class: 'qr', role: 'img', 'aria-label': inviteLink(code), html: qr.createSvgTag({ cellSize: 4, margin: 8, scalable: true }) }),
    h('div', {},
      h('p', {}, t('lanShare')),
      h('ul', {}, ...addresses.map((a) => h('li', {}, `${a}:${port}`))),
      h('p', { class: 'dim' }, t('lanStay')),
      button(t('share'), () => invite(code), 'key small'))));
}

function connect(code: string, create: boolean, open = false) {
  closeSheet();
  prefs.server = prefs.server.trim();
  if (!serverAddress()) { multiplayer(t('err_noserver')); return; }
  joinCode = code;
  net?.dispose();
  clearMutes();
  shown = 'connecting';
  panel(t('connecting'), () => { net?.dispose(); net = null; if (hosting) endLan(); multiplayer(); }, { body: [h('div', { class: 'spinner' })] });
  const banner = h('div', { class: 'reconnect', hidden: true }, t('reconnecting'));
  app.appendChild(banner);
  const fail = (c: ErrorCode | 'server') => {
    if (c === 'needPlayers') { toast(t('needPlayers')); return; }
    banner.remove();
    net = null;
    forgetRoom();
    if (hosting) endLan();
    transition(() => { leaveMatch(); multiplayer(t(`err_${c}` as Key)); });
  };
  const session: NetSession = new NetSession(serverAddress(), code, { name: myName(), color: prefs.color, look: prefs.look, lang: prefs.lang }, {
    error: fail,
    status: (re) => (banner.hidden = !re),
    lobby: (s) => {
      // keep the room in the address bar so a reload finds the way back
      history.replaceState(null, '', `?room=${s.code}`);
      if (!s.running) {
        if (play) transition(() => { leaveMatch(); lobby(session, s); });
        else lobby(session, s);
      }
    },
    started: () => {
      enterMatch(() => {
        const p = new Play(playRoot, session, renderer, input, {
          quit: () => { session.leave(); if (hosting) endLan(); net = null; banner.remove(); forgetRoom(); transition(() => { leaveMatch(); title(); }); },
          // the host can change during a match, so ask at the moment it matters
          get again() { return session.lobby?.players.find((q) => q.id === session.myId)?.host ? () => session.send({ t: 'again' }) : null; },
          againLabel: t('toLobby'),
        });
        return p;
      });
    },
  }, create, open);
  net = session;
}

function lobby(session: NetSession, state: LobbyState) {
  show('lobby', () => {
    audio.setTrack('lobby');
    const me = state.players.find((p) => p.id === session.myId);
    const host = !!me?.host;
    const s = state.settings;
    const set = (p: Partial<Settings>) => session.send({ t: 'settings', settings: p });
    const full = state.players.length >= s.maxPlayers;
    const roster = h('ul', { class: 'roster' }, ...state.players.map((p) => {
      const tags = [p.isBot ? `🤖 ${t('bot')}` : `👤 ${p.host ? t('host') : t('human')}`, p.id === session.myId ? t('you') : '', p.connected ? '' : '…'];
      const li = h('li', { class: `${p.isBot ? 'is-bot' : 'is-human'}${p.connected ? '' : ' away'}` },
        portrait(p.color, 28, 'idle', false, p.look),
        h('div', {}, h('b', {}, p.name), h('small', {}, tags.filter(Boolean).join(', '))),
        host && p.id !== session.myId ? button('✕', () => session.send({ t: 'remove', id: p.id }), 'key small', { 'aria-label': `${t('remove')} ${p.name}` }) : null);
      li.style.setProperty('--c', COLORS[p.color].hex);
      return li;
    }));
    const allRules = () => sheet(t('allRules'),
      stepper(t('maxPlayers'), s.maxPlayers, 4, 12, 1, (v) => set({ maxPlayers: v })),
      segmented(t('replaceLeavers'), [[true, t('on')], [false, t('off')]], s.botsReplaceLeavers, (v) => set({ botsReplaceLeavers: v })),
      ...ruleFields(s, set));
    const rules = host
      ? [
        segmented<GameMode>(t('gameMode'), [['classic', t('modeClassic')], ['hide', t('modeHide')]], s.mode ?? 'classic', (v) => set({ mode: v })),
        sightField(s, set),
        hosting || onLan() ? null : segmented(t('visibility'), [[false, t('private')], [true, t('public')]], s.isPublic, (v) => set({ isPublic: v })),
        s.mode === 'hide' ? null : segmented(t('impostors'), [[1, '1'], [2, '2'], [3, '3']], s.impostors, (v) => set({ impostors: v })),
        segmented<Difficulty>(t('difficulty'), [['easy', t('easy')], ['normal', t('normal')], ['hard', t('hard')]], s.difficulty, (v) => set({ difficulty: v })),
        button(t('allRules'), allRules, 'key small wide-key'),
      ]
      : [h('ul', { class: 'summary' },
        ...((s.mode === 'hide'
          ? [[t('gameMode'), t('modeHide')], [t('sightMode'), t(s.view === '3d' ? 'sight3d' : 'sight2d')], [t('difficulty'), t(s.difficulty)], [t('hideTime'), `${s.hideTime}s`], [t('hideVents'), s.hideVents], [t('tasks'), s.taskCount]]
          : [[t('gameMode'), t('modeClassic')], [t('sightMode'), t(s.view === '3d' ? 'sight3d' : 'sight2d')], [t('impostors'), s.impostors], [t('difficulty'), t(s.difficulty)], [t('killcd'), `${s.killCooldown}s`], [t('tasks'), s.taskCount], [t('discuss'), `${s.discussionTime}s`], [t('votetime'), `${s.votingTime}s`]]) as [string, string | number][])
          .map(([k, v]) => h('li', {}, h('span', {}, k), h('b', {}, String(v)))))];
    const scroll = screen.querySelector('.panel-body')?.scrollTop ?? 0;
    const el = panel(t('lobby'), () => { session.leave(); net = null; if (hosting) endLan(); forgetRoom(); transition(() => multiplayer()); }, {
      tools: [
        h('div', { class: 'codebar' },
          // the host of a WLAN lobby needs the address more than the label
          h('div', {}, h('span', {}, hosting?.addresses.length ? `${hosting.addresses[0]}:${hosting.port}` : t('roomCode')), h('strong', {}, state.code)),
          button(t('inviteShare'), () => (hosting ? showLanInvite(state.code) : invite(state.code)), 'key small primary')),
        characterChip(() => session.send({ t: 'profile', name: myName(), color: prefs.color, look: prefs.look })),
      ],
      body: [h('div', { class: 'columns' },
        h('div', {},
          h('div', { class: 'list-head' },
            h('h3', {}, t('seats', { n: state.players.length, max: s.maxPlayers })),
            host ? h('div', { class: 'row' },
              button(`+ ${t('bot')}`, () => session.send({ t: 'addBot' }), 'key small', { disabled: full, 'aria-label': t('addBot') }),
              button(t('fillBots'), () => session.send({ t: 'addBot', fill: true }), 'key small', { disabled: full })) : null),
          roster),
        h('div', {},
          ...rules,
          s.isPublic && !hosting ? h('p', { class: 'public-note' }, t(onLan() ? 'lanNote' : 'publicNote')) : null))],
      foot: host
        ? [state.players.length < 4 ? h('p', { class: 'dim' }, t('needPlayers')) : null,
          button(t('start'), () => session.send({ t: 'start' }), 'key primary big', { disabled: state.players.length < 4 })]
        : [h('p', {}, t('waitHost'))],
    });
    el.classList.add('wide');
    el.querySelector('.panel-body')!.scrollTop = scroll;
  });
}

// ------------------------------------------------------------ settings

function settings() {
  show('settings', () => {
    const slider = (label: string, key: 'music' | 'sfx' | 'ambience') => h('label', { class: 'field slider' }, h('span', {}, label),
      h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(prefs[key]),
        oninput: (e: Event) => { prefs[key] = Number((e.target as HTMLInputElement).value); audio.applyVolume(); savePrefs(); }, onchange: () => audio.good() }));
    const el = panel(t('settings'), () => title(), { body: [h('div', { class: 'columns' },
      h('div', {},
        slider(t('music'), 'music'), slider(t('sfx'), 'sfx'), slider(t('ambience'), 'ambience'),
        segmented(t('voices'), [[true, t('on')], [false, t('off')]], prefs.voices, (v) => { prefs.voices = v; savePrefs(); }),
        window.AIRLOCK_CONFIG?.lan ? null : h('details', {}, h('summary', {}, t('advanced')), serverField(() => {}))),
      h('div', {},
        segmented<'de' | 'en'>(t('language'), [['de', 'Deutsch'], ['en', 'English']], prefs.lang, (v) => { prefs.lang = v; savePrefs(); document.documentElement.lang = v; renderer.invalidate(); paintRotate(); settings(); }),
        segmented<'low' | 'medium' | 'high'>(t('quality'), [['low', t('low')], ['medium', t('medium')], ['high', t('high')]], prefs.quality, (v) => { prefs.quality = v; savePrefs(); renderer.resize(); renderer.invalidate(); }),
        segmented(t('shake'), [[true, t('on')], [false, t('off')]], prefs.shake, (v) => { prefs.shake = v; savePrefs(); }),
        // the app already fills the screen
        document.fullscreenEnabled && !nativeApp() ? button(t('fullscreen'), () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen(); }, 'key small') : null))] });
    el.classList.add('wide');
  });
}

// ------------------------------------------------------------ boot

function paintRotate() {
  rotate.replaceChildren(h('div', { class: 'phone', 'aria-hidden': 'true' }), h('p', {}, t('rotate')), button(t('rotateAnyway'), () => app.classList.add('portrait-ok'), 'key small'));
}

document.documentElement.lang = prefs.lang;
paintRotate();
const unlock = () => { audio.unlock(); };
window.addEventListener('pointerdown', unlock);
window.addEventListener('keydown', unlock);
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modal.firstChild) closeSheet(); });
audio.setTrack('menu');
input.onTouchMode = (touch) => app.classList.toggle('touch', touch);
app.classList.toggle('touch', input.touch);
window.addEventListener('resize', () => renderer.resize());
window.addEventListener('contextmenu', (e) => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault(); });
// make sure canvas lettering uses the game fonts
void document.fonts?.load('800 30px Oxanium').then(() => renderer.invalidate());

window.__back = () => {
  if (play) { play.back(); return true; }
  if (modal.firstChild) { closeSheet(); return true; }
  const back = screen.hidden ? null : screen.querySelector<HTMLButtonElement>('.panel > header > button');
  back?.click();
  return !!back;
};

title();
if (joinCode.length === 5) {
  let seated = false;
  try { seated = !!sessionStorage.getItem(`airlock-alibi:token:${joinCode}`); } catch { /* private mode */ }
  // a reload during a lobby or match goes straight back in
  if (seated && serverAddress()) connect(joinCode, false);
  else multiplayer();
}
requestAnimationFrame(frame);

if ('serviceWorker' in navigator && location.protocol === 'https:') void navigator.serviceWorker.register('sw.js').catch(() => {});
