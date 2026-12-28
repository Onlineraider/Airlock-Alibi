// Authoritative match simulation. Runs in the browser (singleplayer) and in the
// Durable Object (multiplayer). Every change goes through action() so humans and
// bots are bound by exactly the same rules.
import { CONE_HALF, CONE_SLACK, inCone } from './sight';
import type { Action, Body, ChatMsg, GameEvent, HideView, Lang, MeetingState, Phase, Player, PlayerSpec, PlayerView, Role, SabotageKind, SabotageState, Settings, TaskInst, View } from './types';
import * as C from './constants';
import { Nav } from './nav';
import { BUTTON, DOORS, DOOR_ROOMS, FIX_STATIONS, SPAWNS, STATIONS, TASK_TYPES, TILE, VENTS, WORLD_H, WORLD_W, roomAt, placeAt, station, taskType, vent } from './map';
import { Rng } from './rng';

export type Listener = (e: GameEvent, to: number[] | null) => void;

export interface GameConfig {
  settings: Settings;
  players: PlayerSpec[];
  lang: Lang;
  seed?: number;
}

export class Game {
  settings: Settings;
  lang: Lang;
  rng: Rng;
  nav = new Nav();
  players: Player[] = [];
  bodies: Body[] = [];
  time = 0;
  playTime = 0;
  phase: Phase = 'reveal';
  phaseTime = C.REVEAL_TIME;
  sabotage: SabotageState | null = null;
  sabCd = 15;
  doorCd = 12;
  emergencyCd = 0;
  closedDoors = new Map<string, number>();
  meeting: MeetingState | null = null;
  over: View['over'] = null;
  stats = { kills: 0, meetings: 0, tasksDone: 0 };
  knownDead = new Set<number>();
  private listeners: Listener[] = [];
  private moveBudget = new Map<number, number>();
  private looking = new Set<number>();   // humans whose client reports where they look
  private lastMove = new Map<number, number>();
  private lastChat = new Map<number, number>();
  posSeq = new Map<number, number>();
  private frozenProgress = 0;
  private chatId = 1;
  private taskUid = 1;
  // hide and seek
  readonly hide: boolean;
  hideLeft = 0;
  headStart = 0;
  finalHunt = false;
  private ventUses = new Map<number, number>();
  private ventStay = new Map<number, number>();
  private pingClock = 0;
  private pings: { x: number; y: number }[] = [];
  private catchPause = 0;
  private taskCut = 0;

  constructor(cfg: GameConfig) {
    this.settings = cfg.settings;
    this.lang = cfg.lang;
    this.rng = new Rng(cfg.seed);
    this.emergencyCd = cfg.settings.emergencyCooldown;
    this.hide = cfg.settings.mode === 'hide';
    const specs = cfg.players;
    const impCount = this.hide ? 1 : Math.max(1, Math.min(cfg.settings.impostors, C.maxImpostorsFor(specs.length)));
    const roles = this.assignRoles(specs, impCount);
    const spawnOrder = this.rng.shuffle(SPAWNS.slice(0, Math.max(specs.length, 4)));
    this.players = specs.map((s, i) => ({
      id: s.id,
      name: s.name,
      color: s.color,
      look: s.look,
      isBot: s.isBot,
      botControlled: s.isBot,
      left: false,
      personality: s.personality ?? this.rng.pick(C.PERSONALITIES),
      x: spawnOrder[i % spawnOrder.length].x,
      y: spawnOrder[i % spawnOrder.length].y,
      moving: false,
      facing: 1,
      aim: Math.atan2(BUTTON.y - spawnOrder[i % spawnOrder.length].y, BUTTON.x - spawnOrder[i % spawnOrder.length].x),
      alive: true,
      ejected: false,
      role: roles.get(s.id)!,
      tasks: this.rollTasks(),
      killCd: Math.min(20, cfg.settings.killCooldown),
      vent: null,
      ventCd: 0,
      emergencies: cfg.settings.emergencyMeetings,
      activeTask: null,
      scanning: 0,
    }));
    if (this.hide) {
      this.hideLeft = cfg.settings.hideTime;
      this.headStart = C.HEAD_START;
      for (const q of this.players) {
        this.ventUses.set(q.id, q.role === 'crew' ? cfg.settings.hideVents : 0);
        q.killCd = 0;
        q.emergencies = 0;
        if (q.role === 'imp') q.tasks = [];
      }
      const hiders = this.players.filter((q) => q.role === 'crew');
      this.catchPause = C.catchCooldown(hiders.length);
      const steps = hiders.reduce((a, q) => a + q.tasks.reduce((b, t) => b + t.steps.length, 0), 0);
      this.taskCut = Math.min(C.TASK_CUT_MAX, (cfg.settings.hideTime * C.TASK_CUT_SHARE) / Math.max(1, steps));
    }
  }

  seeker(): Player | undefined { return this.hide ? this.players.find((p) => p.role === 'imp') : undefined; }
  /** The seeker has to stand still and sees nothing while the others run off. */
  held(p: Player): boolean { return this.hide && p.role === 'imp' && this.headStart > 0; }
  ventsLeft(id: number): number { return this.ventUses.get(id) ?? 0; }

  private assignRoles(specs: PlayerSpec[], impCount: number): Map<number, Role> {
    const roles = new Map<number, Role>();
    const wantImp = this.rng.shuffle(specs.filter((s) => s.rolePref === 'imp'));
    const neutral = this.rng.shuffle(specs.filter((s) => s.rolePref !== 'imp' && s.rolePref !== 'crew'));
    const wantCrew = this.rng.shuffle(specs.filter((s) => s.rolePref === 'crew'));
    const order = [...wantImp, ...neutral, ...wantCrew];
    order.forEach((s, i) => roles.set(s.id, i < impCount ? 'imp' : 'crew'));
    return roles;
  }

  private rollTasks(): TaskInst[] {
    const pool = this.rng.shuffle([...TASK_TYPES]);
    const longMax = Math.ceil(this.settings.taskCount / 3);
    let longs = 0;
    const chosen = pool.filter((t) => {
      if (!t.long) return true;
      longs++;
      return longs <= longMax;
    }).slice(0, this.settings.taskCount);
    return chosen.map((t) => {
      const used = new Set<string>();
      const steps = t.chain.map((types) => {
        const options = STATIONS.filter((s) => types.includes(s.type) && !used.has(s.id));
        const pick = this.rng.pick(options);
        used.add(pick.id);
        return { station: pick.id };
      });
      return { uid: this.taskUid++, type: t.id, steps, step: 0, done: false };
    });
  }

  on(fn: Listener) { this.listeners.push(fn); }
  private emit(e: GameEvent, to: number[] | null = null) { for (const l of this.listeners) l(e, to); }

  player(id: number): Player | undefined { return this.players.find((p) => p.id === id); }
  living(): Player[] { return this.players.filter((p) => p.alive); }

  speedOf(p: Player): number {
    const seeking = this.hide && p.role === 'imp' ? (this.finalHunt ? C.SEEKER_FINAL_SPEED : C.SEEKER_SPEED) : 1;
    return C.BASE_SPEED * this.settings.playerSpeed * seeking * (p.alive ? 1 : 1.25);
  }

  visionOf(p: Player): number {
    if (!p.alive) return 2000;
    if (this.hide) return p.role === 'imp' ? C.SEEKER_VISION : C.HIDER_VISION;
    if (p.role === 'imp') return C.VISION_IMP;
    return this.sabotage?.kind === 'lights' ? C.VISION_LIGHTS_OUT : C.VISION_CREW;
  }

  /** The host chose 3d: the living see by flashlight. */
  get flashlight(): boolean { return this.settings.view === '3d'; }

  canSeePoint(viewer: Player, x: number, y: number): boolean {
    if (!viewer.alive) return true;
    if ((viewer.x - x) ** 2 + (viewer.y - y) ** 2 > this.visionOf(viewer) ** 2) return false;
    // inside a vent you can peek every way
    if (this.flashlight && !viewer.vent && !inCone(viewer.x, viewer.y, viewer.aim, x, y, (viewer.role === 'imp' ? 1.4 : CONE_HALF) + (viewer.botControlled ? 0 : CONE_SLACK))) return false;
    return this.nav.los(viewer.x, viewer.y, x, y);
  }

  canSee(viewer: Player, target: Player): boolean {
    if (viewer.id === target.id) return true;
    if (target.left) return false;
    if (!target.alive) return !viewer.alive && !target.ejected;
    if (target.vent || this.held(viewer)) return false;
    return this.canSeePoint(viewer, target.x, target.y);
  }

  private witnesses(x: number, y: number, extra: number[] = []): number[] {
    const out = new Set(extra);
    for (const p of this.players) if (!p.left && this.canSeePoint(p, x, y)) out.add(p.id);
    return [...out];
  }

  private bumpPos(p: Player) {
    this.posSeq.set(p.id, (this.posSeq.get(p.id) ?? 0) + 1);
    this.moveBudget.set(p.id, 0);
  }

  critical(): boolean { return this.sabotage?.kind === 'reactor' || this.sabotage?.kind === 'oxygen'; }

  // ---------------------------------------------------------------- movement

  /** Bot movement: direction vector, same speed and collision as humans. */
  drive(p: Player, dx: number, dy: number, dt: number) {
    if (this.phase !== 'play' || p.vent || p.scanning > 0 || this.held(p)) return;
    const len = Math.hypot(dx, dy);
    if (len < 0.001) return;
    const dist = Math.min(len, this.speedOf(p) * dt);
    const mx = (dx / len) * dist, my = (dy / len) * dist;
    if (p.alive) {
      const n = this.nav.move(p.x, p.y, mx, my);
      p.x = n.x; p.y = n.y;
    } else {
      p.x += mx; p.y += my;
    }
    if (Math.abs(dx) > 0.5) p.facing = dx > 0 ? 1 : -1;
    p.aim = Math.atan2(dy, dx);
    this.lastMove.set(p.id, this.time);
  }

  /** Where a player looks. Older clients never say, so they look where they walk. */
  private look(p: Player, a: number | undefined): boolean {
    if (typeof a !== 'number' || !Number.isFinite(a)) return false;
    this.looking.add(p.id);
    p.aim = Math.atan2(Math.sin(a), Math.cos(a));
    if (this.flashlight && Math.abs(Math.cos(p.aim)) > 0.25) p.facing = Math.cos(p.aim) > 0 ? 1 : -1;
    return true;
  }

  private humanMove(p: Player, x: number, y: number, seq: number): boolean {
    if (this.phase !== 'play' || p.vent || this.held(p)) return false;
    if (seq !== (this.posSeq.get(p.id) ?? 0)) return false;
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > WORLD_W || y > WORLD_H) return false;
    const dx = x - p.x, dy = y - p.y;
    const dist = Math.hypot(dx, dy);
    const budget = this.moveBudget.get(p.id) ?? 0;
    let ok = dist <= budget + 24;
    if (ok && p.alive) {
      const steps = Math.ceil(dist / 12);
      // walking around a corner between two updates cuts it slightly, so test with a small radius
      for (let i = 1; i <= steps && ok; i++) ok = this.nav.free(p.x + (dx * i) / steps, p.y + (dy * i) / steps, 5);
      if (ok) ok = this.nav.free(x, y, C.PLAYER_RADIUS - 2);
    }
    if (!ok) { this.bumpPos(p); return false; }
    this.moveBudget.set(p.id, budget - dist);
    p.x = x; p.y = y;
    const aims = this.looking.has(p.id);
    if (Math.abs(dx) > 1 && !(this.flashlight && aims)) p.facing = dx > 0 ? 1 : -1;
    if (!aims && dist > 0.5) p.aim = Math.atan2(dy, dx);
    if (dist > 0.5) {
      this.lastMove.set(p.id, this.time);
      if (p.activeTask) { p.activeTask = null; p.scanning = 0; }
    }
    return true;
  }

  // ---------------------------------------------------------------- actions

  action(id: number, a: Action): boolean {
    const p = this.player(id);
    if (!p || p.left || !a || typeof a !== 'object') return false;
    switch (a.t) {
      case 'move': this.look(p, a.a); return this.humanMove(p, a.x, a.y, a.seq ?? 0);
      case 'aim': return this.look(p, a.a);
      case 'kill': return this.doKill(p, a.target);
      case 'report': return this.doReport(p, a.body);
      case 'meeting': return this.doEmergency(p);
      case 'vent': return this.doVent(p, a.op, a.vent);
      case 'sabotage': return this.doSabotage(p, a.kind);
      case 'doors': return this.doDoors(p, a.room);
      case 'taskStart': return this.doTaskStart(p, a.uid);
      case 'taskDone': return this.doTaskDone(p, a.uid);
      case 'taskCancel': p.activeTask = null; p.scanning = 0; return true;
      case 'fix': return this.doFix(p, a.station, a.value);
      case 'chat': return this.doChat(p, a.text);
      case 'vote': return this.doVote(p, a.target);
      default: return false;
    }
  }

  private doKill(p: Player, targetId: number): boolean {
    const t = this.player(targetId);
    if (this.phase !== 'play' || !p.alive || p.role !== 'imp' || p.vent || p.killCd > 0) return false;
    if (!t || !t.alive || t.role === 'imp' || t.vent || this.held(p)) return false;
    if (Math.hypot(t.x - p.x, t.y - p.y) > C.KILL_RANGE + 8 || !this.nav.los(p.x, p.y, t.x, t.y)) return false;
    const seen = this.witnesses(t.x, t.y, [p.id, t.id]);
    t.alive = false;
    t.activeTask = null;
    t.scanning = 0;
    this.bodies.push({ id: t.id, x: t.x, y: t.y, room: placeAt(t.x, t.y).room, time: this.time, color: t.color, look: t.look });
    p.x = t.x; p.y = t.y;
    this.bumpPos(p);
    p.killCd = this.hide ? this.catchPause : this.settings.killCooldown;
    this.stats.kills++;
    this.emit({ type: 'kill', killer: p.id, victim: t.id, x: t.x, y: t.y }, seen);
    if (this.hide) {
      this.knownDead.add(t.id);
      this.emit({ type: 'caught', victim: t.id, left: this.living().filter((q) => q.role === 'crew').length });
    }
    this.checkWin();
    return true;
  }

  private doReport(p: Player, bodyId: number): boolean {
    if (this.phase !== 'play' || this.hide || !p.alive || p.vent) return false;
    const b = this.bodies.find((q) => q.id === bodyId);
    if (!b || Math.hypot(b.x - p.x, b.y - p.y) > C.REPORT_RANGE + 8 || !this.nav.los(p.x, p.y, b.x, b.y)) return false;
    this.startMeeting(p, 'body', b);
    return true;
  }

  canCallEmergency(p: Player): boolean {
    return this.phase === 'play' && !this.hide && p.alive && !p.vent && p.emergencies > 0 && this.emergencyCd <= 0 && !this.critical()
      && Math.hypot(p.x - BUTTON.x, p.y - BUTTON.y) <= BUTTON.range + 8;
  }

  private doEmergency(p: Player): boolean {
    if (!this.canCallEmergency(p)) return false;
    p.emergencies--;
    this.startMeeting(p, 'emergency', null);
    return true;
  }

  private doVent(p: Player, op: 'enter' | 'exit' | 'move', ventId?: string): boolean {
    if (this.phase !== 'play' || !p.alive || p.ventCd > 0) return false;
    if (this.hide) {
      // hiders use vents as short-lived hiding places; the seeker cannot
      if (p.role !== 'crew' || op === 'move') return false;
      if (op === 'enter' && (this.finalHunt || this.ventsLeft(p.id) <= 0)) return false;
    } else if (p.role !== 'imp') return false;
    if (op === 'enter') {
      const v = VENTS.find((q) => q.id === ventId);
      if (p.vent || !v || Math.hypot(v.x - p.x, v.y - p.y) > C.VENT_RANGE + 8) return false;
      const seen = this.witnesses(v.x, v.y, [p.id]);
      p.vent = v.id; p.x = v.x; p.y = v.y; p.ventCd = 0.6; p.activeTask = null; p.scanning = 0;
      if (this.hide) { this.ventUses.set(p.id, this.ventsLeft(p.id) - 1); this.ventStay.set(p.id, C.VENT_STAY); }
      this.bumpPos(p);
      this.emit({ type: 'vent', who: p.id, vent: v.id, enter: true, x: v.x, y: v.y }, seen);
      return true;
    }
    if (!p.vent) return false;
    const cur = vent(p.vent);
    if (op === 'move') {
      const v = VENTS.find((q) => q.id === ventId);
      if (!v || v.net !== cur.net || v.id === cur.id) return false;
      p.vent = v.id; p.x = v.x; p.y = v.y; p.ventCd = 0.45;
      this.bumpPos(p);
      return true;
    }
    p.vent = null; p.ventCd = 0.8;
    this.bumpPos(p);
    this.emit({ type: 'vent', who: p.id, vent: cur.id, enter: false, x: cur.x, y: cur.y }, this.witnesses(cur.x, cur.y, [p.id]));
    return true;
  }

  private doSabotage(p: Player, kind: SabotageKind): boolean {
    if (this.phase !== 'play' || this.hide || p.role !== 'imp' || this.sabotage || this.sabCd > 0) return false;
    const s: SabotageState = { kind, timeLeft: 0 };
    if (kind === 'lights') {
      const sw = [0, 1, 2, 3, 4].map(() => this.rng.chance(0.5));
      const forced = this.rng.shuffle([0, 1, 2, 3, 4]).slice(0, 3);
      for (const i of forced) sw[i] = false;
      s.lights = sw;
    } else if (kind === 'reactor') {
      s.timeLeft = C.CRITICAL_TIME.reactor; s.pads = {};
    } else if (kind === 'oxygen') {
      s.timeLeft = C.CRITICAL_TIME.oxygen; s.codes = [false, false];
      s.code = String(this.rng.int(10000, 99999));
    } else if (kind === 'comms') {
      this.frozenProgress = this.progress();
      s.comms = this.rng.int(12, 88);
    } else return false;
    this.sabotage = s;
    this.emit({ type: 'sabotage', kind });
    return true;
  }

  private doDoors(p: Player, room: string): boolean {
    if (this.phase !== 'play' || this.hide || p.role !== 'imp' || this.doorCd > 0 || !DOOR_ROOMS.includes(room) || this.critical()) return false;
    this.closedDoors.set(room, C.DOOR_TIME);
    this.doorCd = C.DOOR_COOLDOWN;
    this.applyDoors();
    this.emit({ type: 'doors', room });
    return true;
  }

  private applyDoors() {
    this.nav.setClosedRooms([...this.closedDoors.keys()]);
    // push anybody standing in a doorway out of it
    for (const p of this.players) {
      if (!p.alive || this.nav.free(p.x, p.y)) continue;
      for (let r = 10; r <= 80; r += 10) {
        const spot = [[r, 0], [-r, 0], [0, r], [0, -r]].find(([dx, dy]) => this.nav.free(p.x + dx, p.y + dy));
        if (spot) { p.x += spot[0]; p.y += spot[1]; this.bumpPos(p); break; }
      }
    }
  }

  stationFor(task: TaskInst) { return station(task.steps[Math.min(task.step, task.steps.length - 1)].station); }

  private nearStation(p: Player, task: TaskInst): boolean {
    const s = this.stationFor(task);
    return Math.hypot(p.x - s.x, p.y - s.y) <= C.USE_RANGE + 14;
  }

  private doTaskStart(p: Player, uid: number): boolean {
    const t = p.tasks.find((q) => q.uid === uid);
    if (this.phase !== 'play' || p.vent || !t || t.done || !this.nearStation(p, t)) return false;
    p.activeTask = { uid, started: this.time };
    if (taskType(t.type).visual && p.alive && p.role === 'crew') {
      p.scanning = taskType(t.type).duration;
      this.emit({ type: 'scan', who: p.id }, this.witnesses(p.x, p.y, [p.id]));
    }
    return true;
  }

  private doTaskDone(p: Player, uid: number): boolean {
    const t = p.tasks.find((q) => q.uid === uid);
    if (this.phase !== 'play' || p.role !== 'crew' || !t || t.done || !p.activeTask || p.activeTask.uid !== uid) return false;
    const min = taskType(t.type).visual ? taskType(t.type).duration - 0.6 : 1.0;
    if (this.time - p.activeTask.started < min || !this.nearStation(p, t)) return false;
    p.activeTask = null;
    p.scanning = 0;
    t.step++;
    if (t.step >= t.steps.length) {
      t.done = true;
      this.stats.tasksDone++;
      this.emit({ type: 'taskDone', uid }, [p.id]);
    } else {
      this.emit({ type: 'taskStep', uid }, [p.id]);
    }
    if (this.hide && !this.finalHunt) {
      // ghosts can still help, at half value; the final hunt always happens
      const cut = Math.min(p.alive ? this.taskCut : this.taskCut / 2, Math.max(0, this.hideLeft - C.FINAL_HUNT));
      if (cut > 0) { this.hideLeft -= cut; this.emit({ type: 'timeCut', seconds: cut }); }
    }
    this.checkWin();
    return true;
  }

  private doFix(p: Player, stationId: string, value?: number): boolean {
    const s = this.sabotage;
    const f = FIX_STATIONS.find((q) => q.id === stationId);
    if (this.phase !== 'play' || !s || !f || f.kind !== s.kind || !p.alive || p.vent) return false;
    if (Math.hypot(p.x - f.x, p.y - f.y) > C.USE_RANGE + 24) return false;
    let fixed = false;
    if (s.kind === 'lights') {
      const i = Number(value);
      if (!s.lights || !(i >= 0 && i < 5 && Number.isInteger(i))) return false;
      s.lights[i] = !s.lights[i];
      fixed = s.lights.every(Boolean);
    } else if (s.kind === 'reactor') {
      s.pads ??= {};
      if (value === 0) delete s.pads[p.id];
      else s.pads[p.id] = f.index;
      const held = new Set(Object.values(s.pads));
      fixed = held.has(0) && held.has(1);
    } else if (s.kind === 'oxygen') {
      if (String(value) !== s.code) return false;
      s.codes![f.index] = true;
      fixed = s.codes!.every(Boolean);
    } else if (s.kind === 'comms') {
      fixed = Math.abs(Number(value) - (s.comms ?? 50)) <= 4;
    }
    if (fixed) this.clearSabotage();
    return true;
  }

  private clearSabotage() {
    if (!this.sabotage) return;
    const kind = this.sabotage.kind;
    this.sabotage = null;
    this.sabCd = C.SABOTAGE_COOLDOWN;
    this.emit({ type: 'fixed', kind });
  }

  private doChat(p: Player, raw: string): boolean {
    const m = this.meeting;
    if (!m || (this.phase !== 'discuss' && this.phase !== 'vote' && this.phase !== 'result')) return false;
    const text = String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 140);
    if (!text) return false;
    if (this.time - (this.lastChat.get(p.id) ?? -9) < 0.6) return false;
    this.lastChat.set(p.id, this.time);
    const msg: ChatMsg = { id: this.chatId++, from: p.id, text, time: this.time, ghost: !p.alive };
    m.chat.push(msg);
    if (m.chat.length > 80) m.chat.shift();
    this.emit({ type: 'chat', msg }, msg.ghost ? this.players.filter((q) => !q.alive).map((q) => q.id) : null);
    return true;
  }

  private doVote(p: Player, target: number): boolean {
    const m = this.meeting;
    if (this.phase !== 'vote' || !m || !p.alive || p.id in m.votes) return false;
    if (target !== -1 && !this.player(target)?.alive) return false;
    m.votes[p.id] = target;
    this.emit({ type: 'voted', voter: p.id });
    if (this.living().every((q) => q.id in m.votes)) this.finishVoting();
    return true;
  }

  // ---------------------------------------------------------------- meetings

  private startMeeting(caller: Player, reason: 'body' | 'emergency', body: Body | null) {
    this.stats.meetings++;
    this.meeting = {
      caller: caller.id, reason, bodyId: body?.id ?? null, bodyRoom: body?.room ?? null,
      timeLeft: C.MEETING_INTRO_TIME, votes: {}, chat: [], ejected: null, tie: false, number: this.stats.meetings,
    };
    this.phase = 'meetingIntro';
    this.phaseTime = C.MEETING_INTRO_TIME;
    this.bodies = [];
    for (const p of this.players) if (!p.alive) this.knownDead.add(p.id);
    if (this.critical()) this.clearSabotage();
    this.closedDoors.clear();
    this.nav.setClosedRooms([]);
    const living = this.living();
    living.forEach((p, i) => {
      const spot = SPAWNS[Math.round((i * 12) / living.length) % 12];
      p.x = spot.x; p.y = spot.y; p.aim = Math.atan2(BUTTON.y - spot.y, BUTTON.x - spot.x); p.vent = null; p.activeTask = null; p.scanning = 0;
      this.bumpPos(p);
    });
    this.emit({ type: 'meeting', caller: caller.id, reason, bodyId: body?.id ?? null, bodyRoom: body?.room ?? null });
  }

  private finishVoting() {
    const m = this.meeting!;
    const counts = new Map<number, number>();
    for (const t of Object.values(m.votes)) counts.set(t, (counts.get(t) ?? 0) + 1);
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const tie = sorted.length > 1 && sorted[0][1] === sorted[1][1];
    m.tie = tie;
    m.ejected = !sorted.length || tie || sorted[0][0] === -1 ? null : sorted[0][0];
    this.phase = 'result';
    this.phaseTime = C.VOTE_RESULT_TIME;
  }

  private doEject() {
    const m = this.meeting!;
    let role: Role | null = null;
    if (m.ejected !== null) {
      const p = this.player(m.ejected)!;
      p.alive = false;
      p.ejected = true;
      this.knownDead.add(p.id);
      role = p.role;
    }
    this.phase = 'eject';
    this.phaseTime = C.EJECT_TIME;
    const show = this.settings.confirmEjects;
    this.emit({
      type: 'eject', id: m.ejected, tie: m.tie,
      role: show ? role : null,
      remaining: show ? this.living().filter((p) => p.role === 'imp').length : null,
    });
  }

  private resume() {
    this.meeting = null;
    this.phase = 'play';
    this.emergencyCd = this.settings.emergencyCooldown;
    this.sabCd = Math.max(this.sabCd, 12);
    this.doorCd = Math.max(this.doorCd, 10);
    for (const p of this.players) {
      p.killCd = this.settings.killCooldown;
      p.ventCd = 0;
    }
  }

  // ---------------------------------------------------------------- lifecycle

  /** A player leaves for good and is not replaced by a bot. */
  removePlayer(id: number) {
    const p = this.player(id);
    if (!p || p.left) return;
    p.left = true;
    p.alive = false;
    p.ejected = true;
    this.knownDead.add(id);
    if (this.meeting) {
      delete this.meeting.votes[id];
      if (this.phase === 'vote' && this.living().every((q) => q.id in this.meeting!.votes)) this.finishVoting();
    }
    this.checkWin();
  }

  progress(): number {
    let total = 0, done = 0;
    for (const p of this.players) {
      if (p.role !== 'crew' || p.left) continue;
      for (const t of p.tasks) { total += t.steps.length; done += t.step; }
    }
    return total ? done / total : 0;
  }

  private checkWin() {
    if (this.over) return;
    const imps = this.living().filter((p) => p.role === 'imp').length;
    const crew = this.living().filter((p) => p.role === 'crew').length;
    // an ejection is shown before the result screen
    if (this.phase === 'eject' && this.phaseTime > 0) return;
    if (this.hide) {
      if (imps === 0) this.finish('crew', 'left');
      else if (crew === 0) this.finish('imp', 'caught');
    } else if (imps === 0) this.finish('crew', 'ejected');
    else if (imps >= crew) this.finish('imp', 'outnumbered');
    else if (this.progress() >= 1) this.finish('crew', 'tasks');
  }

  private finish(winner: Role, why: string) {
    if (this.over) return;
    const roles: Record<number, Role> = {};
    for (const p of this.players) roles[p.id] = p.role;
    this.over = { winner, why, roles };
    this.phase = 'over';
    this.meeting = null;
    this.sabotage = null;
    this.emit({ type: 'over', winner, why });
  }

  step(dt: number) {
    if (this.over) return;
    this.time += dt;
    for (const p of this.players) {
      p.moving = this.time - (this.lastMove.get(p.id) ?? -9) < 0.18;
      const cap = this.speedOf(p) * 0.7;
      this.moveBudget.set(p.id, Math.min(cap, (this.moveBudget.get(p.id) ?? 0) + this.speedOf(p) * 1.12 * dt));
    }
    switch (this.phase) {
      case 'reveal':
        this.phaseTime -= dt;
        if (this.phaseTime <= 0) this.phase = 'play';
        break;
      case 'play':
        this.stepPlay(dt);
        break;
      case 'meetingIntro':
      case 'discuss':
      case 'vote':
      case 'result':
      case 'eject':
        this.phaseTime -= dt;
        this.meeting!.timeLeft = Math.max(0, this.phaseTime);
        if (this.phaseTime > 0) break;
        if (this.phase === 'meetingIntro') { this.phase = 'discuss'; this.phaseTime = this.settings.discussionTime; }
        else if (this.phase === 'discuss') { this.phase = 'vote'; this.phaseTime = this.settings.votingTime; }
        else if (this.phase === 'vote') this.finishVoting();
        else if (this.phase === 'result') this.doEject();
        else {
          this.checkWin();
          if (!this.over) this.resume();
        }
        break;
    }
  }

  private stepHide(dt: number) {
    if (this.headStart > 0) { this.headStart = Math.max(0, this.headStart - dt); return; }
    this.hideLeft = Math.max(0, this.hideLeft - dt);
    if (!this.finalHunt && this.hideLeft <= C.FINAL_HUNT) {
      this.finalHunt = true;
      this.pingClock = 0;
      // nobody sits out the finale in a vent
      for (const p of this.players) if (p.vent) this.leaveVent(p);
      this.emit({ type: 'final' });
    }
    for (const p of this.players) {
      if (!p.vent) continue;
      const left = (this.ventStay.get(p.id) ?? 0) - dt;
      this.ventStay.set(p.id, left);
      if (left <= 0) this.leaveVent(p);
    }
    if (this.finalHunt) {
      this.pingClock -= dt;
      if (this.pingClock <= 0) {
        this.pingClock = C.PING_EVERY;
        this.pings = this.living().filter((p) => p.role === 'crew').map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
      } else if (this.pingClock < C.PING_EVERY - C.PING_SHOWN) this.pings = [];
    }
    if (this.hideLeft <= 0) this.finish('crew', 'survived');
  }

  private leaveVent(p: Player) {
    const v = vent(p.vent!);
    p.vent = null;
    p.ventCd = 0.8;
    this.bumpPos(p);
    this.emit({ type: 'vent', who: p.id, vent: v.id, enter: false, x: v.x, y: v.y }, this.witnesses(v.x, v.y, [p.id]));
  }

  /** How close the seeker is, as a heartbeat rather than a direction. */
  dangerFor(p: Player): number {
    const s = this.seeker();
    if (!s || !p.alive || p.role !== 'crew' || this.headStart > 0) return 0;
    const d = Math.hypot(s.x - p.x, s.y - p.y);
    return d < 190 ? 3 : d < 330 ? 2 : d < 520 ? 1 : 0;
  }

  private hideViewFor(me: Player): HideView {
    return {
      seeker: this.seeker()?.id ?? -1,
      timeLeft: this.hideLeft,
      total: this.settings.hideTime,
      headStart: this.headStart,
      final: this.finalHunt,
      danger: this.dangerFor(me),
      ventUses: this.ventsLeft(me.id),
      ventLeft: me.vent ? Math.max(0, this.ventStay.get(me.id) ?? 0) : 0,
      pings: me.role === 'imp' ? this.pings : [],
    };
  }

  private stepPlay(dt: number) {
    this.playTime += dt;
    for (const p of this.players) {
      if (p.alive && !p.vent && p.role === 'imp') p.killCd = Math.max(0, p.killCd - dt);
      p.ventCd = Math.max(0, p.ventCd - dt);
      if (p.scanning > 0) p.scanning = Math.max(0, p.scanning - dt);
    }
    this.emergencyCd = Math.max(0, this.emergencyCd - dt);
    this.doorCd = Math.max(0, this.doorCd - dt);
    if (!this.sabotage) this.sabCd = Math.max(0, this.sabCd - dt);
    if (this.hide) { this.stepHide(dt); return; }
    if (this.closedDoors.size) {
      let changed = false;
      for (const [room, t] of this.closedDoors) {
        if (t - dt <= 0) { this.closedDoors.delete(room); changed = true; }
        else this.closedDoors.set(room, t - dt);
      }
      if (changed) this.applyDoors();
    }
    const s = this.sabotage;
    if (s && (s.kind === 'reactor' || s.kind === 'oxygen')) {
      s.timeLeft -= dt;
      if (s.pads) {
        for (const id of Object.keys(s.pads)) {
          const p = this.player(Number(id));
          const f = FIX_STATIONS.find((q) => q.kind === 'reactor' && q.index === s.pads![Number(id)])!;
          if (!p || !p.alive || Math.hypot(p.x - f.x, p.y - f.y) > C.USE_RANGE + 24) delete s.pads[Number(id)];
        }
      }
      if (s.timeLeft <= 0) this.finish('imp', s.kind);
    }
    if (this.settings.matchLimit && this.playTime >= this.settings.matchLimit * 60) this.finish('imp', 'timeout');
  }

  // ---------------------------------------------------------------- views

  /** What one player is allowed to know. This is the only thing sent to clients. */
  viewFor(id: number): View {
    const me = this.player(id)!;
    const meetingLike = this.phase === 'meetingIntro' || this.phase === 'discuss' || this.phase === 'vote' || this.phase === 'result' || this.phase === 'eject';
    const seeAllRoles = this.over !== null;
    const players: PlayerView[] = this.players.map((p) => {
      const visible = meetingLike || this.phase === 'reveal' || this.phase === 'over' || this.canSee(me, p);
      const dead = me.alive ? this.knownDead.has(p.id) : !p.alive;
      return {
        id: p.id, name: p.name, color: p.color, look: p.look, isBot: p.isBot, botControlled: p.botControlled, left: p.left,
        alive: !dead,
        visible,
        x: visible ? Math.round(p.x) : 0,
        y: visible ? Math.round(p.y) : 0,
        moving: visible && p.moving,
        facing: visible ? p.facing : 1,
        aim: visible && this.flashlight ? Math.round(p.aim * 100) / 100 : undefined,
        scanning: visible && p.scanning > 0,
        imp: (seeAllRoles || this.hide || me.role === 'imp') && p.role === 'imp',
        inVent: p.id === me.id && !!p.vent,
      };
    });
    let meeting = this.meeting;
    if (meeting) {
      // votes stay secret until the result is shown
      const votes: Record<number, number> = {};
      const open = this.phase === 'result' || this.phase === 'eject';
      for (const [voter, target] of Object.entries(meeting.votes)) votes[Number(voter)] = open || Number(voter) === id ? target : -2;
      meeting = { ...meeting, votes, chat: me.alive ? meeting.chat.filter((c) => !c.ghost) : meeting.chat };
    }
    const commsDown = this.sabotage?.kind === 'comms';
    return {
      time: this.time,
      flashlight: this.flashlight,
      hide: this.hide ? this.hideViewFor(me) : undefined,
      phase: this.phase,
      you: {
        id: me.id, role: me.role, alive: me.alive, x: me.x, y: me.y, tasks: me.tasks,
        killCd: me.killCd, vent: me.vent, ventCd: me.ventCd, emergencies: me.emergencies,
        emergencyCd: this.emergencyCd, sabCd: this.sabCd, doorCd: this.doorCd,
        vision: this.visionOf(me), speed: this.speedOf(me), posSeq: this.posSeq.get(me.id) ?? 0,
      },
      players,
      bodies: this.held(me) ? [] : this.bodies.filter((b) => this.canSeePoint(me, b.x, b.y)),
      taskProgress: commsDown ? this.frozenProgress : this.progress(),
      commsDown,
      sabotage: this.sabotage,
      closedDoors: [...this.closedDoors.keys()],
      meeting,
      phaseTime: Math.max(0, this.phaseTime),
      over: this.over,
      // counters would give away unseen takedowns, so they stay hidden until the end
      stats: this.over ? this.stats : { kills: 0, meetings: this.stats.meetings, tasksDone: 0 },
      timeLimit: this.settings.matchLimit && !this.hide ? Math.max(0, this.settings.matchLimit * 60 - this.playTime) : null,
    };
  }
}

export { roomAt, DOORS, TILE };
