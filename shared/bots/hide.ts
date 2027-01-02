// Bots in hide and seek. The seeker uses what it sees, what it can hear and the
// pings of the final hunt; hiders use what they see and their own heartbeat.
// Neither gets to know more than a human in the same seat.
import type { GameEvent, Player } from '../types';
import { ROOMS, STATIONS, VENTS, roomAt, roomCenter, vent } from '../map';
import { FLASH_RANGE, HAUNT_RANGE, VENT_RANGE } from '../constants';
import { invisible } from '../abilities';
import { crated } from '../hideroles';
import type { Point } from '../nav';
import { Brain } from './brain';

interface Trace { x: number; y: number; t: number; }

export class HideBrain extends Brain {
  private threat: Trace | null = null;      // hider: where the seeker was last seen
  private quarry: (Trace & { id: number }) | null = null;
  private lead: Trace | null = null;        // seeker: something heard or pinged
  private searched = new Map<string, number>();
  private reactAt = 0;
  private replanAt = 0;
  private ventSince = 0;
  private reach = { id: 0, since: 0 };   // seeker: who is close enough to be caught, and since when
  private heardNoises = new Set<string>();
  private lastSeen = 0;                  // seeker: when somebody was last in sight
  private trapAt = 0;
  private freezeUntil = 0;               // hider: holding still for an echo
  private echoSeen = false;
  private actAt = 0;                     // earliest next use of a role's button

  private get caution(): number {
    const p = this.me.personality;
    return p === 'nervous' ? 1.3 : p === 'aggressive' ? 0.7 : p === 'veteran' ? 1.1 : 1;
  }

  override onEvent(e: GameEvent) {
    if (e.type === 'final') { this.drop(); return; }
    if (e.type === 'kill') {
      if (e.killer === this.id) { this.goal = null; this.quarry = null; this.lead = null; }
      else if (e.victim !== this.id && !this.isImp) { this.threat = { x: e.x, y: e.y, t: this.game.time }; this.drop(); }
    }
  }

  /** Abandon whatever we were doing, including a half finished task. */
  private drop() {
    if (this.goal?.g === 'task' && this.goal.until) this.game.action(this.id, { t: 'taskCancel' });
    this.goal = null;
  }

  protected override think() {
    const me = this.me;
    if (!me.alive) {
      if (me.perk === 'poltergeist' && me.abilityCd <= 0 && this.haunt()) return;
      if (!this.goal) this.chooseRoutine();
      return;
    }
    if (this.isImp) this.seek();
    else this.stayHidden();
  }

  /** A poltergeist drifts over to the seeker to make a nuisance of itself. */
  private haunt(): boolean {
    const g = this.game, me = this.me, s = g.seeker();
    if (!s || g.headStart > 0 || invisible(s)) return false;
    if (Math.hypot(s.x - me.x, s.y - me.y) < HAUNT_RANGE - 20) { g.action(this.id, { t: 'ability' }); return false; }
    this.goal = { g: 'walk', x: s.x, y: s.y, why: 'seek' };
    return true;
  }

  // ---------------------------------------------------------------- seeker

  private hearing(): number {
    const d = this.game.settings.difficulty;
    return d === 'easy' ? 110 : d === 'hard' ? 230 : 170;
  }

  private seek() {
    const g = this.game, me = this.me, now = g.time;
    if (g.held(me)) { this.goal = null; return; }
    this.searched.set(roomAt(me.x, me.y), now);
    const dist = (p: Point) => Math.hypot(p.x - me.x, p.y - me.y);
    const seen: { id: number; x: number; y: number }[] = this.targets();
    if (seen.length) {
      this.lastSeen = now;
      // stick to one target instead of zigzagging between two
      const cur = seen.find((p) => p.id === this.quarry?.id);
      const near = [...seen].sort((a, b) => dist(a) - dist(b))[0];
      const t = cur && dist(cur) < dist(near) + 90 ? cur : near;
      if (!this.quarry || this.quarry.id !== t.id) this.reactAt = now + this.reaction() * 0.7;
      this.quarry = { id: t.id, x: t.x, y: t.y, t: now };
      this.seekerRole(t);
      // a double cannot be followed like a person, only run after
      if (!g.player(t.id)) this.goal = { g: 'walk', x: t.x, y: t.y, why: 'seek' };
      else if (this.goal?.g !== 'follow' || this.goal.target !== t.id) this.goal = { g: 'follow', target: t.id, until: now + 8 };
      else this.goal.until = now + 8;
      return;
    }
    this.seekerRole(null);
    // footsteps through the walls, and the pings of the final hunt
    for (const p of g.players) {
      if (p.id === me.id || !p.alive || p.vent || !p.moving || dist(p) > this.hearing()) continue;
      if (this.rng.chance(0.12)) this.lead = { x: p.x + this.rng.range(-70, 70), y: p.y + this.rng.range(-70, 70), t: now };
    }
    const view = g.viewFor(me.id).hide;
    // something rattled somewhere: worth a look, unless it sounds like a trick
    for (const n of view?.noises ?? []) {
      const key = `${n.x}.${n.y}`;
      if (this.heardNoises.has(key)) continue;
      this.heardNoises.add(key);
      if (this.rng.chance(g.settings.difficulty === 'hard' ? 0.65 : 0.8)) this.lead = { x: n.x, y: n.y, t: now };
    }
    // the freshest footprints point the way
    const track = view?.tracks.filter((q) => dist(q) > 60).sort((a, b) => a.age - b.age)[0];
    if (track) this.lead = { x: track.x, y: track.y, t: now };
    const pings = view?.pings ?? [];
    if (pings.length) {
      const p = [...pings].sort((a, b) => dist(a) - dist(b))[0];
      this.lead = { x: p.x, y: p.y, t: now };
    }
    if (this.goal?.g === 'follow') return;   // finish walking to where the prey vanished
    for (const trace of [this.quarry, this.lead]) {
      if (!trace || now - trace.t > 6) continue;
      if (dist(trace) < 40) { trace.t = 0; continue; }
      if (this.goal?.g !== 'walk' || Math.hypot(this.goal.x - trace.x, this.goal.y - trace.y) > 80) this.goal = { g: 'walk', x: trace.x, y: trace.y, why: 'seek' };
      return;
    }
    if (this.goal) return;
    // search the room that is due: not checked for a while, not too far away
    let best = ROOMS[0], bestV = -Infinity;
    for (const r of ROOMS) {
      if (r.id === roomAt(me.x, me.y)) continue;
      const age = Math.min(70, now - (this.searched.get(r.id) ?? -40));
      const v = age * 14 - dist(roomCenter(r.id)) * 0.55 + this.rng.range(0, 450);
      if (v > bestV) { bestV = v; best = r; }
    }
    const spots = STATIONS.filter((s) => s.room === best.id);
    const spot = spots.length && this.rng.chance(0.75) ? this.rng.pick(spots) : roomCenter(best.id);
    this.goal = { g: 'walk', x: spot.x + this.rng.range(-20, 20), y: spot.y + this.rng.range(-20, 20), why: 'patrol' };
  }

  /** Everybody the seeker takes for a hider right now, doubles included. */
  private targets(): { id: number; x: number; y: number }[] {
    const g = this.game, me = this.me;
    const doubles = (g.roles?.decoys ?? []).filter((d) => g.canSeePoint(me, d.x, d.y));
    return [...this.visible.filter((p) => p.role === 'crew'), ...doubles];
  }

  /** The seeker's button, used about as sensibly as a person would. */
  private seekerRole(target: { x: number; y: number } | null) {
    const g = this.game, me = this.me, now = g.time;
    if (!me.perk || now < this.actAt) return;
    const use = () => { this.actAt = now + 1; g.action(this.id, { t: 'ability' }); };
    const gap = target ? Math.hypot(target.x - me.x, target.y - me.y) : Infinity;
    if (me.perk === 'shade') {
      if (me.abilityLeft > 0) { if (gap <= this.killRange * 0.9) use(); }
      else if (me.abilityCd <= 0 && ((target && gap > 190) || (!target && this.lead && now - this.lead.t < 3))) use();
      return;
    }
    if (me.abilityCd > 0 || me.abilityLeft > 0) return;
    if (me.perk === 'trapper') {
      // work places are where hiders have to go
      if (target || now < this.trapAt || !STATIONS.some((s) => Math.hypot(s.x - me.x, s.y - me.y) < 70)) return;
      if (g.roles!.traps.some((t) => Math.hypot(t.x - me.x, t.y - me.y) < 220)) return;
      this.trapAt = now + 3;
      if (this.rng.chance(0.3 + this.skill.plan * 0.5)) use();
    } else if (!target && now - this.lastSeen > 4 && this.rng.chance(this.skill.plan * 0.5 + 0.1)) use();
  }

  private tryCatch() {
    const g = this.game, me = this.me;
    if (me.killCd > 0 || g.held(me) || invisible(me) || g.time < this.reactAt) return;
    const p = this.targets().find((q) => Math.hypot(q.x - me.x, q.y - me.y) <= this.killRange);
    if (!p) { this.reach.id = 0; return; }
    // a hand needs a moment: whoever only brushes past can get away
    if (this.reach.id !== p.id) this.reach = { id: p.id, since: g.time };
    if (g.time - this.reach.since >= this.skill.slow) g.action(this.id, { t: 'kill', target: p.id });
  }

  // ---------------------------------------------------------------- hiders

  private stayHidden() {
    const g = this.game, me = this.me, now = g.time;
    if (me.vent) { if (this.goal?.g !== 'vent') this.goal = { g: 'vent', vent: me.vent, stage: 1, until: now + 3 }; return; }
    const seeker = this.visible.find((p: Player) => p.role === 'imp');
    if (seeker) {
      if (!this.threat || now - this.threat.t > 3) this.reactAt = now + this.reaction() * 0.6;
      this.threat = { x: seeker.x, y: seeker.y, t: now };
    }
    if (this.hiderRole(seeker)) return;
    const th = this.threat;
    const gap = th ? Math.hypot(th.x - me.x, th.y - me.y) : Infinity;
    if (th && now - th.t < 3 && gap < 560 && now >= this.reactAt) { this.flee(th, !!seeker); return; }
    if (this.goal?.g === 'walk' && this.goal.why === 'escape') return;

    // heart pounding but nothing in sight
    const danger = g.dangerFor(me);
    if (danger > 0.94 && now >= this.replanAt && this.rng.chance(0.1 * this.caution)) {
      this.replanAt = now + 4;
      const v = this.ventNearby(110);
      if (v && this.rng.chance(this.skill.vent * 0.7)) { this.drop(); this.goal = { g: 'vent', vent: v, stage: 0, until: now + 3 }; return; }
      this.drop();
    }
    if (!this.goal) this.chooseRoutine();
  }

  /** True while the role decides what happens next: stay a crate, freeze for an echo. */
  private hiderRole(seeker: Player | undefined): boolean {
    const g = this.game, me = this.me, now = g.time;
    const gap = seeker ? Math.hypot(seeker.x - me.x, seeker.y - me.y) : Infinity;
    // everybody hears an echo charging up
    const charging = g.roles!.echoIn > 0;
    if (charging && !this.echoSeen) {
      const wits = g.settings.difficulty === 'hard' ? 0.85 : g.settings.difficulty === 'easy' ? 0.4 : 0.65;
      if (this.rng.chance(wits) && gap > 230) this.freezeUntil = now + g.roles!.echoIn + 0.2;
    }
    this.echoSeen = charging;
    if (now < this.freezeUntil) {
      if (gap > 170) { this.drop(); this.goal = { g: 'idle', until: this.freezeUntil }; return true; }
      this.freezeUntil = 0;
    }
    if (crated(me)) {
      // hold still until it has been quiet for a while
      if (!seeker && now - (this.threat?.t ?? -9) > 4 && me.abilityLeft < 5) g.action(this.id, { t: 'ability' });
      else { this.goal = { g: 'idle', until: now + 0.5 }; return true; }
      return false;
    }
    if (!me.perk || now < this.actAt || me.abilityCd > 0 || me.abilityLeft > 0 || me.vent) return false;
    const danger = g.dangerFor(me);
    const use = () => { this.actAt = now + 1.5; return g.action(this.id, { t: 'ability' }); };
    const keen = (k: number) => { this.actAt = now + 0.6; return this.rng.chance(k * (0.5 + this.skill.plan * 0.5)); };
    switch (me.perk) {
      case 'crate':
        // only where nobody is looking, otherwise it fools nobody
        if (!seeker && danger > 0.35 && keen(0.45) && use()) { this.drop(); this.goal = { g: 'idle', until: now + 0.5 }; return true; }
        break;
      case 'flash':
        if (seeker && gap < FLASH_RANGE - 20 && keen(0.8)) use();
        break;
      case 'decoy':
        if (seeker && gap < 380 && keen(0.6)) {
          // send the double off sideways, away from the seeker's line
          const a = Math.atan2(me.y - seeker.y, me.x - seeker.x) + (this.rng.chance(0.5) ? 1.2 : -1.2);
          g.action(this.id, { t: 'aim', a });
          use();
        }
        break;
      case 'ventriloquist':
        if (!seeker && danger > 0.3 && keen(0.5)) use();
        break;
    }
    return false;
  }

  private ventNearby(range: number): string | null {
    const g = this.game, me = this.me;
    if (g.finalHunt || g.ventsLeft(this.id) <= 0) return null;
    const d = (v: Point) => Math.hypot(v.x - me.x, v.y - me.y);
    return VENTS.filter((v) => d(v) < range).sort((a, b) => d(a) - d(b))[0]?.id ?? null;
  }

  private flee(th: Trace, inSight: boolean) {
    const g = this.game, me = this.me, now = g.time;
    if (this.goal?.g === 'vent') return;
    // a vent the seeker is not looking at is worth a try
    const v = this.ventNearby(150);
    const seeker = g.seeker();
    if (v && seeker && !g.canSeePoint(seeker, vent(v).x, vent(v).y) && this.rng.chance(this.skill.vent)) {
      this.drop();
      this.goal = { g: 'vent', vent: v, stage: 0, until: now + 3 };
      return;
    }
    if (this.goal?.g === 'walk' && this.goal.why === 'escape' && now < this.replanAt && !(inSight && Math.hypot(this.goal.x - th.x, this.goal.y - th.y) < 260)) return;
    this.replanAt = now + 1.4;
    const tx = th.x - me.x, ty = th.y - me.y, tl = Math.hypot(tx, ty) || 1;
    const options = [...ROOMS.map((r) => roomCenter(r.id)), ...STATIONS].map((c) => {
      const cx = c.x - me.x, cy = c.y - me.y, cl = Math.hypot(cx, cy) || 1;
      const toward = (cx * tx + cy * ty) / (cl * tl);
      return { c, v: Math.hypot(c.x - th.x, c.y - th.y) - cl * 0.55 - toward * 500 + this.rng.range(0, 120) };
    }).sort((a, b) => b.v - a.v).slice(0, 4);
    // the straight line can lie: check that the way there does not lead past the seeker
    let pick = options[0].c, safest = -Infinity;
    for (const o of options) {
      const path = g.nav.path(me.x, me.y, o.c.x, o.c.y);
      if (!path.length) continue;
      const margin = Math.min(...path.slice(0, 8).map((p) => Math.hypot(p.x - th.x, p.y - th.y)));
      if (margin > safest) { safest = margin; pick = o.c; }
      if (margin > Math.min(tl, 190)) break;
    }
    // in a panic people do not always pick the best way out
    if (this.rng.chance(this.skill.blunder)) pick = this.rng.pick(options).c;
    this.drop();
    this.goal = { g: 'walk', x: pick.x, y: pick.y, why: 'escape' };
  }

  protected override chooseRoutine() {
    if (this.isImp && this.me.alive) return;   // seek() plans the seeker's way
    const g = this.game, me = this.me;
    const d = (p: Point) => Math.hypot(p.x - me.x, p.y - me.y);
    const from = this.threat && g.time - this.threat.t < 25 ? this.threat : null;
    const tasks = this.myOpenTasks();
    if (tasks.length && !(g.finalHunt && me.alive)) {
      const scored = tasks.map((t) => {
        const st = g.stationFor(t);
        return { t, v: d(st) - (from ? Math.min(700, Math.hypot(st.x - from.x, st.y - from.y)) * 0.8 * this.caution : 0) + this.rng.range(0, 700) };
      }).sort((a, b) => a.v - b.v);
      const t = scored[0].t, st = g.stationFor(t);
      this.goal = { g: 'task', uid: t.uid, x: st.x + this.rng.range(-12, 12), y: st.y + this.rng.range(-12, 12), until: 0 };
      return;
    }
    // nothing to do but stay out of the way
    if (this.rng.chance(0.55)) { this.goal = { g: 'idle', until: g.time + this.rng.range(2, 6) }; return; }
    const rooms = ROOMS.map((r) => roomCenter(r.id)).map((c) => ({ c, v: (from ? Math.hypot(c.x - from.x, c.y - from.y) : 0) - d(c) * 0.4 + this.rng.range(0, 900) })).sort((a, b) => b.v - a.v);
    const c = rooms[0].c;
    this.goal = { g: 'walk', x: c.x + this.rng.range(-90, 90), y: c.y + this.rng.range(-90, 90), why: 'patrol' };
  }

  protected override act(dt: number) {
    const g = this.game, me = this.me, goal = this.goal;
    if (me.alive && this.isImp) this.tryCatch();
    if (goal?.g !== 'vent') { super.act(dt); return; }
    if (goal.stage === 0) {
      const v = vent(goal.vent);
      if (g.time > goal.until) { this.goal = null; return; }
      if (this.moveTo(v.x, v.y, dt, VENT_RANGE - 12) && g.action(this.id, { t: 'vent', op: 'enter', vent: v.id })) {
        goal.stage = 1;
        this.ventSince = g.time;
        goal.until = g.time + this.rng.range(2.5, 5.5);
      }
      return;
    }
    if (!me.vent) { this.goal = null; return; }
    // wait until the coast is clear (the vent throws us out eventually anyway)
    const watching = this.visible.some((p) => p.role === 'imp');
    if (g.time >= goal.until && !watching && g.time - this.ventSince > 1.5 && g.action(this.id, { t: 'vent', op: 'exit' })) this.goal = null;
  }
}
