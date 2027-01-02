// The special roles of hide and seek: crates, doubles, snares, echoes and the
// rest. Like abilities.ts this is authoritative, bots and humans pass the same
// checks, and nobody is told more than their role entitles them to.
import type { Game } from './game';
import type { HideFx, Player, PlayerSpec, PlayerView } from './types';
import { ROLES, roleDef, type RoleId, type Team } from './roles';
import { cooldownOf, give, invisible } from './abilities';
import { BASE_SPEED, CATCH_DAZE, CRATE_BUMP, FLASH_RANGE, FLASH_TIME, HAUNT_RANGE, HAUNT_SLOW, PING_SHOWN, SLIP_DAZE, SONAR_WARN, SPRINT_SPEED, TRAP_LIMIT, TRAP_RADIUS, TRAP_SIGHT, TRAP_TIME, TRACK_TIME } from './constants';
import { STATIONS } from './map';

export interface Decoy { id: number; owner: number; x: number; y: number; dx: number; dy: number; left: number; }

/** Everything the roles leave lying around in one round. */
export class HideState {
  daze = 0;                 // the seeker sees and does nothing
  slow = 0;                 // the seeker drags their feet
  stuck = new Map<number, number>();
  decoys: Decoy[] = [];
  traps: { x: number; y: number; arm: number }[] = [];
  tracks: { x: number; y: number; t: number }[] = [];
  noises: { x: number; y: number; left: number }[] = [];
  echoIn = 0;               // an echo is about to go out
  echoes: { x: number; y: number }[] = [];
  echoLeft = 0;
  private trackClock = 0;
  private nextDecoy = 1000;

  /** Timers, doubles, snares and footprints. */
  step(g: Game, dt: number) {
    this.daze = Math.max(0, this.daze - dt);
    this.slow = Math.max(0, this.slow - dt);
    for (const [id, left] of this.stuck) {
      if (left <= dt) this.stuck.delete(id);
      else this.stuck.set(id, left - dt);
    }
    for (const n of this.noises) n.left -= dt;
    this.noises = this.noises.filter((n) => n.left > 0);

    for (const p of g.players) {
      if (p.abilityLeft > 0) {
        p.abilityLeft -= dt;
        if (p.abilityLeft <= 0) this.end(g, p);
      } else p.abilityCd = Math.max(0, p.abilityCd - dt);
    }

    const seeker = g.seeker();
    this.stepDecoys(g, dt);
    this.stepTraps(g, dt);
    // whoever walks into a crate finds out what is in it
    if (seeker && seeker.moving) {
      for (const p of g.players) {
        if (!crated(p) || Math.hypot(p.x - seeker.x, p.y - seeker.y) > CRATE_BUMP) continue;
        this.end(g, p);
        seeker.killCd = Math.max(seeker.killCd, 0.8);     // a moment to bolt
        fx(g, 'burst', p.x, p.y, g.witnesses(p.x, p.y, [p.id, seeker.id]));
      }
    }

    if (seeker?.perk === 'hound') {
      this.trackClock -= dt;
      if (this.trackClock <= 0) {
        this.trackClock = 0.3;
        for (const p of g.players) if (p.role === 'crew' && p.alive && !p.vent && p.moving) this.tracks.push({ x: Math.round(p.x), y: Math.round(p.y), t: g.time });
        this.tracks = this.tracks.filter((q) => g.time - q.t < TRACK_TIME);
      }
    }

    if (this.echoIn > 0) {
      this.echoIn -= dt;
      if (this.echoIn <= 0) {
        this.echoIn = 0;
        // an echo only comes back from what moves
        this.echoes = g.players.filter((p) => p.role === 'crew' && p.alive && !p.vent && p.moving).map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
        this.echoLeft = PING_SHOWN + 2;
        fx(g, 'sonar', seeker?.x ?? 0, seeker?.y ?? 0, null);
      }
    } else if (this.echoLeft > 0) {
      this.echoLeft -= dt;
      if (this.echoLeft <= 0) this.echoes = [];
    }
  }

  private stepDecoys(g: Game, dt: number) {
    const speed = BASE_SPEED * g.settings.playerSpeed * dt;
    for (const d of [...this.decoys]) {
      d.left -= dt;
      if (d.left <= 0) { this.pop(g, d); continue; }
      const go = (dx: number, dy: number) => {
        const n = g.nav.move(d.x, d.y, dx * speed, dy * speed);
        const moved = Math.hypot(n.x - d.x, n.y - d.y);
        if (!(moved >= speed * 0.6)) return false;
        d.x = n.x; d.y = n.y; d.dx = dx; d.dy = dy;
        return true;
      };
      if (go(d.dx, d.dy)) continue;
      // round the corner like somebody in a hurry would
      const a = Math.atan2(d.dy, d.dx), side = g.rng.chance(0.5) ? 1 : -1;
      for (const turn of [0.8, -0.8, 1.6, -1.6, 2.4, -2.4, Math.PI]) if (go(Math.cos(a + turn * side), Math.sin(a + turn * side))) break;
    }
  }

  private pop(g: Game, d: Decoy) {
    this.decoys.splice(this.decoys.indexOf(d), 1);
    fx(g, 'burst', d.x, d.y, g.witnesses(d.x, d.y, [d.owner]));
  }

  private stepTraps(g: Game, dt: number) {
    for (const trap of [...this.traps]) {
      if (trap.arm > 0) { trap.arm -= dt; continue; }
      const victim = g.players.find((p) => p.role === 'crew' && p.alive && !p.vent && !this.stuck.has(p.id) && Math.hypot(p.x - trap.x, p.y - trap.y) <= TRAP_RADIUS);
      if (!victim) continue;
      this.traps.splice(this.traps.indexOf(trap), 1);
      this.stuck.set(victim.id, TRAP_TIME);
      g.freeze(victim);
      const seeker = g.seeker();
      fx(g, 'snap', trap.x, trap.y, g.witnesses(trap.x, trap.y, seeker ? [victim.id, seeker.id] : [victim.id]));
      this.noise(g, trap.x, trap.y);
    }
  }

  /** The seeker hears something at this place. */
  noise(g: Game, x: number, y: number) {
    const seeker = g.seeker();
    this.noises.push({ x: Math.round(x), y: Math.round(y), left: 4 });
    if (seeker) fx(g, 'noise', x, y, [seeker.id]);
  }

  /** An effect runs out or is called off. */
  end(g: Game, p: Player) {
    p.abilityLeft = 0;
    if (p.perk === 'shade' && p.alive) {
      p.killCd = Math.max(p.killCd, 0.6);     // appearing takes a breath
      fx(g, 'appear', p.x, p.y, g.witnesses(p.x, p.y, [p.id]));
    } else if (p.perk === 'crate' && p.alive) fx(g, 'appear', p.x, p.y, [p.id]);
  }

  /** The seeker grabbed at a double. */
  catchDecoy(g: Game, seeker: Player, id: number): Decoy | undefined {
    const d = this.decoys.find((q) => q.id === id);
    if (!d) return undefined;
    this.pop(g, d);
    fx(g, 'fooled', d.x, d.y, [seeker.id]);
    this.daze = Math.max(this.daze, CATCH_DAZE);
    g.freeze(seeker);
    return d;
  }

  /** A catch that a cat with nine lives slips out of. */
  slip(g: Game, seeker: Player, t: Player) {
    t.charges--;
    t.abilityLeft = roleDef('ninelives').duration!;
    this.stuck.delete(t.id);
    this.daze = Math.max(this.daze, SLIP_DAZE);
    g.freeze(seeker);
    fx(g, 'saved', t.x, t.y, g.witnesses(t.x, t.y, [t.id, seeker.id]));
  }

  addDecoy(owner: Player) {
    this.decoys.push({ id: this.nextDecoy++, owner: owner.id, x: owner.x, y: owner.y, dx: Math.cos(owner.aim), dy: Math.sin(owner.aim), left: roleDef('decoy').duration! });
  }

  /** How the doubles look to one viewer: like anybody else, unless it is their own or they are out. */
  decoyViews(g: Game, me: Player): PlayerView[] {
    const out: PlayerView[] = [];
    for (const d of this.decoys) {
      const owner = g.player(d.owner);
      if (!owner || g.held(me) || !g.canSeePoint(me, d.x, d.y)) continue;
      out.push({
        id: d.id, copy: true, name: owner.name, color: owner.color, look: owner.look, isBot: owner.isBot, botControlled: owner.botControlled, left: false,
        alive: true, visible: true, x: Math.round(d.x), y: Math.round(d.y), moving: true, facing: d.dx < 0 ? -1 : 1,
        aim: g.flashlight ? Math.round(Math.atan2(d.dy, d.dx) * 100) / 100 : undefined, scanning: false, imp: false, inVent: false,
        faded: me.id === d.owner || !me.alive ? true : undefined,
      });
    }
    return out;
  }

  /** Snares can be spotted by a hider who is close enough to still walk around them. */
  trapsFor(g: Game, me: Player): { x: number; y: number }[] {
    return this.traps.filter((t) => me.role === 'imp' || !me.alive || (Math.hypot(t.x - me.x, t.y - me.y) < TRAP_SIGHT && g.canSeePoint(me, t.x, t.y)))
      .map((t) => ({ x: Math.round(t.x), y: Math.round(t.y) }));
  }

  speedFactor(p: Player): number {
    if (p.role === 'imp') return (this.slow > 0 ? HAUNT_SLOW : 1) * (p.perk === 'shade' && p.abilityLeft > 0 ? 1.25 : 1);
    return p.perk === 'ninelives' && p.abilityLeft > 0 ? SPRINT_SPEED : 1;
  }
}

export const crated = (p: Player) => p.perk === 'crate' && p.alive && p.abilityLeft > 0;

function fx(g: Game, what: HideFx, x: number, y: number, to: number[] | null) {
  g.emit({ type: 'hidefx', fx: what, x: Math.round(x), y: Math.round(y) }, to);
}

/** Deal the roles: one for the seeker, and one each for as many hiders as roles come up. */
export function assignHideRoles(g: Game, specs: PlayerSpec[]) {
  const rules = g.settings.hideRoles, rng = g.rng;
  const roll = (team: Team): RoleId[] => {
    const out: RoleId[] = [];
    for (const r of ROLES) {
      const rule = rules[r.id];
      if (r.team !== team || !rule) continue;
      for (let i = 0; i < rule[0]; i++) if (rng.chance(rule[1] / 100)) out.push(r.id);
    }
    return rng.shuffle(out);
  };
  const pools = { seeker: roll('seeker'), hider: roll('hider') };
  // a wished role (singleplayer) goes first, whether or not it is switched on
  for (const s of specs) {
    const p = g.player(s.id)!;
    if (!s.wish) continue;
    const team = roleDef(s.wish).team;
    if (team !== (p.role === 'imp' ? 'seeker' : 'hider')) continue;
    give(g, p, s.wish);
    const pool = pools[team as 'seeker' | 'hider'];
    const at = pool.indexOf(s.wish);
    if (at >= 0) pool.splice(at, 1);
  }
  // roles stay something special: at most every second hider has one
  let room = Math.ceil(g.players.filter((q) => q.role === 'crew').length / 2) - g.players.filter((q) => q.role === 'crew' && q.perk).length;
  for (const p of rng.shuffle(g.players.filter((q) => !q.perk))) {
    const side = p.role === 'imp' ? 'seeker' : 'hider';
    if (side === 'hider' && room <= 0) continue;
    const id = pools[side].pop();
    if (!id) continue;
    give(g, p, id);
    if (side === 'hider') room--;
  }
}

export function useHideAbility(g: Game, p: Player): boolean {
  const hr = g.roles;
  if (g.phase !== 'play' || !hr || !p.perk || p.left) return false;
  const def = roleDef(p.perk);
  if (!def.button || (def.team !== 'hider' && def.team !== 'seeker')) return false;
  if (p.alive === (p.perk === 'poltergeist')) return false;
  // a crate may be left and a shade may appear whenever they like
  if (p.abilityLeft > 0 && (p.perk === 'crate' || p.perk === 'shade')) { hr.end(g, p); return true; }
  if (p.vent || g.held(p)) return false;
  if (p.abilityCd > 0 || p.abilityLeft > 0 || (def.charges && p.charges <= 0)) return false;
  const duration = def.duration ?? 0;
  const seeker = g.seeker();
  const near = (range: number) => !!seeker && !invisible(seeker) && Math.hypot(seeker.x - p.x, seeker.y - p.y) <= range;
  switch (p.perk) {
    case 'crate':
      p.abilityLeft = duration;
      g.freeze(p);
      fx(g, 'crate', p.x, p.y, [p.id]);
      break;
    case 'decoy':
      hr.addDecoy(p);
      fx(g, 'decoy', p.x, p.y, [p.id]);
      break;
    case 'flash':
      if (!near(FLASH_RANGE) || !g.nav.los(p.x, p.y, seeker!.x, seeker!.y) || g.held(seeker!)) return false;
      p.charges--;
      hr.daze = FLASH_TIME;
      g.freeze(seeker!);
      fx(g, 'flash', p.x, p.y, g.witnesses(p.x, p.y, [p.id, seeker!.id]));
      break;
    case 'ventriloquist': {
      const far = STATIONS.filter((s) => { const d = Math.hypot(s.x - p.x, s.y - p.y); return d > 450 && d < 1100; });
      const spot = g.rng.pick(far.length ? far : STATIONS);
      hr.noise(g, spot.x, spot.y);
      fx(g, 'decoy', p.x, p.y, [p.id]);
      break;
    }
    case 'poltergeist':
      if (!near(HAUNT_RANGE)) return false;
      p.abilityLeft = duration;
      hr.slow = duration;
      fx(g, 'haunt', seeker!.x, seeker!.y, g.witnesses(seeker!.x, seeker!.y, [p.id, seeker!.id]));
      break;
    case 'trapper':
      hr.traps.push({ x: p.x, y: p.y, arm: 1 });
      if (hr.traps.length > TRAP_LIMIT) hr.traps.shift();
      fx(g, 'trap', p.x, p.y, [p.id]);
      break;
    case 'hound':
      p.abilityLeft = duration;
      fx(g, 'sniff', p.x, p.y, [p.id]);
      break;
    case 'sonar':
      hr.echoIn = SONAR_WARN;
      fx(g, 'sonarWarn', p.x, p.y, null);
      break;
    case 'shade':
      p.abilityLeft = duration;
      fx(g, 'stalk', p.x, p.y, [p.id]);
      break;
    default:
      return false;
  }
  p.abilityCd = cooldownOf(g, p);     // counts down once the effect is over
  return true;
}
