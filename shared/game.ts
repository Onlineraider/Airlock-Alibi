// Authoritative match simulation. Runs in the browser (singleplayer) and in the
// Durable Object (multiplayer). Every change goes through action() so humans and
// bots are bound by exactly the same rules.
import { CONE_HALF, CONE_SLACK, inCone } from './sight';
import type { Action, Body, ChatMsg, GameEvent, HideView, Lang, MeetingState, Phase, Player, PlayerSpec, PlayerView, Role, SabotageKind, SabotageState, Settings, TaskInst, View, Winner } from './types';
import * as C from './constants';
import { Nav } from './nav';
import { BUTTON, DOORS, DOOR_ROOMS, FIX_STATIONS, SPAWNS, STATIONS, TASK_TYPES, TILE, VENTS, WORLD_H, WORLD_W, roomAt, placeAt, station, taskType, vent } from './map';
import { Rng } from './rng';
import { afterDeath, assignPerks, block, findClue, hasZap, invisible, isCrew, protectedNow, showAbility, snitchProgress, stepRoles, useAbility } from './abilities';
import { roleDef } from './roles';
import { HideState, assignHideRoles, crated, useHideAbility } from './hideroles';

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
  /** What the hide and seek roles are up to. */
  readonly roles: HideState | null = null;
  // special roles
  camoLeft = 0;
  bombs: { x: number; y: number; left: number; owner: number }[] = [];
  alerts: { x: number; y: number; left: number }[] = [];
  angelSlots = 0;
  wishAngel: number | null = null;
  killerOf = new Map<number, number>();   // body id -> who did it
  snitchWarned = new Set<number>();
  snitchDone = new Set<number>();
  private baits: { killer: number; body: number; in: number }[] = [];
  private pending: { winner: 'jester' | 'hangman'; id: number } | null = null;
  private shownProgress = 0;

  constructor(cfg: GameConfig) {
    this.settings = cfg.settings;
    this.lang = cfg.lang;
    this.rng = new Rng(cfg.seed);
    this.emergencyCd = cfg.settings.emergencyCooldown;
    this.hide = cfg.settings.mode === 'hide';
    const specs = cfg.players;
    const impCount = this.hide ? 1 : Math.max(1, Math.min(cfg.settings.impostors, C.maxImpostorsFor(specs.length)));
    const roles = this.assignRoles(specs, impCount);
    const spawnOrder = this.rng.shuffle(spawnRing(Math.max(specs.length, 4)));
    const common = this.rng.shuffle(TASK_TYPES.filter((t) => !t.long)).slice(0, cfg.settings.commonTasks).map((t) => t.id);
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
      tasks: this.rollTasks(common),
      killCd: Math.min(20, cfg.settings.killCooldown),
      vent: null,
      ventCd: 0,
      emergencies: cfg.settings.emergencyMeetings,
      activeTask: null,
      scanning: 0,
      perk: null,
      love: null,
      abilityCd: 0,
      abilityLeft: 0,
      charges: 0,
      mark: null,
      disguise: null,
      shield: null,
      guard: 0,
      gagged: false,
      bitten: 0,
      biter: -1,
      intel: [],
    }));
    if (!this.hide) assignPerks(this, specs);
    if (this.hide) {
      this.hideLeft = cfg.settings.hideTime;
      this.headStart = cfg.settings.headStart;
      for (const q of this.players) {
        this.ventUses.set(q.id, q.role === 'crew' ? cfg.settings.hideVents : 0);
        q.killCd = 0;
        q.emergencies = 0;
        if (q.role === 'imp') q.tasks = [];
      }
      this.roles = new HideState();
      assignHideRoles(this, specs);
      const hiders = this.players.filter((q) => q.role === 'crew');
      this.catchPause = cfg.settings.catchCooldown || C.catchCooldown(hiders.length);
      const steps = hiders.reduce((a, q) => a + q.tasks.reduce((b, t) => b + t.steps.length, 0), 0);
      this.taskCut = cfg.settings.taskCut * Math.min(C.TASK_CUT_MAX, (cfg.settings.hideTime * C.TASK_CUT_SHARE) / Math.max(1, steps));
    }
  }

  seeker(): Player | undefined { return this.hide ? this.players.find((p) => p.role === 'imp') : undefined; }
  /** The seeker has to stand still and sees nothing: while the others run off, or dazed. */
  held(p: Player): boolean { return this.hide && p.role === 'imp' && (this.headStart > 0 || (this.roles?.daze ?? 0) > 0); }
  /** Seconds somebody cannot walk: trapped, dazed, or just settling into a crate. */
  rootedFor(p: Player): number {
    const r = this.roles;
    if (!r || !p.alive) return 0;
    const settling = crated(p) ? Math.max(0, p.abilityLeft - (roleDef('crate').duration! - 0.5)) : 0;
    return Math.max(p.role === 'imp' ? r.daze : r.stuck.get(p.id) ?? 0, settling);
  }
  /** Movement the client sent before it heard about this no longer counts. */
  freeze(p: Player) { this.bumpPos(p); }
  ventsLeft(id: number): number { return this.ventUses.get(id) ?? 0; }

  private assignRoles(specs: PlayerSpec[], impCount: number): Map<number, Role> {
    const roles = new Map<number, Role>();
    // a wished special role implies the side it belongs to
    const pref = (s: PlayerSpec) => {
      const team = s.wish ? roleDef(s.wish).team : null;
      if (!team || team === 'extra' || (team === 'hider' || team === 'seeker') !== this.hide) return s.rolePref;
      return team === 'imp' || team === 'seeker' ? 'imp' : 'crew';
    };
    const wantImp = this.rng.shuffle(specs.filter((s) => pref(s) === 'imp'));
    const open = this.rng.shuffle(specs.filter((s) => pref(s) !== 'imp' && pref(s) !== 'crew'));
    const wantCrew = this.rng.shuffle(specs.filter((s) => pref(s) === 'crew'));
    const order = [...wantImp, ...open, ...wantCrew];
    order.forEach((s, i) => roles.set(s.id, i < impCount ? 'imp' : 'crew'));
    return roles;
  }

  private rollTasks(common: string[]): TaskInst[] {
    const short = this.rng.shuffle(TASK_TYPES.filter((t) => !t.long && !common.includes(t.id)));
    const long = this.rng.shuffle(TASK_TYPES.filter((t) => t.long));
    const chosen = this.rng.shuffle([...common.map((id) => taskType(id)), ...long.slice(0, this.settings.longTasks), ...short.slice(0, this.settings.shortTasks)]);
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
  emit(e: GameEvent, to: number[] | null = null) { for (const l of this.listeners) l(e, to); }

  player(id: number): Player | undefined { return this.players.find((p) => p.id === id); }
  living(): Player[] { return this.players.filter((p) => p.alive); }

  speedOf(p: Player): number {
    const seeking = this.hide && p.role === 'imp' ? this.settings.seekerSpeed * (this.finalHunt ? this.settings.finalSpeed : 1) : 1;
    const sprint = p.perk === 'sprinter' && p.abilityLeft > 0 ? C.SPRINT_SPEED : 1;
    const hidden = this.roles?.speedFactor(p) ?? 1;
    return C.BASE_SPEED * this.settings.playerSpeed * seeking * sprint * hidden * (p.alive ? 1 : 1.25);
  }

  visionOf(p: Player): number {
    if (!p.alive) return 2000;
    const { crewVision, impVision } = this.settings;
    if (this.hide) return p.role === 'imp' ? C.SEEKER_VISION * impVision : C.HIDER_VISION * crewVision;
    if (p.role === 'imp' || p.perk === 'wolf') return C.VISION_IMP * impVision;
    const lamp = p.perk === 'lighter';
    if (this.sabotage?.kind === 'lights') return (lamp ? C.VISION_LIGHTS_OUT * 2.1 : C.VISION_LIGHTS_OUT) * crewVision;
    return C.VISION_CREW * (lamp ? 1.35 : 1) * crewVision;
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
    // a vanished phantom is only there for the other saboteurs and the departed
    if (viewer.alive && viewer.role !== 'imp' && invisible(target)) return false;
    // nobody alive sees through a crate
    if (viewer.alive && crated(target)) return false;
    return this.canSeePoint(viewer, target.x, target.y);
  }

  /** Who this player looks like right now: -1 for nobody in particular. */
  apparentId(p: Player): number { return this.camoLeft > 0 ? -1 : p.disguise ?? p.id; }

  witnesses(x: number, y: number, extra: number[] = []): number[] {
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
    if (this.phase !== 'play' || p.vent || p.scanning > 0 || this.held(p) || this.rootedFor(p) > 0) return;
    const len = Math.hypot(dx, dy);
    if (len < 0.001) return;
    if (crated(p)) this.roles!.end(this, p);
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
    if (this.phase !== 'play' || p.vent || this.held(p) || this.rootedFor(p) > 0) return false;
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
    // a crate that walks is no crate
    if (crated(p) && dist > 1.5) this.roles!.end(this, p);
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
      case 'ability': return this.hide ? useHideAbility(this, p) : useAbility(this, p, a.target);
      default: return false;
    }
  }

  private doKill(p: Player, targetId: number): boolean {
    const t = this.player(targetId);
    if (this.phase !== 'play' || !p.alive || !hasZap(p) || p.vent || p.killCd > 0 || invisible(p) || this.held(p)) return false;
    // A person aims at where the other was a moment ago, and both may be running: allow for that.
    const slack = p.botControlled ? 8 : 40;
    const inReach = (q: { x: number; y: number }) => Math.hypot(q.x - p.x, q.y - p.y) <= C.KILL_RANGES[this.settings.killDistance] + slack && this.nav.los(p.x, p.y, q.x, q.y);
    const cooldown = this.hide ? this.catchPause : this.settings.killCooldown;
    const double = p.role === 'imp' ? this.roles?.decoys.find((q) => q.id === targetId) : undefined;
    if (double) {
      if (!inReach(double)) return false;
      this.roles!.catchDecoy(this, p, double.id);
      p.killCd = cooldown * 0.7;
      return true;
    }
    if (!t || t === p || !t.alive || (p.role === 'imp' && t.role === 'imp') || t.vent || invisible(t) || crated(t) || !inReach(t)) return false;
    if (this.hide && t.perk === 'ninelives' && t.charges > 0 && !this.finalHunt) {
      this.roles!.slip(this, p, t);
      p.killCd = 1.2;     // the chase is on at once
      return true;
    }
    if (protectedNow(t)) {
      p.killCd = cooldown / 2;
      block(this, p, t);
      return true;
    }
    // a sheriff who hits one of the crew pays for it
    if (p.perk === 'sheriff' && isCrew(t)) {
      showAbility(this, p, 'sheriff', true);
      this.emit({ type: 'intel', intel: { k: 'misfire', p: t.id, at: this.time } }, [p.id]);
      this.die(p, null, 'misfire');
      return true;
    }
    if (p.perk === 'vampire') {
      showAbility(this, p, 'vampire', true);
      t.bitten = roleDef('vampire').duration!;
      t.biter = p.id;
      p.killCd = cooldown;
      return true;
    }
    p.killCd = p.perk === 'bounty' ? (p.mark === t.id ? Math.min(10, cooldown * 0.35) : cooldown * 1.6) : cooldown;
    p.x = t.x; p.y = t.y;
    this.bumpPos(p);
    this.die(t, p, 'kill');
    return true;
  }

  /** Take somebody out of the round. */
  die(t: Player, killer: Player | null, cause: 'kill' | 'bite' | 'bomb' | 'heart' | 'misfire') {
    if (!t.alive) return;
    const seen = this.witnesses(t.x, t.y, killer && cause === 'kill' ? [killer.id, t.id] : [t.id]);
    t.alive = false;
    t.activeTask = null;
    t.scanning = 0;
    t.vent = null;
    if (this.phase === 'play') {
      this.bodies.push({ id: t.id, x: t.x, y: t.y, room: placeAt(t.x, t.y).room, time: this.time, color: t.color, look: t.look });
      if (killer) this.killerOf.set(t.id, killer.id);
    }
    if (cause !== 'heart' && cause !== 'misfire') this.stats.kills++;
    // whoever only watches sees the face the culprit was wearing
    const at = { victim: t.id, x: t.x, y: t.y };
    if (cause === 'kill' && killer) {
      const shown = this.apparentId(killer);
      this.emit({ type: 'kill', killer: killer.id, ...at }, [killer.id]);
      this.emit({ type: 'kill', killer: shown, ...at }, seen.filter((id) => id !== killer.id));
    } else this.emit({ type: 'kill', killer: cause === 'heart' ? t.id : -1, ...at }, seen);
    if (this.hide) {
      this.knownDead.add(t.id);
      this.emit({ type: 'caught', victim: t.id, left: this.living().filter((q) => q.role === 'crew').length });
    }
    if (t.perk === 'siren') {
      this.alerts.push({ x: t.x, y: t.y, left: 8 });
      this.emit({ type: 'alert', x: t.x, y: t.y });
    }
    if (t.perk === 'bait' && killer && cause === 'kill') this.baits.push({ killer: killer.id, body: t.id, in: 0.8 });
    afterDeath(this, t, cause);
    this.checkWin();
  }

  private doReport(p: Player, bodyId: number): boolean {
    if (this.phase !== 'play' || this.hide || !p.alive || p.vent) return false;
    const b = this.bodies.find((q) => q.id === bodyId);
    if (!b || Math.hypot(b.x - p.x, b.y - p.y) > C.REPORT_RANGE + 8 || !this.nav.los(p.x, p.y, b.x, b.y)) return false;
    if (p.perk === 'detective') findClue(this, p, b.id);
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
    } else if (p.perk === 'mechanic') {
      if (op === 'enter' && p.abilityCd > 0) return false;
    } else if (p.role !== 'imp' || !this.settings.vents) return false;
    if (op === 'enter') {
      const v = VENTS.find((q) => q.id === ventId);
      if (p.vent || !v || Math.hypot(v.x - p.x, v.y - p.y) > C.VENT_RANGE + 8) return false;
      const seen = this.witnesses(v.x, v.y, [p.id]);
      p.vent = v.id; p.x = v.x; p.y = v.y; p.ventCd = 0.6; p.activeTask = null; p.scanning = 0;
      if (this.hide) { this.ventUses.set(p.id, this.ventsLeft(p.id) - 1); this.ventStay.set(p.id, this.settings.hideVentTime); }
      if (p.perk === 'mechanic') p.abilityLeft = roleDef('mechanic').duration!;
      this.bumpPos(p);
      this.emitVent(p, v.id, true, v.x, v.y, seen);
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
    this.leaveVent(p);
    if (p.perk === 'mechanic') { p.abilityLeft = 0; p.abilityCd = roleDef('mechanic').cooldown! * this.settings.abilityCooldown; }
    return true;
  }

  private doSabotage(p: Player, kind: SabotageKind): boolean {
    if (this.phase !== 'play' || this.hide || !this.settings.sabotage || p.role !== 'imp' || this.sabotage || this.sabCd > 0) return false;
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
    if (this.phase !== 'play' || this.hide || !this.settings.sabotage || p.role !== 'imp' || this.doorCd > 0 || !DOOR_ROOMS.includes(room) || this.critical()) return false;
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
    if (taskType(t.type).visual && this.settings.visualTasks && p.alive && isCrew(p)) {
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
      snitchProgress(this, p);
    } else {
      this.emit({ type: 'taskStep', uid }, [p.id]);
    }
    if (this.hide && !this.finalHunt) {
      // ghosts can still help, at half value; the final hunt always happens
      const worth = (p.alive ? this.taskCut : this.taskCut / 2) * (p.perk === 'clockmaker' ? 2 : 1);
      const cut = Math.min(worth, Math.max(0, this.hideLeft - this.finalLength()));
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
    if (p.gagged && p.alive) return false;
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
    // a bite does not wait for the meeting to be over
    for (const p of this.players) if (p.alive && p.bitten > 0) this.die(p, this.player(p.biter) ?? null, 'bite');
    if (this.over) return;
    this.endEffects();
    this.shownProgress = this.progress();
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
    const ring = spawnRing(living.length);
    living.forEach((p, i) => {
      const spot = ring[i];
      p.x = spot.x; p.y = spot.y; p.aim = Math.atan2(BUTTON.y - spot.y, BUTTON.x - spot.x); p.vent = null; p.activeTask = null; p.scanning = 0;
      this.bumpPos(p);
    });
    this.emit({ type: 'meeting', caller: caller.id, reason, bodyId: body?.id ?? null, bodyRoom: body?.room ?? null });
  }

  /** Disguises, bombs and other passing things end when everybody is called in. */
  private endEffects() {
    this.camoLeft = 0;
    this.bombs = [];
    this.alerts = [];
    this.baits = [];
    for (const p of this.players) {
      p.disguise = null;
      p.guard = 0;
      p.abilityLeft = 0;
      if (p.perk === 'tracker') p.mark = null;
      if (p.perk === 'gagger' && p.mark !== null) {
        const target = this.player(p.mark);
        if (target?.alive) target.gagged = true;
        p.mark = null;
      }
    }
  }

  private finishVoting() {
    const m = this.meeting!;
    const counts = new Map<number, number>();
    const heavy: number[] = [];
    for (const [voter, t] of Object.entries(m.votes)) {
      const double = this.player(Number(voter))?.perk === 'mayor';
      if (double) heavy.push(Number(voter));
      counts.set(t, (counts.get(t) ?? 0) + (double ? 2 : 1));
    }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const tie = sorted.length > 1 && sorted[0][1] === sorted[1][1];
    m.tie = tie;
    m.ejected = !sorted.length || tie || sorted[0][0] === -1 ? null : sorted[0][0];
    m.tally = Object.fromEntries(counts);
    m.heavy = heavy;
    this.phase = 'result';
    this.phaseTime = C.VOTE_RESULT_TIME;
  }

  private doEject() {
    const m = this.meeting!;
    const out = m.ejected === null ? undefined : this.player(m.ejected);
    this.phase = 'eject';
    this.phaseTime = C.EJECT_TIME;
    if (out) {
      out.alive = false;
      out.ejected = true;
      this.knownDead.add(out.id);
      const hangman = this.players.find((q) => q.alive && q.perk === 'hangman' && q.mark === out.id);
      if (out.perk === 'jester') this.pending = { winner: 'jester', id: out.id };
      else if (hangman) this.pending = { winner: 'hangman', id: hangman.id };
      const before = this.living();
      afterDeath(this, out, 'eject');
      // whoever followed them out of the airlock is news to everybody
      for (const p of before) if (!p.alive) this.knownDead.add(p.id);
    }
    const show = this.settings.confirmEjects;
    this.emit({
      type: 'eject', id: m.ejected, tie: m.tie,
      role: show && out ? out.role : null,
      perk: show && out ? out.perk : null,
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
      p.gagged = false;
      p.abilityCd = p.perk ? (roleDef(p.perk).cooldown ?? 0) * this.settings.abilityCooldown * 0.6 : 0;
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
    afterDeath(this, p, 'left');
    if (this.meeting) {
      delete this.meeting.votes[id];
      if (this.phase === 'vote' && this.living().every((q) => q.id in this.meeting!.votes)) this.finishVoting();
    }
    this.checkWin();
  }

  progress(): number {
    let total = 0, done = 0;
    for (const p of this.players) {
      if (!isCrew(p) || p.left) continue;
      for (const t of p.tasks) { total += t.steps.length; done += t.step; }
    }
    return total ? done / total : 0;
  }

  private checkWin() {
    if (this.over) return;
    // an ejection is shown before the result screen
    if (this.phase === 'eject' && this.phaseTime > 0) return;
    const alive = this.living();
    const imps = alive.filter((p) => p.role === 'imp').length;
    if (this.hide) {
      if (imps === 0) this.finish('crew', 'left');
      else if (alive.length === imps) this.finish('imp', 'caught');
      return;
    }
    if (this.pending) { this.finish(this.pending.winner, this.pending.winner, [this.pending.id]); return; }
    const wolves = alive.filter((p) => p.perk === 'wolf').length;
    const pair = alive.find((p) => p.love !== null && this.player(p.love)?.alive);
    if (pair && alive.length <= 3) this.finish('lovers', 'lovers', [pair.id, pair.love!]);
    else if (!imps && !wolves) this.finish('crew', 'ejected');
    else if (!wolves && imps >= alive.length - imps) this.finish('imp', 'outnumbered');
    else if (wolves && !imps && alive.length <= 2) this.finish('wolf', 'wolf');
    else if (this.players.some((p) => isCrew(p) && p.tasks.length) && this.progress() >= 1) this.finish('crew', 'tasks');
  }

  private finish(winner: Winner, why: string, who?: number[]) {
    if (this.over) return;
    const roles: Record<number, Role> = {};
    for (const p of this.players) roles[p.id] = p.role;
    const wins = (p: Player) => {
      if (p.left) return false;
      // a survivor who made it wins along with anybody but a jester
      if (p.perk === 'survivor' && p.alive && winner !== 'jester') return true;
      if (who) return who.includes(p.id);
      if (winner === 'crew') return isCrew(p);
      if (winner === 'imp') return p.role === 'imp';
      return winner === 'wolf' && p.perk === 'wolf';
    };
    this.over = {
      winner, why, roles,
      perks: Object.fromEntries(this.players.map((p) => [p.id, p.perk])),
      winners: this.players.filter(wins).map((p) => p.id),
    };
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
    this.roles!.step(this, dt);
    if (this.headStart > 0) { this.headStart = Math.max(0, this.headStart - dt); return; }
    this.hideLeft = Math.max(0, this.hideLeft - dt);
    if (!this.finalHunt && this.hideLeft <= this.finalLength()) {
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
    const every = this.settings.pingEvery;
    if (this.finalHunt && every) {
      this.pingClock -= dt;
      if (this.pingClock <= 0) {
        this.pingClock = every;
        this.pings = this.living().filter((p) => p.role === 'crew').map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
      } else if (this.pingClock < every - C.PING_SHOWN) this.pings = [];
    }
    if (this.hideLeft <= 0) this.finish('crew', 'survived');
  }

  /** Short rounds get a shorter finale, so there is always a hunt before it. */
  private finalLength(): number { return Math.min(this.settings.finalHunt, this.settings.hideTime - 30); }

  private emitVent(p: Player, id: string, enter: boolean, x: number, y: number, seen: number[]) {
    const shown = this.apparentId(p);
    this.emit({ type: 'vent', who: p.id, vent: id, enter, x, y }, [p.id]);
    this.emit({ type: 'vent', who: shown, vent: id, enter, x, y }, seen.filter((q) => q !== p.id));
  }

  leaveVent(p: Player) {
    const v = vent(p.vent!);
    p.vent = null;
    p.ventCd = 0.8;
    this.bumpPos(p);
    this.emitVent(p, v.id, false, v.x, v.y, this.witnesses(v.x, v.y, [p.id]));
  }

  /** How close the seeker is, 0..1, without saying where. */
  dangerFor(p: Player): number {
    const s = this.seeker();
    if (!s || !p.alive || p.role !== 'crew' || this.headStart > 0 || !this.settings.dangerMeter || invisible(s)) return 0;
    const d = Math.hypot(s.x - p.x, s.y - p.y);
    return Math.max(0, Math.min(1, (C.DANGER_FAR - d) / (C.DANGER_FAR - C.DANGER_NEAR)));
  }

  private hideViewFor(me: Player): HideView {
    return {
      seeker: this.seeker()?.id ?? -1,
      timeLeft: this.hideLeft,
      total: this.settings.hideTime,
      headStart: this.headStart,
      final: this.finalHunt,
      danger: Math.round(this.dangerFor(me) * 100) / 100,
      meter: this.settings.dangerMeter,
      ventUses: this.ventsLeft(me.id),
      ventLeft: me.vent ? Math.max(0, this.ventStay.get(me.id) ?? 0) : 0,
      pings: me.role === 'imp' ? [...this.pings, ...this.roles!.echoes] : [],
      seekerRole: this.seeker()?.perk ?? null,
      rooted: this.rootedFor(me),
      dazed: me.role === 'imp' ? this.roles!.daze : 0,
      stuck: this.roles!.stuck.get(me.id) ?? 0,
      slowed: me.role === 'imp' && this.roles!.slow > 0,
      sonar: this.roles!.echoIn,
      crates: this.players.filter((p) => crated(p) && (p === me || this.canSeePoint(me, p.x, p.y)) && !this.held(me)).map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), own: p === me })),
      traps: this.roles!.trapsFor(this, me),
      tracks: me.perk === 'hound' && me.abilityLeft > 0 ? this.roles!.tracks.map((q) => ({ x: q.x, y: q.y, age: Math.min(1, (this.time - q.t) / C.TRACK_TIME) })) : [],
      noises: me.role === 'imp' ? this.roles!.noises.map((n) => ({ x: n.x, y: n.y })) : [],
    };
  }

  private stepPlay(dt: number) {
    this.playTime += dt;
    for (const p of this.players) {
      if (p.alive && !p.vent && hasZap(p)) p.killCd = Math.max(0, p.killCd - dt);
      p.ventCd = Math.max(0, p.ventCd - dt);
      if (p.scanning > 0) p.scanning = Math.max(0, p.scanning - dt);
    }
    this.emergencyCd = Math.max(0, this.emergencyCd - dt);
    this.doorCd = Math.max(0, this.doorCd - dt);
    if (!this.sabotage) this.sabCd = Math.max(0, this.sabCd - dt);
    if (this.hide) { this.stepHide(dt); return; }
    stepRoles(this, dt);
    for (const b of [...this.baits]) {
      if ((b.in -= dt) > 0 || this.phase !== 'play') continue;
      this.baits.splice(this.baits.indexOf(b), 1);
      const killer = this.player(b.killer);
      const body = this.bodies.find((q) => q.id === b.body);
      if (killer?.alive && body) this.startMeeting(killer, 'body', body);
    }
    if (this.phase !== 'play') return;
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
    if (this.settings.matchLimit && this.playTime >= this.settings.matchLimit * 60) {
      this.finish(this.living().some((p) => p.role === 'imp') ? 'imp' : 'wolf', 'timeout');
    }
  }

  // ---------------------------------------------------------------- views

  /** What one player is allowed to know. This is the only thing sent to clients. */
  viewFor(id: number): View {
    const me = this.player(id)!;
    const meetingLike = this.phase === 'meetingIntro' || this.phase === 'discuss' || this.phase === 'vote' || this.phase === 'result' || this.phase === 'eject';
    const seeAllRoles = this.over !== null;
    const masked = !meetingLike && this.phase !== 'over';
    const revealed = me.perk === 'snitch' && this.snitchDone.has(me.id);
    const players: PlayerView[] = this.players.map((p) => {
      const visible = meetingLike || this.phase === 'reveal' || this.phase === 'over' || this.canSee(me, p);
      const dead = me.alive ? this.knownDead.has(p.id) : !p.alive;
      // jammed suits and borrowed faces are all a client gets to see
      const as = masked && p.disguise !== null ? this.player(p.disguise)! : p;
      const camo = masked && this.camoLeft > 0;
      return {
        id: p.id, name: camo ? '???' : as.name, color: camo ? C.CAMO_COLOR : as.color, look: camo ? 0 : as.look,
        isBot: p.isBot, botControlled: p.botControlled, left: p.left,
        alive: !dead,
        visible,
        x: visible ? Math.round(p.x) : 0,
        y: visible ? Math.round(p.y) : 0,
        moving: visible && p.moving,
        facing: visible ? p.facing : 1,
        aim: visible && this.flashlight ? Math.round(p.aim * 100) / 100 : undefined,
        scanning: visible && p.scanning > 0,
        imp: (seeAllRoles || this.hide || me.role === 'imp' || revealed) && p.role === 'imp',
        inVent: p.id === me.id && !!p.vent,
        tag: this.tagFor(me, p, meetingLike),
        faded: visible && invisible(p) ? true : undefined,
      };
    });
    let meeting = this.meeting;
    if (meeting) {
      // votes stay secret until the result is shown, and longer if the host says so
      const open = this.phase === 'result' || this.phase === 'eject';
      const anon = this.settings.anonymousVotes;
      const votes: Record<number, number> = {};
      for (const [voter, target] of Object.entries(meeting.votes)) votes[Number(voter)] = (open && !anon) || Number(voter) === id ? target : -2;
      meeting = {
        ...meeting, votes, chat: me.alive ? meeting.chat.filter((c) => !c.ghost) : meeting.chat,
        tally: open && anon ? meeting.tally : undefined, heavy: open && !anon ? meeting.heavy : undefined,
      };
    }
    const commsDown = this.sabotage?.kind === 'comms';
    const bar = this.settings.taskBar;
    const tracked = me.perk === 'tracker' && me.abilityLeft > 0 && me.mark !== null ? this.player(me.mark) : undefined;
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
        perk: me.perk, love: me.love, abilityCd: me.abilityCd, abilityLeft: me.abilityLeft, charges: me.charges,
        mark: me.mark, disguise: me.disguise, gagged: me.gagged, intel: me.intel,
        killRange: C.KILL_RANGES[this.settings.killDistance],
        track: tracked?.alive ? { id: tracked.id, x: Math.round(tracked.x), y: Math.round(tracked.y) } : null,
        vitals: me.perk === 'scientist' && me.abilityLeft > 0 ? Object.fromEntries(this.players.map((p) => [p.id, p.alive])) : null,
      },
      bombs: this.bombs.filter((b) => me.role === 'imp' || this.canSeePoint(me, b.x, b.y)).map((b) => ({ x: Math.round(b.x), y: Math.round(b.y), left: b.left })),
      alerts: this.alerts,
      camo: this.camoLeft > 0,
      players: this.roles && this.phase === 'play' ? [...players, ...this.roles.decoyViews(this, me)] : players,
      bodies: this.held(me) ? [] : this.bodies.filter((b) => this.canSeePoint(me, b.x, b.y)),
      taskProgress: bar === 'never' && !this.over ? -1 : commsDown ? this.frozenProgress : bar === 'meetings' && !this.over ? this.shownProgress : this.progress(),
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

  private tagFor(me: Player, p: Player, meeting: boolean): PlayerView['tag'] {
    if (meeting && p.gagged && p.alive) return 'gag';
    if (p === me) return undefined;
    if (me.love === p.id) return 'love';
    if ((me.perk === 'hangman' || me.perk === 'bounty') && me.mark === p.id) return 'target';
    if (me.perk === 'medic' && p.shield === me.id) return 'shield';
    if (me.role === 'imp' && this.snitchWarned.has(p.id)) return 'snitch';
    if ((me.perk === 'tracker' || me.perk === 'gagger') && me.mark === p.id) return 'mark';
    return undefined;
  }
}

/** n places spread evenly around the meeting table. */
const spawnRing = (n: number) => Array.from({ length: n }, (_, i) => SPAWNS[Math.floor((i * SPAWNS.length) / n) % SPAWNS.length]);

export { roomAt, DOORS, TILE };
