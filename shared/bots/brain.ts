// Behaviour of one bot while walking around: what it notices and what it does.
// A brain only ever looks at what its own player could see.
import type { Game } from '../game';
import type { GameEvent, Player, TaskInst, Body, SabotageKind } from '../types';
import { BUTTON, DOOR_ROOMS, FIX_STATIONS, ROOMS, STATIONS, VENTS, TILE, placeAt, roomAt, roomCenter, taskType, vent, type Station } from '../map';
import { KILL_RANGES, REPORT_RANGE, USE_RANGE, VENT_RANGE } from '../constants';
import type { Point } from '../nav';
import { inCone, turnBetween } from '../sight';
import { Memory, SKILLS, TRAITS, type Skill, type Trait } from './memory';
import { Social } from './social';
import { fleeBombs, playRole } from './roles';

export type Goal =
  | { g: 'idle'; until: number }
  | { g: 'task'; uid: number; x: number; y: number; until: number }
  | { g: 'fake'; st: Station; until: number }
  | { g: 'walk'; x: number; y: number; why: 'patrol' | 'button' | 'escape' | 'seek' }
  | { g: 'fix'; station: string; until: number }
  | { g: 'follow'; target: number; until: number }
  | { g: 'vent'; vent: string; stage: number; until: number };

export class Brain {
  mem = new Memory();
  social: Social;
  skill: Skill;
  trait: Trait;
  goal: Goal | null = null;
  protected path: Point[] = [];
  protected pathTarget: Point | null = null;
  protected stuckFor = 0;
  private lastPos = { x: 0, y: 0 };
  // how this bot is walking right now
  private sway = 0;
  private swayTo = 0;
  private swayAt = 0;
  private haltUntil = 0;
  private aimed: { id: number; x: number; y: number; until: number } | null = null;
  private seeTimer: number;
  private thinkTimer: number;
  private bodyNoticed = new Map<number, number>();  // body id -> time to react
  private watching = new Map<number, { st: string; t0: number; progress: number }>();
  urgent: { suspect: number; at: number } | null = null;
  visible: Player[] = [];
  protected killAt = 0;
  lastKill: { t: number; room: string; victim: number; x: number; y: number } | null = null;
  private sabTimer = 4;
  private ignoreBodies = new Set<number>();
  private fixChoice: number | null = null;
  wantsButton = false;
  learnedDead = new Set<number>();                  // what a scientist read off the panel
  private huntFrom = 0;
  // the flashlight of 3d matches
  private heading: number | null = null;   // where the body is turned
  private eyes: number | null = null;      // where the light points
  private peek: { turn: number; until: number } | null = null;
  private peekAt = 0;

  constructor(public game: Game, public id: number) {
    this.skill = SKILLS[game.settings.difficulty];
    this.trait = TRAITS[this.me.personality];
    this.social = new Social(this);
    this.seeTimer = game.rng.range(0, 0.2);
    this.thinkTimer = game.rng.range(0, 0.25);
  }

  get me(): Player { return this.game.player(this.id)!; }
  get rng() { return this.game.rng; }
  get isImp() { return this.me.role === 'imp'; }
  partners(): number[] { return this.isImp ? this.game.players.filter((p) => p.role === 'imp' && p.id !== this.id).map((p) => p.id) : []; }
  /** Plays against the others and has to hide it. */
  get hostile() { return this.isImp || this.me.perk === 'wolf'; }
  get killRange() { return KILL_RANGES[this.game.settings.killDistance]; }
  /** Fair game for a hostile bot. */
  prey(p: Player): boolean { return p.id !== this.id && p.id !== this.me.love && (this.isImp ? p.role !== 'imp' : true); }
  /** How much this bot suspects whoever it believes it is looking at. */
  suspicion(p: Player): number { const as = this.game.apparentId(p); return as < 0 || as === this.id ? 0 : this.mem.score(as); }
  protected reaction() { return this.rng.range(this.skill.react[0], this.skill.react[1]); }

  update(dt: number) {
    const g = this.game;
    if (g.phase !== 'play') return;
    const me = this.me;
    this.seeTimer -= dt;
    if (this.seeTimer <= 0) { this.seeTimer += 0.2; if (me.alive) this.perceive(0.2); }
    this.thinkTimer -= dt;
    if (this.thinkTimer <= 0) { this.thinkTimer += 0.25; this.think(); }
    const x = me.x, y = me.y;
    this.act(dt);
    if (g.flashlight) this.gaze(dt, me.x - x, me.y - y);
  }

  // ---------------------------------------------------------------- flashlight

  /** Where this bot's attention is while it stands or walks. */
  private gazeTarget(): Point | null {
    const g = this.game, goal = this.goal;
    if (!goal) return null;
    if (goal.g === 'follow') {
      const t = g.player(goal.target);
      return t && this.visible.includes(t) ? t : null;
    }
    if (goal.g === 'task' && goal.until) {
      const t = this.me.tasks.find((q) => q.uid === goal.uid);
      return t && !t.done ? g.stationFor(t) : null;
    }
    if (goal.g === 'fake' && goal.until) return goal.st;
    if (goal.g === 'fix' && goal.until) return FIX_STATIONS.find((f) => f.id === goal.station) ?? null;
    return null;
  }

  /**
   * Walking bots look where they go, working ones at their console. Every few
   * seconds they glance over a shoulder, like a person with a flashlight would.
   */
  private gaze(dt: number, mx: number, my: number) {
    const me = this.me, now = this.game.time;
    if (!me.alive || me.vent) { this.eyes = this.heading = null; return; }
    if (mx || my) this.heading = Math.atan2(my, mx);
    this.heading ??= me.aim;
    const target = this.gazeTarget();
    if (target && Math.hypot(target.x - me.x, target.y - me.y) > 4) this.heading = Math.atan2(target.y - me.y, target.x - me.x);
    if (this.peek && now >= this.peek.until) this.peek = null;
    if (!this.peek && now >= this.peekAt) {
      let often = me.personality === 'nervous' ? 0.6 : me.personality === 'veteran' ? 0.75 : me.personality === 'quiet' ? 1.3 : 1;
      // a killer on the prowl sweeps the light around all the time
      if (this.isImp && me.killCd <= 0) often = 0.3;
      if (this.peekAt) this.glance(this.rng.range(1.5, 3.1) * (this.rng.chance(0.5) ? 1 : -1), this.rng.range(0.35, 0.75));
      this.peekAt = now + this.rng.range(2.5, 6) * often;
    }
    const want = this.heading + (this.peek?.turn ?? 0);
    const from = this.eyes ?? me.aim;
    const step = 11 * dt;
    this.eyes = from + Math.max(-step, Math.min(step, turnBetween(from, want)));
    me.aim = Math.atan2(Math.sin(this.eyes), Math.cos(this.eyes));
    if (Math.abs(Math.cos(me.aim)) > 0.35) me.facing = Math.cos(me.aim) > 0 ? 1 : -1;
  }

  protected glance(turn: number, seconds: number) { this.peek = { turn, until: this.game.time + seconds }; }

  // ---------------------------------------------------------------- perception

  protected perceive(dt: number) {
    const g = this.game, me = this.me, now = g.time;
    this.mem.logSelf(roomAt(me.x, me.y), now);
    this.visible = g.players.filter((p) => p.id !== me.id && p.alive && !p.left && g.canSee(me, p));
    if (me.love !== null) this.mem.cleared.add(me.love);
    for (const p of this.visible) {
      // behind jammed suits or a borrowed face you only know what you see
      const who = g.apparentId(p);
      if (who < 0 || who === me.id) continue;
      const others = this.visible.filter((q) => q.id !== p.id && Math.hypot(q.x - p.x, q.y - p.y) < 170).map((q) => g.apparentId(q)).filter((q) => q >= 0 && q !== who);
      const dist = Math.hypot(p.x - me.x, p.y - me.y);
      if (dist < 170) others.push(me.id);
      this.mem.see(who, placeAt(p.x, p.y).room, now, p.x, p.y, others);
      if (dist < 190 && !this.hostile) this.mem.together.set(who, Math.min(30, (this.mem.together.get(who) ?? 0) + dt));
      if (this.skill.watchTasks && !this.hostile) this.watchTask(p, who);
    }
    for (const b of g.bodies) {
      if (this.bodyNoticed.has(b.id) || !g.canSeePoint(me, b.x, b.y)) continue;
      this.bodyNoticed.set(b.id, now + this.reaction());
      if (!this.hostile) this.analyseScene(b);
    }
  }

  private watchTask(p: Player, who: number) {
    const g = this.game;
    const st = !p.moving ? STATIONS.find((s) => Math.hypot(s.x - p.x, s.y - p.y) < USE_RANGE) : undefined;
    const w = this.watching.get(who);
    // without a live task bar there is nothing to check it against
    if (g.settings.taskBar !== 'always') return;
    if (st && !w) this.watching.set(who, { st: st.id, t0: g.time, progress: g.progress() });
    else if (!st && w) {
      this.watching.delete(who);
      const dur = g.time - w.t0;
      if (dur < 2.5 || dur > 20 || g.sabotage?.kind === 'comms' || st === undefined && !p.moving) return;
      if (g.progress() <= w.progress + 1e-6) this.mem.add(who, 'fake_task', 0.7, g.time, g.stats.meetings, placeAt(p.x, p.y).room);
      else this.mem.add(who, 'fake_task', -0.25, g.time, g.stats.meetings);
    }
  }

  private analyseScene(b: Body) {
    const g = this.game, now = g.time, m = g.stats.meetings;
    const room = b.room;
    for (const p of g.players) {
      if (p.id === this.id || p.id === b.id || !p.alive) continue;
      const seen = this.mem.lastSeen(p.id);
      if (!seen || now - seen.t1 > 10) continue;
      const near = Math.hypot(seen.x - b.x, seen.y - b.y);
      if (now - seen.t1 < 0.5 && near < 190) this.mem.add(p.id, 'near_body', 2.1, now, m, room);
      else if (seen.room === room || near < 320) this.mem.add(p.id, 'left_room', 1.4, now, m, room);
    }
  }

  onEvent(e: GameEvent): void {
    const g = this.game, me = this.me, m = g.stats.meetings;
    switch (e.type) {
      case 'kill':
        // somebody wearing my face is not me
        if (e.killer === this.id && e.victim !== this.id && g.killerOf.get(e.victim) === this.id) {
          this.lastKill = { t: g.time, room: placeAt(e.x, e.y).room, victim: e.victim, x: e.x, y: e.y };
          this.ignoreBodies.add(e.victim);
          this.planEscape();
        } else if (e.victim !== this.id && me.alive && !this.hostile && e.killer >= 0 && e.killer !== e.victim && e.killer !== this.id) {
          this.mem.add(e.killer, 'kill', 14, g.time, m, placeAt(e.x, e.y).room);
          this.social.witnessed('kill', e.killer, placeAt(e.x, e.y).room, e.victim);
          this.urgent = { suspect: e.killer, at: g.time + this.reaction() };
          this.goal = null;
        }
        break;
      case 'vent':
        if (e.who !== this.id && e.who >= 0 && me.alive && !this.hostile) {
          // with mechanics around, a vent alone proves much less
          this.mem.add(e.who, 'vent', g.settings.roles.mechanic ? 3 : 11, g.time, m, placeAt(e.x, e.y).room);
          this.social.witnessed('vent', e.who, placeAt(e.x, e.y).room);
          this.urgent = { suspect: e.who, at: g.time + this.reaction() };
        }
        break;
      case 'ability':
        // shape shifting, vanishing, biting: things no crew member can do
        if (e.who !== this.id && e.who >= 0 && me.alive && !this.hostile && e.role !== 'sheriff' && (e.on || this.rng.chance(this.skill.care < 0.2 ? 0.75 : this.skill.care < 0.6 ? 0.55 : 0.35))) {
          this.mem.add(e.who, 'powers', 11, g.time, m, placeAt(e.x, e.y).room);
          this.social.witnessed('powers', e.who, placeAt(e.x, e.y).room);
          this.urgent = { suspect: e.who, at: g.time + this.reaction() };
        }
        break;
      case 'intel': {
        const it = e.intel;
        if (it.k === 'sensedEvil' && it.p !== undefined) this.mem.add(it.p, 'sensed', 10, g.time, m);
        else if (it.k === 'sensedGood' && it.p !== undefined) this.mem.cleared.add(it.p);
        else if (it.k === 'snitch' && me.perk === 'snitch' && it.p !== undefined) this.mem.add(it.p, 'sensed', 12, g.time, m);
        else if (it.k === 'clue') this.social.gotClue(!!it.light, !!it.hat);
        break;
      }
      case 'blocked':
        if (e.victim !== this.id) { this.killAt = 0; this.goal = null; this.planEscape(); }
        break;
      case 'alert':
        if (me.alive && !this.hostile) this.goal = { g: 'walk', x: e.x, y: e.y, why: 'seek' };
        break;
      case 'scan':
        if (e.who !== this.id && me.alive) this.mem.cleared.add(e.who);
        break;
      case 'meeting':
        this.goal = null;
        this.path = [];
        this.urgent = null;
        this.wantsButton = false;
        this.watching.clear();
        this.social.begin(e.caller, e.reason, e.bodyId, e.bodyRoom);
        this.bodyNoticed.clear();
        break;
      case 'eject':
        this.social.afterEject(e.id, e.role);
        this.lastKill = null;
        break;
      case 'sabotage':
        this.fixChoice = null;
        if (this.goal?.g !== 'vent') this.goal = null;
        break;
      case 'doors':
        this.pathTarget = null;
        break;
    }
  }

  // ---------------------------------------------------------------- decisions

  protected think() {
    const g = this.game, me = this.me;
    if (me.vent && this.goal?.g !== 'vent') this.goal = { g: 'vent', vent: me.vent, stage: 2, until: g.time + 2 };
    if (!me.alive) {
      if (this.isImp) this.thinkSabotage();
      else if (me.perk === 'angel') playRole(this);
      if (!this.goal) this.chooseRoutine();
      return;
    }
    if (fleeBombs(this) || playRole(this)) return;
    if (this.hostile) this.thinkImpostor();
    else this.thinkCrew();
  }

  private reportIfPossible(): boolean {
    const g = this.game, me = this.me;
    if (me.perk === 'jester') return false;    // a jester likes to be found next to it
    for (const b of g.bodies) {
      const at = this.bodyNoticed.get(b.id);
      if (at === undefined || this.ignoreBodies.has(b.id)) continue;
      if (Math.hypot(b.x - me.x, b.y - me.y) <= REPORT_RANGE && g.time >= at && g.action(this.id, { t: 'report', body: b.id })) return true;
      this.goal = { g: 'walk', x: b.x, y: b.y, why: 'seek' };
      return true;
    }
    return false;
  }

  private thinkCrew() {
    const g = this.game, me = this.me;
    if (this.reportIfPossible()) return;
    const s = g.sabotage;
    if (s && this.wantsFix(s.kind)) { this.pickFix(); return; }
    if (this.goal?.g === 'fix') this.goal = null;

    // call a meeting about something seen with own eyes
    const canButton = me.emergencies > 0 && g.emergencyCd <= 3 && !g.critical();
    if (canButton) {
      if (this.urgent && g.time >= this.urgent.at && g.player(this.urgent.suspect)?.alive) this.wantsButton = true;
      else if (!this.wantsButton && this.rng.chance(0.004 * this.trait.button)) {
        const hot = g.living().find((p) => p.id !== this.id && !g.knownDead.has(p.id) && this.mem.score(p.id) > 3.4);
        if (hot) this.wantsButton = true;
      }
    } else this.wantsButton = false;
    if (this.wantsButton) {
      if (g.canCallEmergency(me)) { g.action(this.id, { t: 'meeting' }); return; }
      if (this.goal?.g !== 'walk' || this.goal.why !== 'button') this.goal = { g: 'walk', x: BUTTON.x, y: BUTTON.y + 100, why: 'button' };
      return;
    }

    // back away when alone with somebody clearly dangerous
    if (this.visible.length === 1 && this.suspicion(this.visible[0]) > 3 && Math.hypot(this.visible[0].x - me.x, this.visible[0].y - me.y) < 190) {
      if (this.goal?.g !== 'walk' || this.goal.why !== 'escape') {
        const threat = this.visible[0];
        const far = [...ROOMS].map((r) => roomCenter(r.id)).sort((a, b) =>
          (Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(a.x - threat.x, a.y - threat.y)) - (Math.hypot(b.x - me.x, b.y - me.y) - Math.hypot(b.x - threat.x, b.y - threat.y)))[0];
        this.goal = { g: 'walk', x: far.x, y: far.y, why: 'escape' };
      }
      return;
    }
    if (!this.goal) this.chooseRoutine();
  }

  private wantsFix(kind: SabotageKind): boolean {
    if (kind === 'reactor' || kind === 'oxygen') return true;
    // not everyone runs for lights or comms
    const helpers = this.game.living().filter((p) => p.role === 'crew' && p.botControlled)
      .sort((a, b) => ((a.id * 7 + this.game.stats.meetings) % 13) - ((b.id * 7 + this.game.stats.meetings) % 13));
    return helpers.slice(0, Math.max(2, Math.ceil(helpers.length / 3))).some((p) => p.id === this.id);
  }

  private pickFix() {
    const g = this.game, me = this.me, s = g.sabotage!;
    let options = FIX_STATIONS.filter((f) => f.kind === s.kind);
    if (s.kind === 'oxygen') options = options.filter((f) => !s.codes![f.index]);
    if (!options.length) return;
    let pick = options[0];
    if (options.length > 1) {
      if (s.kind === 'reactor') {
        const taken = new Set(Object.entries(s.pads ?? {}).filter(([pid]) => Number(pid) !== this.id).map(([, i]) => i));
        const open = options.filter((o) => !taken.has(o.index));
        if (open.length === 1) pick = open[0];
        else pick = options[this.fixChoice ??= me.id % 2];
      } else {
        const d = (f: { x: number; y: number }) => Math.hypot(f.x - me.x, f.y - me.y);
        pick = [...options].sort((a, b) => d(a) - d(b))[this.fixChoice ??= this.rng.chance(0.2) ? 1 : 0] ?? options[0];
      }
    }
    if (this.goal?.g !== 'fix' || this.goal.station !== pick.id) this.goal = { g: 'fix', station: pick.id, until: 0 };
  }

  protected myOpenTasks(): TaskInst[] { return this.me.tasks.filter((t) => !t.done); }

  protected chooseRoutine() {
    const g = this.game, me = this.me;
    const d = (p: Point) => Math.hypot(p.x - me.x, p.y - me.y);

    if (this.hostile && me.alive) {
      // pretend: walk to a plausible task and stand there
      const fakes = STATIONS.filter((s) => s.type !== 'scan' && d(s) > 200);
      fakes.sort((a, b) => d(a) + this.rng.range(0, 1500) - (d(b) + this.rng.range(0, 1500)));
      this.goal = { g: 'fake', st: fakes[this.rng.int(0, 3)], until: 0 };
      return;
    }
    // stick with someone for a while
    const careful = (me.personality === 'nervous' || me.personality === 'friendly' ? 0.22 : me.personality === 'veteran' ? 0.14 : 0.04) + this.game.knownDead.size * 0.07;
    if (me.alive && this.visible.length && this.rng.chance(careful)) {
      const buddy = this.visible.find((p) => p.id === me.love) ?? [...this.visible].sort((a, b) => this.suspicion(a) - this.suspicion(b))[0];
      if (this.suspicion(buddy) < 0.8) { this.goal = { g: 'follow', target: buddy.id, until: g.time + this.rng.range(5, 10) }; return; }
    }
    if (me.alive && this.rng.chance(0.07)) { this.goal = { g: 'idle', until: g.time + this.rng.range(0.4, 1.6) }; return; }

    const tasks = this.myOpenTasks();
    if (tasks.length) {
      const scored = tasks.map((t) => ({ t, v: d(g.stationFor(t)) + this.rng.range(0, 900) })).sort((a, b) => a.v - b.v);
      const t = scored[0].t, st = g.stationFor(t);
      this.goal = { g: 'task', uid: t.uid, x: st.x + this.rng.range(-12, 12), y: st.y + this.rng.range(-12, 12), until: 0 };
      return;
    }
    const room = this.rng.pick(ROOMS), c = roomCenter(room.id);
    this.goal = { g: 'walk', x: c.x + this.rng.range(-60, 60), y: c.y + this.rng.range(-60, 60), why: 'patrol' };
  }

  // ---------------------------------------------------------------- impostor

  /** How many crewmates could plausibly see a kill on `t` right now. */
  private witnessRisk(t: Player): number {
    const g = this.game, now = g.time;
    const dark = g.sabotage?.kind === 'lights';
    const reach = dark ? 130 : 345;
    // by flashlight, somebody who is looking the other way is hardly a witness
    const looking = (x: number, y: number, aim: number) => !g.flashlight || inCone(x, y, aim, t.x, t.y);
    let risk = 0;
    for (const p of g.players) {
      if (p.id === this.id || p.id === t.id || !p.alive || (this.isImp && p.role === 'imp') || p.id === this.me.love) continue;
      if (this.visible.includes(p)) {
        const d = Math.hypot(p.x - t.x, p.y - t.y);
        if (d < reach && g.nav.los(p.x, p.y, t.x, t.y)) risk += looking(p.x, p.y, p.aim) ? 1 : 0.25;
        else if (d < reach + 150) risk += dark || g.flashlight ? 0.05 : 0.3;
      } else {
        const seen = this.mem.lastSeen(p.id);
        if (seen && now - seen.t1 < 3.5 && Math.hypot(seen.x - t.x, seen.y - t.y) < 300) risk += dark ? 0.1 : g.flashlight ? 0.2 : 0.4;
      }
    }
    // in a borrowed or jammed suit, being seen matters much less
    return this.me.disguise !== null || g.camoLeft > 0 ? risk * 0.35 : risk;
  }

  private thinkImpostor() {
    const g = this.game, me = this.me;
    if (me.vent) return;
    this.thinkSabotage();

    // somebody else's body: report it occasionally, otherwise get away
    for (const b of g.bodies) {
      const at = this.bodyNoticed.get(b.id);
      if (at === undefined || g.time < at || this.ignoreBodies.has(b.id) || !g.canSeePoint(me, b.x, b.y)) continue;
      this.ignoreBodies.add(b.id);
      const othersNear = this.visible.some((p) => this.prey(p) && Math.hypot(p.x - b.x, p.y - b.y) < 260);
      if (othersNear && Math.hypot(b.x - me.x, b.y - me.y) <= REPORT_RANGE && this.rng.chance(0.55) && g.action(this.id, { t: 'report', body: b.id })) return;
      this.planEscape();
      return;
    }
    if (this.lastKill && g.time - this.lastKill.t < 6) {
      // bold self report when nobody noticed
      const b = g.bodies.find((q) => q.id === this.lastKill!.victim);
      if (b && me.personality === 'manipulator' && b.room === 'hall' && this.rng.chance(0.012) && g.action(this.id, { t: 'report', body: b.id })) return;
      if (!this.goal) this.chooseRoutine();
      return;
    }

    if (me.killCd > 0) this.huntFrom = 0;
    else if (!this.huntFrom) {
      // no two-second clockwork: wait a little, longer if a partner just struck
      const partnerStruck = g.bodies.some((q) => g.time - q.time < 10);
      // finding anybody takes longer by flashlight, so no dawdling there
      this.huntFrom = g.time + this.rng.range(1, g.flashlight ? 3 : 9) + (partnerStruck ? 10 : 0);
    }
    const justStruck = g.bodies.some((q) => g.time - q.time < 7);
    if (me.killCd <= 0 && g.time >= this.huntFrom && !justStruck) {
      const crewLeft = g.living().filter((p) => this.prey(p)).length;
      const winsNow = this.isImp ? g.living().filter((p) => p.role === 'imp').length >= crewLeft - 1 : crewLeft <= 2;
      let best: Player | null = null, bestV = Infinity;
      for (const t of this.visible) {
        if (!this.prey(t) || t.vent) continue;
        const risk = winsNow ? 0 : this.witnessRisk(t);
        if (risk > this.skill.care) continue;
        // a bounty hunter wants the mark, and the snitch has to go before talking
        const wanted = (me.perk === 'bounty' && me.mark === t.id) || g.snitchWarned.has(t.id);
        const v = Math.hypot(t.x - me.x, t.y - me.y) + risk * 200 - (wanted ? 320 : 0);
        if (v < bestV) { bestV = v; best = t; }
      }
      if (best) {
        if (Math.hypot(best.x - me.x, best.y - me.y) <= this.killRange && g.nav.los(me.x, me.y, best.x, best.y)) {
          if (!this.killAt) {
            this.killAt = g.time + this.reaction() * 0.6;
            // by flashlight a careful killer checks behind first
            if (g.flashlight && g.settings.difficulty !== 'easy') { this.glance(Math.PI, 0.3); this.killAt = Math.max(this.killAt, g.time + 0.5); }
          }
          if (g.time >= this.killAt) {
            this.killAt = 0;
            // a bite shows no body yet, so remember to leave on our own
            if (g.action(this.id, { t: 'kill', target: best.id }) && me.perk === 'vampire') this.planEscape();
          }
        } else this.killAt = 0;
        if (this.goal?.g !== 'follow' || this.goal.target !== best.id) this.goal = { g: 'follow', target: best.id, until: g.time + 6 };
        return;
      }
      this.killAt = 0;
      // nobody suitable in sight: go where someone was last alone
      if (!this.visible.length && (!this.goal || this.goal.g === 'fake' && this.rng.chance(0.08))) {
        const lead = g.living().filter((p) => this.prey(p)).map((p) => this.mem.lastSeen(p.id)).filter((s) => s && s.withIds.size === 0 && g.time - s.t1 < 20);
        if (lead.length) { const s = this.rng.pick(lead)!; this.goal = { g: 'walk', x: s.x, y: s.y, why: 'seek' }; return; }
        const st = this.rng.pick(STATIONS.filter((q) => q.room !== 'atrium'));
        // in the dark, standing around waiting finds nobody
        this.goal = g.flashlight ? { g: 'walk', x: st.x, y: st.y, why: 'seek' } : { g: 'fake', st, until: 0 };
        return;
      }
    } else if (me.killCd < 6 && this.visible.length === 1 && this.prey(this.visible[0]) && this.rng.chance(0.1)) {
      this.goal = { g: 'follow', target: this.visible[0].id, until: g.time + me.killCd };
      return;
    }
    if (!this.goal) this.chooseRoutine();
  }

  planEscape() {
    const g = this.game, me = this.me;
    if (!me.alive) return;
    const d = (p: Point) => Math.hypot(p.x - me.x, p.y - me.y);
    const near = VENTS.filter((v) => d(v) < 300).sort((a, b) => d(a) - d(b))[0];
    if (near && this.isImp && g.settings.vents && this.rng.chance(this.skill.vent)) { this.goal = { g: 'vent', vent: near.id, stage: 0, until: g.time + 6 }; return; }
    const far = STATIONS.filter((s) => d(s) > 450 && s.type !== 'scan').sort((a, b) => d(a) - d(b)).slice(0, 8);
    this.goal = { g: 'fake', st: this.rng.pick(far), until: 0 };
  }

  private thinkSabotage() {
    const g = this.game, me = this.me;
    this.sabTimer -= 0.25;
    if (this.sabTimer > 0) return;
    this.sabTimer = this.rng.range(1.5, 3);
    if (me.alive && g.doorCd <= 0 && !g.critical() && this.rng.chance(this.skill.plan * 0.2)) {
      const room = roomAt(me.x, me.y);
      if (DOOR_ROOMS.includes(room) && this.visible.filter((p) => roomAt(p.x, p.y) === room && p.role === 'crew').length === 1) {
        g.action(this.id, { t: 'doors', room });
      }
    }
    if (g.sabotage || g.sabCd > 0) return;
    // leave sabotage to a human partner now and then
    const recent = this.lastKill && g.time - this.lastKill.t < 7;
    const ready = me.alive && me.killCd < 4;
    let kind: SabotageKind | null = null;
    if (recent && this.rng.chance(this.skill.plan * 0.45)) kind = this.rng.pick(['oxygen', 'reactor', 'comms'] as const);
    else if (ready && this.rng.chance(this.skill.plan * 0.16)) kind = 'lights';
    else if (g.progress() > 0.6 && this.rng.chance(this.skill.plan * 0.14)) kind = this.rng.pick(['comms', 'reactor', 'oxygen'] as const);
    else if (this.rng.chance(0.018)) kind = this.rng.pick(['lights', 'comms', 'reactor', 'oxygen'] as const);
    if (kind) g.action(this.id, { t: 'sabotage', kind });
  }

  // ---------------------------------------------------------------- acting

  protected moveTo(x: number, y: number, dt: number, arrive = 14): boolean {
    const g = this.game, me = this.me;
    const left = Math.hypot(x - me.x, y - me.y);
    if (left <= arrive) return true;
    if (!me.alive) { g.drive(me, x - me.x, y - me.y, dt); return false; }
    if (!this.pathTarget || Math.hypot(this.pathTarget.x - x, this.pathTarget.y - y) > 48 || !this.path.length || this.stuckFor > 0.7) {
      this.path = g.nav.path(me.x, me.y, x, y);
      this.pathTarget = { x, y };
      this.stuckFor = 0;
      if (!this.path.length) return false;
    }
    while (this.path.length > 1 && Math.hypot(this.path[0].x - me.x, this.path[0].y - me.y) < 12) this.path.shift();
    const wp = this.path[0];
    const wd = Math.hypot(wp.x - me.x, wp.y - me.y);
    if (wd < 6) { this.path.shift(); return this.path.length === 0; }
    this.lastPos.x = me.x; this.lastPos.y = me.y;
    if (!this.stride(wp.x - me.x, wp.y - me.y, dt)) return false;
    const moved = Math.hypot(me.x - this.lastPos.x, me.y - this.lastPos.y);
    this.stuckFor = moved < g.speedOf(me) * dt * 0.3 && wd > 14 ? this.stuckFor + dt : 0;
    return false;
  }

  /**
   * One step towards a waypoint, the way a person would take it: a little off the
   * line, not quite at full speed, sometimes stopping short to think. Without this
   * nobody at a keyboard or a thumb stick can keep up. False while standing still.
   */
  private stride(dx: number, dy: number, dt: number): boolean {
    const g = this.game, me = this.me, s = this.skill;
    if (g.time >= this.swayAt) {
      this.swayAt = g.time + this.rng.range(0.5, 1.3);
      this.swayTo = this.rng.range(-s.sway, s.sway);
      if (this.rng.chance(s.halt)) this.haltUntil = g.time + this.rng.range(0.25, 0.7);
    }
    if (g.time < this.haltUntil) return false;
    this.sway += (this.swayTo - this.sway) * Math.min(1, dt * 5);
    const len = Math.hypot(dx, dy);
    // walk straight through doorways and around the last corner
    const off = len > 45 && this.stuckFor === 0 ? this.sway : 0;
    const a = Math.atan2(dy, dx) + off;
    g.drive(me, Math.cos(a) * len, Math.sin(a) * len, dt * s.pace);
    return true;
  }

  /** Where a chaser believes its target is: a moment behind, unless it is close. */
  private sighted(t: Player, keep: number): Point {
    if (Math.hypot(t.x - this.me.x, t.y - this.me.y) < keep + 60) return t;
    if (!this.aimed || this.aimed.id !== t.id || this.game.time >= this.aimed.until) this.aimed = { id: t.id, x: t.x, y: t.y, until: this.game.time + this.skill.slow };
    return this.aimed;
  }

  protected act(dt: number) {
    const g = this.game, me = this.me, goal = this.goal;
    if (!goal) return;
    switch (goal.g) {
      case 'idle':
        if (g.time >= goal.until) this.goal = null;
        break;
      case 'walk':
        if (this.moveTo(goal.x, goal.y, dt, goal.why === 'button' ? 30 : 18) || (this.stuckFor > 0.7 && !this.path.length)) this.goal = null;
        break;
      case 'follow': {
        const t = g.player(goal.target);
        if (!t || !t.alive || g.time > goal.until || t.vent) { this.goal = null; break; }
        const seen = this.mem.lastSeen(t.id);
        if (!seen) { this.goal = null; break; }
        const visible = this.visible.includes(t);
        const keep = (this.hostile || me.perk === 'sheriff') && me.killCd <= 0 ? this.killRange * 0.7 : 85;
        const spot = visible ? this.sighted(t, keep) : seen;
        if (this.moveTo(spot.x, spot.y, dt, keep) && !visible) this.goal = null;
        break;
      }
      case 'task': {
        const t = me.tasks.find((q) => q.uid === goal.uid);
        if (!t || t.done) { this.goal = null; break; }
        if (!goal.until) {
          const st = g.stationFor(t);
          if (this.moveTo(goal.x, goal.y, dt, 16) || Math.hypot(st.x - me.x, st.y - me.y) < 30) {
            if (g.action(this.id, { t: 'taskStart', uid: t.uid })) {
              const type = taskType(t.type);
              goal.until = g.time + type.duration * (type.visual ? 1 : this.rng.range(0.9, 1.6)) + 0.1;
            } else this.goal = null;
          }
        } else if (g.time >= goal.until) {
          g.action(this.id, { t: 'taskDone', uid: t.uid });
          this.goal = null;
        }
        break;
      }
      case 'fake':
        if (!goal.until) {
          if (this.moveTo(goal.st.x, goal.st.y, dt, 24)) goal.until = g.time + this.rng.range(2.5, 7);
        } else if (g.time >= goal.until) this.goal = null;
        break;
      case 'fix': {
        const f = FIX_STATIONS.find((q) => q.id === goal.station)!;
        const s = g.sabotage;
        if (!s || s.kind !== f.kind) { this.goal = null; break; }
        if (!this.moveTo(f.x, f.y, dt, 30)) break;
        if (s.kind === 'reactor') {
          if (s.pads?.[this.id] === undefined) g.action(this.id, { t: 'fix', station: f.id, value: 1 });
          break;
        }
        if (!goal.until) { goal.until = g.time + this.rng.range(0.9, 2.2); break; }
        if (g.time < goal.until) break;
        goal.until = g.time + this.rng.range(0.45, 1.1);
        if (s.kind === 'lights') g.action(this.id, { t: 'fix', station: f.id, value: s.lights!.indexOf(false) });
        else if (s.kind === 'oxygen') { g.action(this.id, { t: 'fix', station: f.id, value: Number(s.code) }); this.goal = null; this.fixChoice = null; }
        else if (s.kind === 'comms') g.action(this.id, { t: 'fix', station: f.id, value: s.comms });
        break;
      }
      case 'vent': {
        const v = vent(goal.vent);
        if (goal.stage === 0) {
          const seenNow = this.visible.some((p) => p.role === 'crew');
          if (g.time > goal.until) { this.goal = null; break; }
          if (this.moveTo(v.x, v.y, dt, VENT_RANGE - 12) && !seenNow && g.action(this.id, { t: 'vent', op: 'enter', vent: v.id })) {
            goal.stage = 1; goal.until = g.time + this.rng.range(0.8, 1.6);
          }
        } else if (!me.vent) this.goal = null;
        else if (g.time >= goal.until) {
          if (goal.stage === 1) {
            const cur = vent(me.vent);
            const crowd = (w: { x: number; y: number }) => g.players.filter((p) => {
              const s = this.mem.lastSeen(p.id);
              return p.alive && p.role === 'crew' && s && g.time - s.t1 < 8 && Math.hypot(s.x - w.x, s.y - w.y) < 8 * TILE;
            }).length;
            const next = VENTS.filter((w) => w.net === cur.net && w.id !== cur.id).sort((a, b) => crowd(a) - crowd(b) + this.rng.range(-0.5, 0.5))[0];
            if (next) g.action(this.id, { t: 'vent', op: 'move', vent: next.id });
            goal.stage = 2; goal.until = g.time + this.rng.range(0.9, 2);
          } else {
            const clear = !g.players.some((p) => p.alive && p.role === 'crew' && g.canSeePoint(me, p.x, p.y));
            if (clear || g.time > goal.until + 6) {
              if (g.action(this.id, { t: 'vent', op: 'exit' })) this.goal = null;
            }
          }
        }
        break;
      }
    }
  }
}
