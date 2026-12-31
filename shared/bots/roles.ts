// How bots play their special roles. They go through the same actions as humans
// and only act on what their own player could see or was told.
import { roleDef } from '../roles';
import type { Brain } from './brain';
import type { Player } from '../types';
import { STATIONS, VENTS, placeAt, roomCenter, ROOMS } from '../map';
import { ABILITY_RANGE, BOMB_RADIUS, KILL_RANGES } from '../constants';

/** Get away from a ticking charge. */
export function fleeBombs(b: Brain): boolean {
  const g = b.game, me = b.me;
  if (b.isImp || !me.alive) return false;
  const bomb = g.bombs.find((q) => Math.hypot(q.x - me.x, q.y - me.y) < BOMB_RADIUS + 50 && g.canSeePoint(me, q.x, q.y));
  if (!bomb) return false;
  if (b.goal?.g !== 'walk' || b.goal.why !== 'escape') {
    const away = [...ROOMS.map((r) => roomCenter(r.id)), ...STATIONS]
      .filter((c) => Math.hypot(c.x - bomb.x, c.y - bomb.y) > BOMB_RADIUS * 1.8)
      .sort((a, c) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(c.x - me.x, c.y - me.y))[0];
    if (away) b.goal = { g: 'walk', x: away.x, y: away.y, why: 'escape' };
  }
  return true;
}

/** Called a few times a second. True if the role already decided what to do now. */
export function playRole(b: Brain): boolean {
  const g = b.game, me = b.me, rng = b.rng;
  const perk = me.perk;
  if (!perk) return false;
  const ready = me.abilityCd <= 0 && me.abilityLeft <= 0;
  const dist = (p: { x: number; y: number }) => Math.hypot(p.x - me.x, p.y - me.y);
  const near = b.visible.filter((p) => !p.vent && dist(p) <= ABILITY_RANGE && g.nav.los(me.x, me.y, p.x, p.y));
  const use = (target?: number) => g.action(b.id, { t: 'ability', target });
  const byTrust = (list: Player[]) => [...list].sort((x, y) => b.suspicion(x) - b.suspicion(y));

  // a trick seen is as good as a confession
  const watched = b.visible.some((p) => p.role !== 'imp');

  // change back where nobody looks, as soon as the trick has paid off
  if ((perk === 'shifter' || perk === 'phantom') && me.abilityLeft > 0 && (me.vent || !watched)) {
    const spent = roleDef(perk).duration! - me.abilityLeft;
    if (spent > 4 && (perk === 'phantom' || me.killCd > 8 || me.abilityLeft < 6) && use()) return false;
  }
  // about to change back in front of people: get out of sight first
  if ((perk === 'shifter' || perk === 'phantom') && me.abilityLeft > 0 && me.abilityLeft < 5 && watched) {
    if (b.goal?.g !== 'vent' && b.goal?.g !== 'fake') b.planEscape();
    return true;
  }

  switch (perk) {
    case 'medic':
      if (ready && me.charges > 0 && near.length && rng.chance(0.05)) use(byTrust(near)[0].id);
      break;
    case 'tracker': {
      if (me.abilityLeft > 0 && me.mark !== null) {
        // the tracker's screen shows them, so this counts as having seen them
        const t = g.player(me.mark);
        if (t?.alive) b.mem.see(t.id, placeAt(t.x, t.y).room, g.time, t.x, t.y, []);
      } else if (ready && near.length && rng.chance(0.06)) use(byTrust(near)[near.length - 1].id);
      break;
    }
    case 'seer': {
      const unknown = near.filter((p) => !b.mem.cleared.has(p.id) && !b.mem.certain(p.id));
      if (ready && me.charges > 0 && unknown.length && rng.chance(b.suspicion(byTrust(unknown)[unknown.length - 1]) > 0.5 ? 0.3 : 0.03)) use(byTrust(unknown)[unknown.length - 1].id);
      break;
    }
    case 'scientist':
      if (me.abilityLeft > 0) {
        const news = g.players.some((p) => !p.alive && !p.left && !g.knownDead.has(p.id) && !b.learnedDead.has(p.id));
        for (const p of g.players) if (!p.alive) b.learnedDead.add(p.id);
        if (news && me.emergencies > 0 && rng.chance(0.6)) b.wantsButton = true;
      } else if (ready && rng.chance(0.02)) use();
      break;
    case 'sprinter':
      if (ready && b.goal?.g === 'walk' && (b.goal.why === 'escape' || b.goal.why === 'button')) use();
      break;
    case 'survivor':
      if (ready && me.charges > 0 && near.length === 1 && rng.chance(0.05)) use();
      break;
    case 'angel':
      if (ready) {
        const living = b.visible.filter((p) => p.alive);
        if (near.length && rng.chance(0.08)) use(byTrust(near)[0].id);
        else if (living.length && b.goal?.g !== 'follow' && !me.tasks.some((t) => !t.done) && rng.chance(0.05)) b.goal = { g: 'follow', target: rng.pick(living).id, until: g.time + 8 };
      }
      break;
    case 'mechanic':
      if (ready && !me.vent && !b.visible.length && b.goal?.g !== 'vent' && b.goal?.g !== 'task' && rng.chance(0.02)) {
        const v = VENTS.find((q) => dist(q) < 150);
        if (v) b.goal = { g: 'vent', vent: v.id, stage: 0, until: g.time + 5 };
      }
      break;
    case 'sheriff': {
      if (me.killCd > 0) break;
      // shoots only what it is sure of
      const target = b.visible.find((p) => !p.vent && (b.mem.certain(g.apparentId(p)) || b.suspicion(p) > (g.settings.difficulty === 'easy' ? 3 : 4.6)));
      if (!target) break;
      if (dist(target) <= KILL_RANGES[g.settings.killDistance] && g.nav.los(me.x, me.y, target.x, target.y)) g.action(b.id, { t: 'kill', target: target.id });
      else if (b.goal?.g !== 'follow' || b.goal.target !== target.id) b.goal = { g: 'follow', target: target.id, until: g.time + 6 };
      return true;
    }
    case 'jester':
      // hang around people and look as if up to something
      if (b.visible.length && b.goal?.g !== 'follow' && rng.chance(0.03)) {
        b.goal = { g: 'follow', target: rng.pick(b.visible).id, until: g.time + rng.range(4, 9) };
      }
      break;

    // ---- saboteurs
    case 'shifter':
      if (ready && !watched && me.killCd < 8 && rng.chance(0.12)) {
        const faces = g.living().filter((p) => p.role !== 'imp' && !b.visible.includes(p));
        if (faces.length) use(rng.pick(faces).id);
      }
      break;
    case 'phantom':
      // slip away after a takedown nobody saw
      if (ready && !watched && b.lastKill && g.time - b.lastKill.t < 2.5) use();
      break;
    case 'cleaner': {
      if (!ready || watched || !b.lastKill || g.time - b.lastKill.t > 6) break;
      const body = g.bodies.find((q) => q.id === b.lastKill!.victim);
      if (body && dist(body) <= ABILITY_RANGE) use(body.id);
      break;
    }
    case 'camo':
      if (ready && me.killCd < 2 && b.visible.filter((p) => p.role !== 'imp').length >= 2 && rng.chance(0.2)) use();
      break;
    case 'bomber': {
      if (!ready) break;
      const crowd = b.visible.filter((p) => p.role !== 'imp' && dist(p) < BOMB_RADIUS * 0.7).length;
      const friend = b.visible.some((p) => p.role === 'imp' && dist(p) < BOMB_RADIUS);
      if (!friend && (crowd >= 2 || (crowd === 1 && rng.chance(0.03))) && use()) { b.planEscape(); return true; }
      break;
    }
    case 'gagger': {
      const marks = near.filter((p) => p.role !== 'imp');
      if (ready && me.mark === null && marks.length && rng.chance(0.08)) use(rng.pick(marks).id);
      break;
    }
  }
  return false;
}
