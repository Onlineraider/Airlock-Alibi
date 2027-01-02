// What the special roles do. game.ts keeps the rules everybody shares, this file
// adds the ones that belong to a single role. Like all of the simulation it is
// authoritative: bots and humans pass the same checks.
import type { Game } from './game';
import type { Intel, Player, PlayerSpec } from './types';
import { ROLES, roleDef, type RoleId, type Team } from './roles';
import { ABILITY_RANGE, BOMB_RADIUS, COLORS } from './constants';
import { unpackLook } from './looks';

export const isNeutral = (p: Player) => !!p.perk && roleDef(p.perk).team === 'neutral';
/** Belongs to the crew: their tasks count and they win with the crew. */
export const isCrew = (p: Player) => p.role === 'crew' && !isNeutral(p);
export const hasZap = (p: Player) => p.role === 'imp' || p.perk === 'wolf' || p.perk === 'sheriff';
export const invisible = (p: Player) => (p.perk === 'phantom' || p.perk === 'shade') && p.alive && p.abilityLeft > 0;
export const protectedNow = (p: Player) => p.shield !== null || p.guard > 0;

export const cooldownOf = (g: Game, p: Player) => (p.perk ? (roleDef(p.perk).cooldown ?? 0) * g.settings.abilityCooldown : 0);

/** Put a role on a player with everything that comes with it. */
export function give(g: Game, p: Player, id: RoleId) {
  p.perk = id;
  p.charges = roleDef(id).charges ?? 0;
  p.abilityCd = Math.min(10, cooldownOf(g, p));
  p.abilityLeft = 0;
  p.mark = null;
}

// ------------------------------------------------------------------ dealing

export function assignPerks(g: Game, specs: PlayerSpec[]) {
  const rules = g.settings.roles;
  const rng = g.rng;
  const roll = (team: Team): RoleId[] => {
    const out: RoleId[] = [];
    for (const r of ROLES) {
      const rule = rules[r.id];
      if (r.team !== team || r.id === 'angel' || !rule) continue;
      for (let i = 0; i < rule[0]; i++) if (rng.chance(rule[1] / 100)) out.push(r.id);
    }
    return rng.shuffle(out);
  };
  const free = (imp: boolean) => rng.shuffle(g.players.filter((p) => !p.perk && (p.role === 'imp') === imp));
  const pools = { imp: roll('imp'), neutral: roll('neutral'), crew: roll('crew') };

  // a wished role (singleplayer) goes first, whether or not it is switched on
  let lover: Player | undefined;
  for (const s of specs) {
    const p = g.player(s.id)!;
    if (!s.wish) continue;
    const team = roleDef(s.wish).team;
    if (s.wish === 'angel') { g.wishAngel = p.id; continue; }
    if (team === 'extra') { lover = p; continue; }
    if ((team === 'imp') !== (p.role === 'imp')) continue;
    give(g, p, s.wish);
    const pool = pools[team as 'imp' | 'neutral' | 'crew'];
    const at = pool.indexOf(s.wish);
    if (at >= 0) pool.splice(at, 1);
  }

  for (const p of free(true)) { const id = pools.imp.pop(); if (id) give(g, p, id); }

  // the crew has to keep a majority over everybody who plays against it
  const imps = g.players.filter((p) => p.role === 'imp').length;
  const already = g.players.filter(isNeutral).length;
  let room = Math.max(0, Math.min(g.settings.maxNeutrals, g.players.length - 2 * imps - 1) - already);
  for (const p of free(false)) {
    if (room <= 0) break;
    const id = pools.neutral.pop();
    if (!id) break;
    give(g, p, id);
    room--;
  }
  for (const p of free(false)) { const id = pools.crew.pop(); if (id) give(g, p, id); }

  const angel = rules.angel;
  g.angelSlots = 0;
  if (angel) for (let i = 0; i < angel[0]; i++) if (rng.chance(angel[1] / 100)) g.angelSlots++;

  const rule = rules.lovers;
  if (g.players.length >= 5 && (lover || (rule && rng.chance(rule[1] / 100)))) {
    const a = lover ?? rng.pick(g.players);
    const others = g.players.filter((p) => p !== a && !(a.role === 'imp' && p.role === 'imp') && p.perk !== 'jester' && p.perk !== 'hangman');
    if (others.length) {
      const b = rng.pick(others);
      a.love = b.id;
      b.love = a.id;
    }
  }

  for (const p of g.players) {
    if (p.perk === 'bounty') retarget(g, p);
    else if (p.perk === 'hangman') {
      const targets = g.players.filter((q) => q !== p && isCrew(q) && q.id !== p.love && q.perk !== 'mayor');
      if (targets.length) p.mark = rng.pick(targets).id;
      else give(g, p, 'jester');
    }
  }
}

function retarget(g: Game, hunter: Player) {
  const targets = g.players.filter((q) => q.alive && q.role !== 'imp' && q.id !== hunter.love && q.id !== hunter.mark);
  hunter.mark = targets.length ? g.rng.pick(targets).id : null;
}

// ------------------------------------------------------------------ telling

/** Something only this player learns. */
export function tell(g: Game, p: Player, what: Omit<Intel, 'at'>) {
  const intel: Intel = { ...what, at: g.time };
  p.intel.push(intel);
  if (p.intel.length > 12) p.intel.shift();
  g.emit({ type: 'intel', intel }, [p.id]);
}

/** Those who can see the spot notice that somebody did something. */
export function showAbility(g: Game, p: Player, role: RoleId, on: boolean) {
  // whatever happens inside a vent stays there
  const seen = p.vent ? [] : g.witnesses(p.x, p.y).filter((id) => id !== p.id);
  g.emit({ type: 'ability', who: g.apparentId(p), role, x: p.x, y: p.y, on }, seen);
  g.emit({ type: 'ability', who: p.id, role, x: p.x, y: p.y, on }, [p.id]);
}

/** A shield or an angel took the hit. */
export function block(g: Game, attacker: Player, target: Player) {
  const medic = target.shield !== null ? g.player(target.shield) : undefined;
  if (target.guard > 0) target.guard = 0;
  else target.shield = null;
  g.emit({ type: 'blocked', victim: target.id, x: target.x, y: target.y }, [attacker.id, target.id]);
  tell(g, attacker, { k: 'blocked', p: target.id });
  if (medic && medic.alive) tell(g, medic, { k: 'shieldHeld', p: target.id });
}

// ------------------------------------------------------------------ abilities

export function useAbility(g: Game, p: Player, targetId?: number): boolean {
  if (g.phase !== 'play' || g.hide || !p.perk) return false;
  const def = roleDef(p.perk);
  if (!def.aim || def.aim === 'kill') return false;
  const ghost = p.perk === 'angel';
  if (p.alive === ghost) return false;
  // the doppelganger and the phantom may call it off early, best where nobody looks
  if (p.abilityLeft > 0 && (p.perk === 'shifter' || p.perk === 'phantom')) { endEffect(g, p); return true; }
  if (p.vent) return false;
  if (p.abilityCd > 0 || p.abilityLeft > 0 || (def.charges && p.charges <= 0)) return false;
  const reach = (x: number, y: number) => Math.hypot(x - p.x, y - p.y) <= ABILITY_RANGE + 8 && (ghost || g.nav.los(p.x, p.y, x, y));
  let t: Player | undefined;
  if (def.aim === 'player' || def.aim === 'pick') {
    t = g.player(targetId!);
    if (!t || t === p || !t.alive) return false;
    if (def.aim === 'player' && (t.vent || invisible(t) || !reach(t.x, t.y))) return false;
  }
  const duration = def.duration ?? 0;
  switch (p.perk) {
    case 'medic':
      t!.shield = p.id; p.mark = t!.id; p.charges--;
      break;
    case 'tracker':
      p.mark = t!.id; p.abilityLeft = duration;
      break;
    case 'seer':
      p.charges--;
      tell(g, p, { k: t!.role === 'imp' || t!.perk === 'wolf' ? 'sensedEvil' : 'sensedGood', p: t!.id });
      break;
    case 'angel':
      t!.guard = duration; p.mark = t!.id;
      break;
    case 'scientist':
    case 'sprinter':
      p.abilityLeft = duration;
      break;
    case 'survivor':
      p.charges--; p.guard = duration; p.abilityLeft = duration;
      break;
    case 'shifter':
      showAbility(g, p, 'shifter', true);
      p.disguise = t!.id; p.abilityLeft = duration;
      break;
    case 'phantom':
      showAbility(g, p, 'phantom', true);
      p.abilityLeft = duration;
      break;
    case 'camo':
      g.camoLeft = duration; p.abilityLeft = duration;
      break;
    case 'bomber':
      showAbility(g, p, 'bomber', true);
      g.bombs.push({ x: p.x, y: p.y, left: duration, owner: p.id });
      break;
    case 'gagger':
      if (t!.role === 'imp') return false;
      p.mark = t!.id;
      break;
    case 'cleaner': {
      const at = g.bodies.findIndex((b) => b.id === targetId);
      const body = g.bodies[at];
      if (!body || !reach(body.x, body.y)) return false;
      showAbility(g, p, 'cleaner', true);
      g.bodies.splice(at, 1);
      break;
    }
    default:
      return false;
  }
  p.abilityCd = cooldownOf(g, p);     // counts down once the effect is over
  return true;
}

function endEffect(g: Game, p: Player) {
  p.abilityLeft = 0;
  if (p.perk === 'shifter' && p.disguise !== null) {
    p.disguise = null;
    showAbility(g, p, 'shifter', false);
  } else if (p.perk === 'phantom') showAbility(g, p, 'phantom', false);
  else if (p.perk === 'mechanic') {
    if (p.vent) g.leaveVent(p);
    p.abilityCd = cooldownOf(g, p);
  } else if (p.perk === 'tracker') p.mark = null;
}

/** Timers of effects, shields, bites and bombs. */
export function stepRoles(g: Game, dt: number) {
  g.camoLeft = Math.max(0, g.camoLeft - dt);
  for (const a of g.alerts) a.left -= dt;
  g.alerts = g.alerts.filter((a) => a.left > 0);
  for (const p of g.players) {
    p.guard = Math.max(0, p.guard - dt);
    if (p.bitten > 0) {
      p.bitten -= dt;
      if (p.bitten <= 0) {
        p.bitten = 0;
        if (p.alive) g.die(p, g.player(p.biter) ?? null, 'bite');
        if (g.over) return;
      }
    }
    if (p.abilityLeft > 0) {
      p.abilityLeft -= dt;
      if (p.abilityLeft <= 0) endEffect(g, p);
    } else p.abilityCd = Math.max(0, p.abilityCd - dt);
  }
  for (const b of [...g.bombs]) {
    b.left -= dt;
    if (b.left > 0) continue;
    g.bombs.splice(g.bombs.indexOf(b), 1);
    explode(g, b.x, b.y, g.player(b.owner) ?? null);
    if (g.over) return;
  }
}

function explode(g: Game, x: number, y: number, owner: Player | null) {
  g.emit({ type: 'boom', x, y });
  const hit = g.living().filter((p) => p.role !== 'imp' && !p.vent && Math.hypot(p.x - x, p.y - y) <= BOMB_RADIUS && g.nav.los(x, y, p.x, p.y));
  for (const p of hit) {
    if (!p.alive || g.over) continue;
    if (protectedNow(p)) { if (owner) block(g, owner, p); }
    else g.die(p, owner, 'bomb');
  }
}

// ------------------------------------------------------------------ deaths

/** Everything that follows from somebody being gone, however it happened. */
export function afterDeath(g: Game, t: Player, cause: 'kill' | 'bite' | 'bomb' | 'heart' | 'misfire' | 'eject' | 'left') {
  t.disguise = null; t.abilityLeft = 0; t.guard = 0; t.shield = null; t.bitten = 0;
  if (g.hide) return;
  // the first of the crew to leave becomes their guardian angel
  if (cause !== 'left' && !t.perk && isCrew(t) && (g.wishAngel === t.id || (g.wishAngel === null && g.angelSlots > 0))) {
    g.angelSlots--;
    give(g, t, 'angel');
  }
  for (const p of g.players) {
    if (!p.alive || p.mark !== t.id) continue;
    if (p.perk === 'bounty') retarget(g, p);
    else if (p.perk === 'hangman' && cause !== 'eject') {
      give(g, p, 'jester');
      tell(g, p, { k: 'jesterNow', p: t.id });
    }
  }
  const love = t.love === null ? undefined : g.player(t.love);
  if (cause !== 'left' && love?.alive) g.die(love, null, 'heart');
}

/** The detective's notes on who did this. */
export function findClue(g: Game, p: Player, bodyId: number) {
  const killer = g.player(g.killerOf.get(bodyId) ?? -1);
  const body = g.bodies.find((b) => b.id === bodyId);
  if (!killer || !body) return;
  const hex = COLORS[killer.color].hex;
  const [r, gr, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  tell(g, p, {
    k: 'clue', light: 0.299 * r + 0.587 * gr + 0.114 * b > 140, hat: unpackLook(killer.look).hat > 0,
    age: Math.round(g.time - body.time),
  });
}

/** The snitch's list: a warning one task early, the names when all are done. */
export function snitchProgress(g: Game, p: Player) {
  if (p.perk !== 'snitch' || !p.alive) return;
  const open = p.tasks.filter((t) => !t.done).length;
  if (open <= 1 && !g.snitchWarned.has(p.id)) {
    g.snitchWarned.add(p.id);
    for (const q of g.players) if (q.role === 'imp' && q.alive) tell(g, q, { k: 'snitch', p: p.id });
  }
  if (open === 0 && !g.snitchDone.has(p.id)) {
    g.snitchDone.add(p.id);
    for (const q of g.players) if (q.role === 'imp' && !q.left) tell(g, p, { k: 'snitch', p: q.id });
  }
}
