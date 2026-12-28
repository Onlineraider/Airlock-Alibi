// Drives one match on screen: movement, HUD, interactions, overlays and sound.
import type { GameEvent, Phase, TaskInst, View } from '../shared/types';
import { KILL_RANGE, REPORT_RANGE, USE_RANGE, VENT_RANGE } from '../shared/constants';
import { BUTTON, FIX_STATIONS, TILE, VENTS, WORLD_H, WORLD_W, roomAt, roomName, station, taskType, vent, type FixStation } from '../shared/map';
import { Nav } from '../shared/nav';
import { inCone, turnBetween } from '../shared/sight';
import { audio } from './audio';
import { nativeApp } from './lanhost';
import { prefs, savePrefs } from './prefs';
import { t } from './i18n';
import type { Input, Key } from './input';
import type { Renderer, Marker, Frame } from './render/renderer';
import type { FirstPerson } from './render/fps';
import { LocalSession, type Session } from './session';
import { openMinigame, type OpenGame } from './minigames';
import { MeetingUI } from './ui/meeting';
import { MapView } from './ui/mapview';
import { deathCine, ejectCine, endCine, meetingCine, revealCine, type Cine } from './ui/cinematics';
import { button, h, toast } from './ui/dom';

interface Action { el: HTMLButtonElement; label: HTMLElement; icon: HTMLElement; cd: HTMLElement; }

const ICONS: Record<string, string> = {
  use: '<path d="M8 11V5a1.6 1.6 0 0 1 3.2 0v5m0-1V4a1.6 1.6 0 0 1 3.2 0v6m0-1V6a1.6 1.6 0 0 1 3.2 0v8c0 4-2.600 7-6.400 7-2.800 0-4.400-1.200-6-4l-2-3.500c-.8-1.600 1-2.800 2.300-1.500L8 14"/>',
  report: '<path d="M4 9v6h3l8 5V4L7 9H4zm15-1a6 6 0 0 1 0 8"/>',
  kill: '<path d="M13 2 4 14h6l-1 8 11-14h-7l2-6z"/>',
  vent: '<path d="M3 6h18v12H3zM6 9h12M6 12h12M6 15h12"/>',
  sabotage: '<path d="M12 3 2 20h20L12 3zm0 6v5m0 3v.5"/>',
  emergency: '<path d="M5 18h14M7 18v-4a5 5 0 0 1 10 0v4M12 3v2M4 7l2 1.5M20 7l-2 1.5"/>',
  map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2V6zm6-2v14m6-12v14"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  view: '<path d="M2 12s3.5-6.500 10-6.500S22 12 22 12s-3.5 6.500-10 6.500S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
};
const icon = (name: string) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;

let view3d: typeof import('./render/fps') | null = null;
const load3d = async () => (view3d ??= await import('./render/fps'));

export class Play {
  readonly el: HTMLElement;
  private nav = new Nav();
  private x = 0;
  private y = 0;
  private facing: 1 | -1 = 1;
  private moving = false;
  private seq = -1;
  private sendTimer = 0;
  private dirty = false;
  private time = 0;
  private phase: Phase | '' = '';
  private prevAlive = true;
  private game: OpenGame | null = null;
  private gameFix: string | null = null;
  private gameTask: number | null = null;
  private meeting: MeetingUI | null = null;
  private map: MapView | null = null;
  private cine: Cine | null = null;
  private death: Cine | null = null;
  private ejectInfo: Extract<GameEvent, { type: 'eject' }> | null = null;
  private killedBy: number | null = null;
  private menuEl: HTMLElement | null = null;
  private tasksOpen = window.innerHeight > 500;
  private taskSig = '';
  private ventSig = '';
  private lastCommsDown = false;

  private taskList: HTMLElement;
  private taskHead: HTMLButtonElement;
  private taskBar: HTMLElement;
  private taskBarLabel: HTMLElement;
  private banner: HTMLElement;
  private note: HTMLElement;
  private where: HTMLElement;
  private actions: Record<string, Action> = {};
  private ventRow: HTMLElement;
  private overlays: HTMLElement;
  private fastBtn: HTMLButtonElement;
  // hide and seek
  private clock: HTMLElement;
  private clockTime: HTMLElement;
  private clockSub: HTMLElement;
  private blindfold: HTMLElement;
  private dangerEl: HTMLElement;
  private beatIn = 0;
  private finalFor = 0;
  private fps: FirstPerson | null = null;
  private gone = false;
  /** First person or from above: a match starts as the host chose, the eye button switches. */
  private first: boolean | null = null;
  // the flashlight of 3d matches
  private lit = false;      // only what lies ahead is visible to us right now
  private aim = 0;          // where we look, radians in map coordinates
  private sentAim = 99;
  private lastDir: { x: number; y: number } | null = null;

  constructor(
    root: HTMLElement,
    readonly session: Session,
    private renderer: Renderer,
    private input: Input,
    private callbacks: { quit: () => void; again: (() => void) | null; againLabel: string },
  ) {
    this.taskList = h('ul');
    this.taskHead = button(t('tasklist'), () => { this.tasksOpen = !this.tasksOpen; this.taskSig = ''; }, 'task-head');
    this.taskBar = h('i');
    this.taskBarLabel = h('span', {}, t('taskbar'));
    this.banner = h('div', { class: 'banner', hidden: true, role: 'alert' });
    this.note = h('div', { class: 'note', hidden: true });
    this.where = h('div', { class: 'where' });
    this.ventRow = h('div', { class: 'vent-row', hidden: true });
    this.overlays = h('div', { class: 'overlays' });
    this.fastBtn = button(`⏩ ${t('fast')}`, () => { this.session.speed = this.session.speed === 1 ? 5 : 1; this.fastBtn.classList.toggle('armed', this.session.speed > 1); }, 'key small fast', { hidden: true });

    this.clockTime = h('b');
    this.clockSub = h('span');
    this.clock = h('div', { class: 'hide-clock', hidden: true }, this.clockTime, this.clockSub);
    this.blindfold = h('div', { class: 'blindfold', hidden: true }, h('p'), h('b'));
    this.dangerEl = h('div', { class: 'dread', 'aria-hidden': 'true' });

    const action = (key: string, label: string, hot: string, run: () => void) => {
      const ic = h('span', { class: 'ic', html: icon(key) });
      const lb = h('span', { class: 'lb' }, label);
      const cd = h('span', { class: 'cd' });
      const el = button(h('span', {}), run, `act ${key}`, { 'aria-label': label });
      el.replaceChildren(ic, lb, cd, h('kbd', {}, hot));
      this.actions[key] = { el, label: lb, icon: ic, cd };
      return el;
    };
    const bar = h('div', { class: 'actions' },
      action('sabotage', t('sabotage'), 'F', () => this.toggleMap()),
      action('vent', t('ventBtn'), 'V', () => this.doVent()),
      action('report', t('report'), 'R', () => this.doReport()),
      action('kill', t('kill'), 'Q', () => this.doKill()),
      action('use', t('use'), 'E', () => this.doUse()));

    const tool = (name: string, label: string, run: () => void) => button(h('span', { html: icon(name) }), run, 'key tool', { 'aria-label': label });
    this.el = h('div', { class: 'hud' },
      this.dangerEl, this.blindfold, this.clock,
      h('div', { class: 'top-left' }, h('div', { class: 'progress' }, this.taskBarLabel, h('div', { class: 'track' }, this.taskBar)), h('div', { class: 'tasks' }, this.taskHead, this.taskList)),
      h('div', { class: 'top-right' }, this.where, tool('view', t('viewSwitch'), () => this.toggleView()), tool('map', t('mapBtn'), () => this.toggleMap()), tool('menu', t('menu'), () => this.toggleMenu())),
      this.banner, this.note, this.ventRow, this.fastBtn, bar, this.overlays);
    root.appendChild(this.el);

    input.enabled = true;
    input.onKey = (k) => this.key(k);
    session.onEvent = (e) => this.event(e);
  }

  // ------------------------------------------------------------ point of view

  private toggleView() {
    this.first = !this.first;
    this.applyView();
  }

  /** Switch between the view from above and first person. */
  private applyView() {
    if (this.first && !view3d) {
      // the 3D view and its library are fetched the first time somebody wants them
      load3d().then(() => { if (!this.gone) this.applyView(); }, (e) => {
        console.warn('3D view did not load', e);
        if (!this.gone && this.first) { toast(t('no3d')); this.first = false; }
      });
      return;
    }
    const fps = this.first ? view3d!.FirstPerson.get(this.renderer) : null;
    if (this.first && !fps) { toast(t('no3d')); this.first = false; }
    if (fps) {
      fps.show(true);
      // keep looking the way you were walking, or else towards the table
      if (this.session.view?.flashlight) fps.faceTowards(Math.cos(this.aim), Math.sin(this.aim));
      else if (this.seq !== -1) fps.faceTowards(this.lastDir?.x ?? BUTTON.x - this.x, this.lastDir?.y ?? (BUTTON.y - this.y || 1));
    } else this.leaveFirst();
    this.fps = fps;
    this.input.firstPerson = !!fps;
    this.input.clear();
    this.el.classList.toggle('first', !!fps);
  }

  private leaveFirst() {
    this.fps?.show(false);
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /** Drags, mouse and arrow keys turn the head; panels give the mouse back. */
  private look(v: View, dt: number) {
    if (!this.fps) return;
    const free = !this.game && !this.menuEl && !this.map && !this.meeting && !this.death?.el.isConnected && v.phase === 'play';
    this.input.lookable = free;
    if (document.pointerLockElement && (!free || !this.ventRow.hidden)) document.exitPointerLock();
    const drag = this.input.takeLook();
    if (free) this.fps.turn(drag.x + this.input.turnKeys() * 440 * dt, drag.y);
  }

  // ------------------------------------------------------------ input

  private key(k: Key) {
    if (k === 'menu') {
      if (this.game) this.game.close();
      else if (this.map) this.toggleMap();
      else this.toggleMenu();
      return;
    }
    if (this.meeting || this.menuEl) return;
    if (k === 'view') { if (!this.game && !this.map) this.toggleView(); }
    else if (k === 'use') { if (!this.game) this.doUse(); }
    else if (k === 'kill') this.doKill();
    else if (k === 'report') this.doReport();
    else if (k === 'vent') this.doVent();
    else if (k === 'sabotage') { const v = this.session.view; if (v?.you.role === 'imp' && !v.hide) this.toggleMap(); }
    else if (k === 'map') this.toggleMap();
  }

  // ------------------------------------------------------------ targets

  private killTarget(v: View): number | null {
    if (v.you.role !== 'imp' || !v.you.alive || v.you.vent) return null;
    let best: number | null = null, bd = KILL_RANGE;
    for (const p of v.players) {
      if (p.id === v.you.id || !p.visible || !p.alive || p.imp || p.left || !this.inLight(p.x, p.y)) continue;
      const d = Math.hypot(p.x - this.x, p.y - this.y);
      if (d <= bd && this.nav.los(this.x, this.y, p.x, p.y)) { bd = d; best = p.id; }
    }
    return best;
  }

  private reportTarget(v: View) {
    if (!v.you.alive || v.you.vent || v.hide) return null;
    return v.bodies.find((b) => Math.hypot(b.x - this.x, b.y - this.y) <= REPORT_RANGE && this.inLight(b.x, b.y) && this.nav.los(this.x, this.y, b.x, b.y)) ?? null;
  }

  private useTarget(v: View): { kind: 'fix'; fix: FixStation } | { kind: 'task'; task: TaskInst } | { kind: 'button'; ready: boolean } | null {
    if (v.you.vent) return null;
    if (v.sabotage && v.you.alive) {
      const f = FIX_STATIONS.find((q) => q.kind === v.sabotage!.kind && Math.hypot(q.x - this.x, q.y - this.y) <= USE_RANGE + 8 && !(q.kind === 'oxygen' && v.sabotage!.codes?.[q.index]));
      if (f) return { kind: 'fix', fix: f };
    }
    let best: TaskInst | null = null, bd = USE_RANGE;
    for (const task of v.you.tasks) {
      if (task.done) continue;
      const s = station(task.steps[task.step].station);
      const d = Math.hypot(s.x - this.x, s.y - this.y);
      if (d <= bd) { bd = d; best = task; }
    }
    if (best) return { kind: 'task', task: best };
    if (v.you.alive && !v.hide && Math.hypot(this.x - BUTTON.x, this.y - BUTTON.y) <= BUTTON.range) {
      const critical = v.sabotage?.kind === 'reactor' || v.sabotage?.kind === 'oxygen';
      return { kind: 'button', ready: v.you.emergencies > 0 && v.you.emergencyCd <= 0 && !critical };
    }
    return null;
  }

  private nearVent() {
    return VENTS.find((q) => Math.hypot(q.x - this.x, q.y - this.y) <= VENT_RANGE);
  }

  // ------------------------------------------------------------ actions

  private doKill() {
    const v = this.session.view;
    if (!v || v.phase !== 'play') return;
    const target = this.killTarget(v);
    if (target !== null && v.you.killCd <= 0) { this.flush(); this.session.act({ t: 'kill', target }); }
  }

  private doReport() {
    const v = this.session.view;
    if (!v || v.phase !== 'play') return;
    const b = this.reportTarget(v);
    if (b) { this.flush(); this.session.act({ t: 'report', body: b.id }); }
  }

  private doVent() {
    const v = this.session.view;
    if (!v || v.phase !== 'play' || v.you.role !== (v.hide ? 'crew' : 'imp') || !v.you.alive) return;
    this.flush();
    if (v.you.vent) this.session.act({ t: 'vent', op: 'exit' });
    else { const q = this.nearVent(); if (q) this.session.act({ t: 'vent', op: 'enter', vent: q.id }); }
  }

  private doUse() {
    const v = this.session.view;
    if (!v || v.phase !== 'play') return;
    const u = this.useTarget(v);
    if (!u) return;
    this.flush();
    if (u.kind === 'button') { if (u.ready) this.session.act({ t: 'meeting' }); return; }
    this.closeGame();
    const kind = u.kind === 'fix' ? u.fix.kind : station(u.task.steps[u.task.step].station).type;
    const title = u.kind === 'fix' ? t(u.fix.kind) : taskType(u.task.type)[prefs.lang];
    if (u.kind === 'task') { this.session.act({ t: 'taskStart', uid: u.task.uid }); this.gameTask = u.task.uid; }
    else this.gameFix = u.fix.id;
    this.input.clear();
    this.game = openMinigame(this.overlays, kind, title, {
      myId: v.you.id,
      sabotage: () => this.session.view?.sabotage ?? null,
      fix: (value) => { if (this.gameFix) this.session.act({ t: 'fix', station: this.gameFix, value }); else if (u.kind === 'fix') this.session.act({ t: 'fix', station: u.fix.id, value }); },
      finish: () => {
        if (u.kind === 'task') {
          const fake = this.session.view?.you.role === 'imp';
          // the server insists on a minimum duration
          window.setTimeout(() => this.session.act({ t: 'taskDone', uid: u.task.uid }), 250);
          this.gameTask = null;
          audio.good();
          this.game?.succeed(fake ? t('fakeDone') : '✓');
        } else if (u.fix.kind === 'oxygen') this.game?.succeed(t('panelDone'));
      },
    }, () => {
      this.game = null;
      if (this.gameTask !== null) { this.session.act({ t: 'taskCancel' }); this.gameTask = null; }
      if (this.gameFix) { if (u.kind === 'fix' && u.fix.kind === 'reactor') this.session.act({ t: 'fix', station: this.gameFix, value: 0 }); this.gameFix = null; }
    });
  }

  private closeGame() { this.game?.close(); this.game = null; }

  /** The app's back button: close what is open, otherwise open the menu. */
  back() {
    if (this.menuEl) this.toggleMenu();
    else if (this.map) this.toggleMap();
    else if (this.game) this.closeGame();
    else this.toggleMenu();
  }

  private toggleMap() {
    const v = this.session.view;
    if (this.map) { this.map.el.remove(); this.map = null; return; }
    if (!v || v.phase !== 'play') return;
    this.closeGame();
    this.map = new MapView(v.you.role === 'imp' && !v.hide, {
      close: () => this.toggleMap(),
      sabotage: (kind) => { this.session.act({ t: 'sabotage', kind }); this.toggleMap(); },
      doors: (room) => this.session.act({ t: 'doors', room }),
    });
    this.overlays.appendChild(this.map.el);
    this.map.update(v, this.x, this.y, this.time);
  }

  private toggleMenu() {
    if (this.menuEl) { this.menuEl.remove(); this.menuEl = null; return; }
    const slider = (label: string, key: 'music' | 'sfx' | 'ambience') => h('label', { class: 'field slider' }, h('span', {}, label),
      h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(prefs[key]), oninput: (e: Event) => { prefs[key] = Number((e.target as HTMLInputElement).value); audio.applyVolume(); savePrefs(); } }));
    this.menuEl = h('div', { class: 'overlay' },
      h('div', { class: 'panel game-menu' },
        h('h2', {}, t('menu')),
        slider(t('music'), 'music'), slider(t('sfx'), 'sfx'), slider(t('ambience'), 'ambience'),
        h('div', { class: 'menu-actions' },
          button(t('resume'), () => this.toggleMenu(), 'key primary'),
          button(t(this.fps ? 'viewTop' : 'viewFirst'), () => { this.toggleMenu(); this.toggleView(); }, 'key'),
          document.fullscreenEnabled && !nativeApp() ? button(t('fullscreen'), () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen(); }, 'key') : null,
          button(t('quit'), () => this.callbacks.quit(), 'key danger'))));
    this.overlays.appendChild(this.menuEl);
    this.input.clear();
  }

  // ------------------------------------------------------------ events

  private event(e: GameEvent) {
    const v = this.session.view;
    if (!v) return;
    const dist = (x: number, y: number) => Math.hypot(x - this.x, y - this.y);
    const pan = (x: number) => Math.max(-1, Math.min(1, (x - this.x) / 400));
    switch (e.type) {
      case 'kill': {
        if (e.victim === v.you.id) { this.killedBy = e.killer; this.renderer.flash('#bff4ff', 0.8); break; }
        audio.kill(pan(e.x));
        const a = this.renderer.actors.get(e.killer);
        this.renderer.zap(a?.x ?? e.x, a?.y ?? e.y, e.x, e.y);
        this.renderer.shake(e.killer === v.you.id ? 14 : 9);
        this.renderer.flash('#bff4ff', 0.28);
        break;
      }
      case 'vent':
        this.renderer.ventEffect(e.vent);
        audio.vent(pan(e.x), e.who === v.you.id ? 0.7 : 1);
        break;
      case 'sabotage':
        audio.sabotage();
        this.renderer.shake(10);
        break;
      case 'fixed':
        audio.fixed();
        if (this.gameFix) { this.game?.succeed('✓'); this.gameFix = null; }
        break;
      case 'doors': {
        audio.door(roomAt(this.x, this.y) === e.room ? 1 : 0.35);
        if (roomAt(this.x, this.y) === e.room) this.renderer.shake(5);
        break;
      }
      case 'taskDone': {
        audio.taskDone();
        this.renderer.burst(this.x, this.y - 40, '#ffd45e', 22, 150);
        this.renderer.ring(this.x, this.y - 10, '#7dffb2', 80);
        break;
      }
      case 'taskStep':
        audio.good();
        this.renderer.ring(this.x, this.y - 10, '#ffd45e', 60);
        break;
      case 'scan': {
        const a = this.renderer.actors.get(e.who);
        if (a && dist(a.x, a.y) < 600) audio.blip(5);
        break;
      }
      case 'eject':
        this.ejectInfo = e;
        break;
      case 'caught': {
        const who = v.players.find((p) => p.id === e.victim);
        if (who && e.victim !== v.you.id) toast(`${t('caughtToast', { p: who.name })}. ${t('hidersLeft', { n: e.left })}.`);
        break;
      }
      case 'timeCut': {
        audio.timeCut();
        const chip = h('i', {}, `−${Math.max(1, Math.round(e.seconds))}s`);
        this.clock.appendChild(chip);
        window.setTimeout(() => chip.remove(), 1300);
        break;
      }
      case 'final':
        this.finalFor = 4;
        audio.sabotage();
        this.renderer.shake(10);
        break;
    }
  }

  // ------------------------------------------------------------ frame

  private turned() { return this.lit && Math.abs(turnBetween(this.sentAim, this.aim)) > 0.04; }

  /** Tell the authority where we are and, by flashlight, where we look. */
  private flush() {
    const a = this.lit ? Math.round(this.aim * 1000) / 1000 : undefined;
    if (this.dirty) this.session.act({ t: 'move', x: this.x, y: this.y, seq: this.seq, a });
    else if (this.turned()) this.session.act({ t: 'aim', a: a! });
    else return;
    this.dirty = false;
    this.sentAim = this.aim;
  }

  private inLight(x: number, y: number) { return !this.lit || inCone(this.x, this.y, this.aim, x, y); }

  /** Point the flashlight: the head in first person, else mouse, second thumb or the way you walk. */
  private steerLight(walk: { x: number; y: number }, free: boolean, dt: number) {
    if (this.fps) { this.aim = this.fps.yaw - Math.PI / 2; return; }
    if (!free) return;
    let want = this.input.aimAngle();
    const m = this.input.mouse;
    if (want === null && m && !this.input.touch) {
      const me = this.renderer.worldToScreen(this.x, this.y), box = this.renderer.ctx.canvas.getBoundingClientRect();
      const dx = m.x - box.left - me.x, dy = m.y - box.top - me.y;
      if (Math.hypot(dx, dy) > 12) want = Math.atan2(dy, dx);
    }
    if (want === null && this.moving) want = Math.atan2(walk.y, walk.x);
    if (want === null) return;
    const step = 14 * dt;
    this.aim += Math.max(-step, Math.min(step, turnBetween(this.aim, want)));
    this.aim = Math.atan2(Math.sin(this.aim), Math.cos(this.aim));
    if (Math.abs(Math.cos(this.aim)) > 0.25) this.facing = Math.cos(this.aim) > 0 ? 1 : -1;
  }

  /** What the screen may show: by flashlight, nobody outside the cone. */
  private lightedView(v: View): View {
    if (!this.lit) return v;
    const me = v.you.id;
    return {
      ...v,
      players: v.players.map((p) => (p.id === me || !p.visible || this.inLight(p.x, p.y) ? p : { ...p, visible: false })),
      bodies: v.bodies.filter((b) => this.inLight(b.x, b.y)),
    };
  }

  private enterPhase(v: View, prev: Phase | '') {
    const p = v.phase;
    const meetingPhase = p === 'meetingIntro' || p === 'discuss' || p === 'vote' || p === 'result';
    if (p !== 'play') {
      this.closeGame();
      if (this.map) this.toggleMap();
      this.input.clear();
      this.session.speed = 1;
      this.fastBtn.classList.remove('armed');
    }
    this.cine?.dispose();
    this.cine = null;
    if (!meetingPhase && this.meeting) { this.meeting.dispose(); this.meeting = null; }
    if (p === 'reveal') this.cine = revealCine(v);
    else if (p === 'meetingIntro') this.cine = meetingCine(v);
    else if (meetingPhase && !this.meeting) {
      this.meeting = new MeetingUI(v, (a) => this.session.act(a));
      this.overlays.appendChild(this.meeting.el);
    } else if (p === 'eject' && this.ejectInfo) this.cine = ejectCine(v, this.ejectInfo);
    else if (p === 'over') {
      this.death?.dispose();
      this.cine = endCine(v, { again: this.callbacks.again, againLabel: this.callbacks.againLabel, quit: this.callbacks.quit });
    }
    if (this.cine) this.overlays.appendChild(this.cine.el);
    if (p === 'play' && prev && prev !== 'play') {
      this.renderer.flash('#0b1020', 0.9);
      audio.door(0.5);
      this.lastDir = null;
      this.aim = Math.atan2(BUTTON.y - this.y, BUTTON.x - this.x);
      this.sentAim = 99;
      this.input.mouse = null;
      this.fps?.faceTowards(BUTTON.x - this.x, BUTTON.y - this.y || 1);
    }
    this.el.classList.toggle('playing', p === 'play');
  }

  update(dt: number) {
    this.time += dt;
    this.session.update(dt);
    const v = this.session.view;
    if (!v) return;
    this.nav.setClosedRooms(v.closedDoors);

    if (v.you.posSeq !== this.seq || Math.hypot(this.x - v.you.x, this.y - v.you.y) > 220) {
      this.seq = v.you.posSeq;
      this.x = v.you.x;
      this.y = v.you.y;
      this.dirty = false;
    }

    if (this.first === null) {
      this.first = v.flashlight;
      this.aim = Math.atan2(BUTTON.y - this.y, BUTTON.x - this.x);
      if (this.first) this.applyView();
    }

    if (v.phase !== this.phase) {
      const prev = this.phase;
      this.phase = v.phase;
      this.enterPhase(v, prev);
    }
    if (this.prevAlive && !v.you.alive && this.killedBy !== null) {
      const k = v.players.find((p) => p.id === this.killedBy), me = v.players.find((p) => p.id === v.you.id);
      if (k && me && v.phase !== 'over') { this.closeGame(); this.death = deathCine(k, me); this.overlays.appendChild(this.death.el); }
      this.killedBy = null;
    }
    this.prevAlive = v.you.alive;

    // movement (predicted locally, verified by the authority)
    this.look(v, dt);
    const push = this.input.axis();
    const axis = this.fps ? this.fps.steer(push) : push;
    const held = !!v.hide && v.you.role === 'imp' && v.hide.headStart > 0;
    const can = v.phase === 'play' && !this.game && !this.menuEl && !this.map && !v.you.vent && !held;
    this.moving = can && (axis.x !== 0 || axis.y !== 0);
    if (v.you.vent) { this.x = v.you.x; this.y = v.you.y; }
    if (this.moving) {
      const speed = v.you.speed * dt;
      if (v.you.alive) {
        const n = this.nav.move(this.x, this.y, axis.x * speed, axis.y * speed);
        this.moving = Math.hypot(n.x - this.x, n.y - this.y) > speed * 0.15;
        this.x = n.x; this.y = n.y;
      } else {
        this.x = Math.max(0, Math.min(WORLD_W, this.x + axis.x * speed));
        this.y = Math.max(0, Math.min(WORLD_H, this.y + axis.y * speed));
      }
      if (Math.abs(axis.x) > 0.3) this.facing = axis.x > 0 ? 1 : -1;
      this.lastDir = axis;
      this.dirty = true;
    }
    this.lit = v.flashlight && v.you.alive && !v.you.vent;
    const free = v.phase === 'play' && !this.game && !this.menuEl && !this.map;
    if (v.flashlight) this.steerLight(axis, free && !v.you.vent, dt);
    this.input.aimable = this.lit && !this.fps && free;
    this.sendTimer -= dt;
    if (((this.dirty || this.turned()) && (!this.session.online || this.sendTimer <= 0)) || (this.dirty && !this.moving)) { this.flush(); this.sendTimer = 1 / 12; }

    this.updateAudio(v, dt);
    this.updateHud(v);
    this.updateHide(v, dt);
    this.meeting?.update(v);
    this.map?.update(v, this.x, this.y, this.time);
    if (this.gameFix && v.phase === 'play' && !v.sabotage) this.game?.succeed('✓');
    this.draw(v, dt);
  }

  private updateAudio(v: View, dt: number) {
    const s = v.sabotage?.kind;
    if (v.phase === 'over') return;
    if (v.phase === 'discuss' || v.phase === 'meetingIntro') audio.setTrack('meeting');
    else if (v.phase === 'vote' || v.phase === 'result') audio.setTrack('vote');
    else if (v.phase === 'eject') audio.setTrack('eject');
    else if (v.phase === 'reveal') audio.setTrack('none');
    else if (v.hide) audio.setTrack(v.hide.final ? 'chase' : !v.you.alive ? 'ghost' : v.you.role === 'imp' ? 'saboteur' : 'hide');
    else if (s === 'reactor' || s === 'oxygen' || s === 'lights') audio.setTrack(s);
    else audio.setTrack(!v.you.alive ? 'ghost' : v.you.role === 'imp' ? 'saboteur' : 'game');
    audio.setRoom(v.phase === 'play' ? roomAt(this.x, this.y) : null);
    if (v.phase === 'play' && s) audio.alarmPulse(dt, s === 'reactor' || s === 'oxygen');
  }

  private updateHide(v: View, dt: number) {
    const hd = v.hide, playing = v.phase === 'play';
    this.el.classList.toggle('hideseek', !!hd);
    this.el.classList.toggle('seeking', !!hd && v.you.role === 'imp');
    this.clock.hidden = !hd || !playing;
    const seeking = v.you.role === 'imp';
    const held = !!hd && playing && seeking && hd.headStart > 0;
    this.blindfold.hidden = !held;
    const level = hd && playing && v.you.alive ? hd.danger : 0;
    if (this.dangerEl.dataset.level !== String(level)) this.dangerEl.dataset.level = String(level);
    if (!hd || !playing) return;
    if (level) {
      this.beatIn -= dt;
      if (this.beatIn <= 0) { this.beatIn = [0, 1.15, 0.78, 0.48][level]; audio.heartbeat(level); }
    } else this.beatIn = 0;
    this.finalFor = Math.max(0, this.finalFor - dt);

    if (held) {
      this.blindfold.firstElementChild!.textContent = t('letThemRun');
      this.blindfold.lastElementChild!.textContent = String(Math.ceil(hd.headStart));
    }
    const left = Math.ceil(hd.timeLeft);
    this.clockTime.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    const hiders = v.players.filter((p) => p.id !== hd.seeker && p.alive && !p.left).length;
    this.clockSub.textContent = hd.headStart > 0 ? t(seeking ? 'youStartIn' : 'seekerIn', { n: Math.ceil(hd.headStart) })
      : this.finalFor > 0 ? `${t('finalHunt')} ${t(seeking ? 'finalSeeker' : 'finalHider')}`
      : hd.final ? `${t('finalHunt')} ${t('hidersLeft', { n: hiders })}` : t('hidersLeft', { n: hiders });
    this.clock.classList.toggle('final', hd.final);
  }

  private updateHud(v: View) {
    const me = v.you;
    const playing = v.phase === 'play';
    // progress and task list
    this.taskBar.style.width = `${Math.round(v.taskProgress * 1000) / 10}%`;
    if (v.commsDown !== this.lastCommsDown) { this.lastCommsDown = v.commsDown; this.taskBarLabel.textContent = v.commsDown ? t('commsDown') : t('taskbar'); this.taskSig = ''; }
    const sig = `${this.tasksOpen}|${v.commsDown}|${me.tasks.map((q) => `${q.step}${q.done}`).join()}`;
    if (sig !== this.taskSig) {
      this.taskSig = sig;
      const done = me.tasks.filter((q) => q.done).length;
      this.taskHead.textContent = `${me.role === 'imp' ? t('fakeTasks') : t('tasklist')} ${done}/${me.tasks.length} ${this.tasksOpen ? '▾' : '▸'}`;
      this.taskList.hidden = !this.tasksOpen;
      this.taskList.replaceChildren(...(v.commsDown ? [h('li', { class: 'alert' }, t('comms'))] : me.tasks.map((q) => {
        const st = station(q.steps[Math.min(q.step, q.steps.length - 1)].station);
        const type = taskType(q.type);
        return h('li', { class: q.done ? 'done' : q.step ? 'started' : '' },
          `${q.done ? '✓ ' : ''}${roomName(st.room, prefs.lang)}: ${type[prefs.lang]}${q.steps.length > 1 ? ` (${q.step}/${q.steps.length})` : ''}`);
      })));
    }
    this.where.textContent = roomName(roomAt(this.x, this.y), prefs.lang) + (v.timeLimit !== null ? `  ${Math.floor(v.timeLimit / 60)}:${String(Math.floor(v.timeLimit % 60)).padStart(2, '0')}` : '');

    // sabotage banner
    const s = v.sabotage;
    this.banner.hidden = !s || !playing;
    if (s && playing) {
      const critical = s.kind === 'reactor' || s.kind === 'oxygen';
      this.banner.className = `banner${critical ? ' critical' : ''}`;
      const text = `${t(s.kind)}${critical ? ` ${Math.ceil(s.timeLeft)}s` : ''}${s.kind === 'reactor' ? ` (${t('holdBoth')})` : s.kind === 'oxygen' ? ` (${t('bothPanels')} ${s.codes!.filter(Boolean).length}/2)` : ''}`;
      if (this.banner.textContent !== text) this.banner.textContent = text;
    }
    this.note.hidden = me.alive || !playing;
    if (!me.alive) this.note.textContent = v.hide ? t(me.role === 'imp' ? 'ghostSeek' : 'ghostHider') : me.role === 'imp' ? t('ghostImp') : t('ghost');
    this.fastBtn.hidden = !(this.session instanceof LocalSession && !me.alive && playing);

    // action buttons
    const set = (key: string, show: boolean, enabled: boolean, cd = 0) => {
      const a = this.actions[key];
      a.el.hidden = !show || !playing;
      a.el.disabled = !enabled;
      const text = cd > 0 ? String(Math.ceil(cd)) : '';
      if (a.cd.textContent !== text) a.cd.textContent = text;
    };
    const use = this.useTarget(v);
    const useKind = use?.kind === 'button' ? 'emergency' : 'use';
    const ua = this.actions.use;
    if (ua.el.dataset.kind !== useKind) {
      ua.el.dataset.kind = useKind;
      ua.icon.innerHTML = icon(useKind);
      ua.label.textContent = t(useKind);
    }
    set('use', !(v.hide && me.role === 'imp'), !!use && (use.kind !== 'button' || use.ready), use?.kind === 'button' && me.emergencies > 0 ? me.emergencyCd : 0);
    const imp = me.role === 'imp';
    const hd = v.hide;
    set('kill', imp && me.alive, this.killTarget(v) !== null && me.killCd <= 0, me.killCd);
    set('report', me.alive && !hd, this.reportTarget(v) !== null);
    set('sabotage', imp && !hd, !s && me.sabCd <= 0, s ? 0 : me.sabCd);
    if (hd) set('vent', !imp && me.alive, !!me.vent || (!!this.nearVent() && hd.ventUses > 0 && !hd.final), me.vent ? hd.ventLeft : 0);
    else set('vent', imp && me.alive, !!me.vent || !!this.nearVent());
    this.actions.vent.label.textContent = me.vent ? t('leaveVent') : hd ? `${t('hideBtn')} (${hd.ventUses})` : t('ventBtn');
    this.actions.kill.label.textContent = t(hd ? 'catchBtn' : 'kill');

    const ventSig = me.vent && playing && !hd ? me.vent : '';
    if (ventSig !== this.ventSig) {
      this.ventSig = ventSig;
      this.ventRow.hidden = !ventSig;
      if (ventSig) {
        const cur = vent(ventSig);
        this.ventRow.replaceChildren(...VENTS.filter((q) => q.net === cur.net && q.id !== cur.id).map((q) =>
          button(`${q.x < cur.x - TILE ? '←' : q.x > cur.x + TILE ? '→' : q.y < cur.y ? '↑' : '↓'} ${roomName(q.room, prefs.lang)}`, () => this.session.act({ t: 'vent', op: 'move', vent: q.id }), 'key')));
      }
    }
  }

  private draw(v: View, dt: number) {
    const markers: Marker[] = [];
    if (v.phase === 'play' && !v.commsDown) for (const q of v.you.tasks) if (!q.done) { const s = station(q.steps[q.step].station); markers.push({ x: s.x, y: s.y, kind: 'task' }); }
    if (v.sabotage) for (const f of FIX_STATIONS) if (f.kind === v.sabotage.kind) markers.push({ x: f.x, y: f.y, kind: 'fix' });
    let highlight: Frame['highlight'] = null;
    if (v.phase === 'play') {
      const use = this.useTarget(v), body = this.reportTarget(v);
      if (body) highlight = { x: body.x, y: body.y + 8, r: 44, color: '#ff8a5c' };
      else if (use?.kind === 'task') { const s = station(use.task.steps[use.task.step].station); highlight = { x: s.x, y: s.y, r: 34, color: '#ffd45e' }; }
      else if (use?.kind === 'fix') highlight = { x: use.fix.x, y: use.fix.y, r: 34, color: '#ff5a6a' };
      else if (use?.kind === 'button') highlight = { x: BUTTON.x, y: BUTTON.y + 6, r: 40, color: use.ready ? '#ff5a6a' : '#8b97ad' };
    }
    const metal = (x: number, y: number) => !['quarters', 'garden'].includes(roomAt(x, y));
    const frame: Frame = {
      view: this.lightedView(v), aim: this.lit ? this.aim : null, selfX: this.x, selfY: this.y, selfMoving: this.moving, selfFacing: this.facing,
      time: this.time, dt, markers, highlight, targetId: this.killTarget(v),
      cinematic: v.phase !== 'play',
      onStep: (x, y, self) => {
        const d = Math.hypot(x - this.x, y - this.y);
        // in first person, left and right follow the way you are looking
        const side = this.fps ? (x - this.x) * Math.cos(this.fps.yaw) + (y - this.y) * Math.sin(this.fps.yaw) : x - this.x;
        audio.footstep(self ? 0.45 : Math.max(0, 1 - d / 420) * 0.75, self ? 0 : side / 320, metal(x, y));
      },
    };
    if (this.fps) { this.fps.render(frame); return; }
    this.renderer.render(frame);
    this.drawArrows(v, markers);
  }

  /** Edge-of-screen pointers to repairs and the closest open task. */
  private drawArrows(v: View, markers: Marker[]) {
    if (v.phase !== 'play') return;
    const r = this.renderer, c = r.ctx;
    // pings of the final hunt show through walls and darkness
    for (const q of v.hide?.pings ?? []) {
      const p = r.worldToScreen(q.x, q.y), x = Math.max(26, Math.min(r.w - 26, p.x)), y = Math.max(26, Math.min(r.h - 26, p.y));
      const k = (this.time * 1.4) % 1;
      c.setTransform(r.dpr, 0, 0, r.dpr, 0, 0);
      c.strokeStyle = `rgba(255,77,94,${1 - k})`; c.lineWidth = 4;
      c.beginPath(); c.arc(x, y, 8 + k * 30, 0, 7); c.stroke();
      c.fillStyle = '#ff4d5e'; c.strokeStyle = '#0b1020'; c.lineWidth = 2.5;
      c.beginPath(); c.arc(x, y, 7, 0, 7); c.fill(); c.stroke();
    }
    const fixes = markers.filter((m) => m.kind === 'fix');
    const tasks = markers.filter((m) => m.kind === 'task').sort((a, b) => Math.hypot(a.x - this.x, a.y - this.y) - Math.hypot(b.x - this.x, b.y - this.y)).slice(0, fixes.length ? 0 : 1);
    c.setTransform(r.dpr, 0, 0, r.dpr, 0, 0);
    for (const m of [...fixes, ...tasks]) {
      const p = r.worldToScreen(m.x, m.y);
      if (p.x > 40 && p.x < r.w - 40 && p.y > 40 && p.y < r.h - 40) continue;
      const me = r.worldToScreen(this.x, this.y);
      const a = Math.atan2(p.y - me.y, p.x - me.x);
      const rad = Math.min(r.w, r.h) * 0.3;
      const x = me.x + Math.cos(a) * rad, y = me.y + Math.sin(a) * rad;
      c.save(); c.translate(x, y); c.rotate(a);
      c.globalAlpha = 0.85;
      c.fillStyle = m.kind === 'fix' ? '#ff5a6a' : '#ffd45e'; c.strokeStyle = '#0b1020'; c.lineWidth = 2.5;
      const s = m.kind === 'fix' ? 1 + Math.sin(this.time * 8) * 0.18 : 0.8;
      c.scale(s, s);
      c.beginPath(); c.moveTo(16, 0); c.lineTo(-8, -11); c.lineTo(-3, 0); c.lineTo(-8, 11); c.closePath(); c.stroke(); c.fill();
      c.restore();
    }
  }

  dispose() {
    this.gone = true;
    this.leaveFirst();
    this.input.firstPerson = false;
    this.closeGame();
    this.meeting?.dispose();
    this.cine?.dispose();
    this.death?.dispose();
    this.input.enabled = false;
    this.input.clear();
    this.input.onKey = () => {};
    this.el.remove();
  }
}

