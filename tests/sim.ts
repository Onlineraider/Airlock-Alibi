// Headless matches with bots only: exercises the rules and the AI and reports
// balance figures. Usage: node tools/test.mjs [matches]
// SIGHT=3d plays the same matches by flashlight, HIDE_ROLES=none|mix|chaos picks
// the special roles of hide and seek.
import { Game } from '../shared/game';
import { BotDirector } from '../shared/bots/director';
import { DEFAULT_SETTINGS, PERSONALITIES, COLORS, sanitizeSettings } from '../shared/constants';
import { BUTTON, STATIONS } from '../shared/map';
import { HIDE_PRESETS } from '../shared/roles';
import type { Difficulty, Lang, PlayerSpec, ViewMode } from '../shared/types';

const view: ViewMode = process.env.SIGHT === '3d' ? '3d' : '2d';

export interface MatchResult {
  winner: string; why: string; seconds: number; meetings: number; kills: number; ejectImp: number; ejectCrew: number; skips: number;
  chat: string[]; stuck: number; tasks: number;
}

export function playMatch(opts: { seed: number; players: number; impostors: number; difficulty: Difficulty; lang?: Lang; keepChat?: boolean }): MatchResult {
  const settings = sanitizeSettings({ impostors: opts.impostors, difficulty: opts.difficulty, view }, DEFAULT_SETTINGS);
  const specs: PlayerSpec[] = Array.from({ length: opts.players }, (_, i) => ({
    id: i + 1, name: COLORS[i].en, color: i, isBot: true, personality: PERSONALITIES[(i + opts.seed) % PERSONALITIES.length],
  }));
  const game = new Game({ settings, players: specs, lang: opts.lang ?? 'en', seed: opts.seed });
  const director = new BotDirector(game);
  const res: MatchResult = { winner: 'none', why: '', seconds: 0, meetings: 0, kills: 0, ejectImp: 0, ejectCrew: 0, skips: 0, chat: [], stuck: 0, tasks: 0 };
  game.on((e) => {
    if (e.type === 'eject') {
      if (e.id === null) res.skips++;
      else if (game.player(e.id)!.role === 'imp') res.ejectImp++;
      else res.ejectCrew++;
    }
    if (opts.keepChat && e.type === 'meeting') res.chat.push(`--- meeting (${e.reason}) called by ${game.player(e.caller)!.name}${e.bodyRoom ? ' body in ' + e.bodyRoom : ''} @${game.time.toFixed(0)}s`);
    if (opts.keepChat && e.type === 'chat') res.chat.push(`${game.player(e.msg.from)!.name}${game.player(e.msg.from)!.role === 'imp' ? '*' : ''}: ${e.msg.text}`);
    if (opts.keepChat && e.type === 'eject') res.chat.push(`=> ejected ${e.id === null ? 'nobody' : game.player(e.id)!.name + ' (' + game.player(e.id)!.role + ')'}`);
    if (opts.keepChat && e.type === 'kill') res.chat.push(`(kill ${game.player(e.killer)?.name ?? 'unknown'} -> ${game.player(e.victim)!.name} @${game.time.toFixed(0)}s)`);
  });
  const dt = 0.05;
  const track = new Map<number, { x: number; y: number; t: number }>();
  while (!game.over && game.time < 900) {
    game.step(dt);
    director.step(dt);
    if (game.phase === 'play' && Math.round(game.time / dt) % 200 === 0) {
      // a bot that has not moved for 10 s while it has somewhere to go is stuck
      for (const p of game.players) {
        const b = director.brains.get(p.id)!;
        const prev = track.get(p.id);
        const g = b.goal;
        const travelling = g && (g.g === 'walk' || (g.g === 'task' && !g.until) || (g.g === 'fake' && !g.until));
        if (p.alive && prev && travelling && game.time - prev.t < 11 && Math.hypot(prev.x - p.x, prev.y - p.y) < 3) res.stuck++;
        track.set(p.id, { x: p.x, y: p.y, t: game.time });
      }
    }
  }
  res.winner = game.over?.winner ?? 'none';
  res.why = game.over?.why ?? 'unfinished';
  res.seconds = game.time;
  res.meetings = game.stats.meetings;
  res.kills = game.stats.kills;
  res.tasks = game.progress();
  return res;
}

/** Hide and seek with bots only: who wins, how long, how much gets caught. */
function playHide(seed: number, players: number, difficulty: Difficulty) {
  const roles = HIDE_PRESETS.find((p) => p.id === (process.env.HIDE_ROLES || 'mix'))!.roles;
  const settings = sanitizeSettings({ mode: 'hide', difficulty, view, hideRoles: roles }, DEFAULT_SETTINGS);
  const specs: PlayerSpec[] = Array.from({ length: players }, (_, i) => ({ id: i + 1, name: COLORS[i].en, color: i, isBot: true, personality: PERSONALITIES[(i + seed) % PERSONALITIES.length] }));
  const game = new Game({ settings, players: specs, lang: 'en', seed });
  const director = new BotDirector(game);
  const r = { winner: 'none', why: 'unfinished', seconds: 0, caught: 0, vents: 0, cut: 0, early: 0, stuck: 0 };
  game.on((e) => {
    if (e.type === 'caught') { r.caught++; if (game.time < 30) r.early++; }
    if (e.type === 'vent' && e.enter) r.vents++;
    if (e.type === 'timeCut') r.cut += e.seconds;
    if (e.type === 'meeting' || e.type === 'sabotage') throw new Error(`${e.type} in hide and seek`);
  });
  const dt = 0.05, track = new Map<number, { x: number; y: number }>();
  let ticks = 0;
  while (!game.over && game.time < 600) {
    game.step(dt);
    director.step(dt);
    if (++ticks % 100 === 0 && game.headStart <= 0) {
      for (const p of game.players) {
        const goal = director.brains.get(p.id)!.goal;
        const prev = track.get(p.id);
        if (p.alive && !p.vent && prev && goal?.g === 'walk' && Math.hypot(prev.x - p.x, prev.y - p.y) < 3) r.stuck++;
        track.set(p.id, { x: p.x, y: p.y });
      }
    }
  }
  r.winner = game.over?.winner ?? 'none';
  r.why = game.over?.why ?? 'unfinished';
  r.seconds = game.time;
  return r;
}

/** 2d shows everything around you, 3d only the cone of your flashlight. */
function checkSight() {
  const fails: string[] = [];
  for (const mode of ['2d', '3d'] as ViewMode[]) {
    const settings = sanitizeSettings({ view: mode, impostors: 1 }, DEFAULT_SETTINGS);
    const specs: PlayerSpec[] = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, name: COLORS[i].en, color: i, isBot: false, personality: PERSONALITIES[i] }));
    const game = new Game({ settings, players: specs, lang: 'en', seed: 7 });
    while (game.phase !== 'play') game.step(0.05);
    const [me, other] = game.players;
    const expect = (label: string, dx: number, aim: number, seen: boolean) => {
      me.x = BUTTON.x; me.y = BUTTON.y + 120; other.x = me.x + dx; other.y = me.y;
      game.action(me.id, { t: 'aim', a: aim });
      const got = game.viewFor(me.id).players.find((p) => p.id === other.id)!.visible;
      if (got !== seen) fails.push(`${mode}: ${label}`);
    };
    const lit = mode === '3d';
    expect('somebody ahead is seen', 200, 0, true);
    expect('somebody behind', 200, Math.PI, !lit);
    expect('somebody far to the side', 200, Math.PI / 2, !lit);
    expect('somebody right behind you is noticed', 50, Math.PI, true);
    if (game.viewFor(me.id).flashlight !== lit) fails.push(`${mode}: the view says which mode it is`);
    me.alive = false;
    expect('ghosts see all around', 200, Math.PI, true);
  }
  if (fails.length) throw new Error(`sight: ${fails.join(', ')}`);
  console.log('sight: all around in 2d, a cone in 3d');
}

/** Bots must not move like route planners, or nobody can catch them or get away. */
function checkGait() {
  const took: Record<string, number> = {};
  for (const difficulty of ['easy', 'normal', 'hard'] as Difficulty[]) {
    const settings = sanitizeSettings({ difficulty, impostors: 1 }, DEFAULT_SETTINGS);
    const specs: PlayerSpec[] = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, name: COLORS[i].en, color: i, isBot: true, personality: PERSONALITIES[i] }));
    const game = new Game({ settings, players: specs, lang: 'en', seed: 11 });
    const director = new BotDirector(game);
    while (game.phase !== 'play') game.step(0.05);
    const brain = director.brains.get(1)! as unknown as { moveTo(x: number, y: number, dt: number): boolean };
    const me = game.players[0];
    let real = 0, ideal = 0;
    for (let k = 0; k < 24; k++) {
      const goal = STATIONS[(k * 7 + 3) % STATIONS.length];
      const path = game.nav.path(me.x, me.y, goal.x, goal.y);
      if (path.length < 2) continue;
      ideal += path.reduce((a, p, i) => a + Math.hypot(p.x - (path[i - 1] ?? me).x, p.y - (path[i - 1] ?? me).y), 0) / game.speedOf(me);
      let t = 0;
      while (!brain.moveTo(goal.x, goal.y, 0.05) && t < 60) { game.time += 0.05; t += 0.05; }
      if (t >= 60) throw new Error(`gait: a ${difficulty} bot never arrived`);
      real += t;
    }
    took[difficulty] = real / ideal;
  }
  const { easy, normal, hard } = took;
  if (!(hard < normal && normal < easy && normal > 1.1 && hard < 1.15)) throw new Error(`gait: ${JSON.stringify(took)}`);
  console.log(`gait: time against the ideal route: easy ${easy.toFixed(2)}x, normal ${normal.toFixed(2)}x, hard ${hard.toFixed(2)}x`);
}

const n = Number(process.argv[2] ?? 30);
if (process.argv[3] !== 'chat') { checkSight(); checkGait(); }
if (process.argv[3] === 'chat') {
  const r = playMatch({ seed: n, players: 8, impostors: 2, difficulty: 'hard', keepChat: true, lang: (process.argv[4] as Lang) ?? 'en' });
  console.log(r.chat.join('\n'));
  console.log(r.winner, r.why, Math.round(r.seconds), 's');
} else if (process.argv[3] !== 'classic-only') {
  for (const difficulty of ['easy', 'normal', 'hard'] as Difficulty[]) {
    for (const players of [5, 8, 10, 12]) {
      const rs = Array.from({ length: n }, (_, i) => playHide(5000 + i * 3571, players, difficulty));
      const avg = (f: (r: (typeof rs)[number]) => number) => (rs.reduce((a, r) => a + f(r), 0) / rs.length).toFixed(1);
      const why: Record<string, number> = {};
      for (const r of rs) why[`${r.winner}:${r.why}`] = (why[`${r.winner}:${r.why}`] ?? 0) + 1;
      console.log(`hide ${difficulty.padEnd(6)} ${players}p  hiders ${Math.round((rs.filter((r) => r.winner === 'crew').length / n) * 100)}%  len ${avg((r) => r.seconds)}s  caught ${avg((r) => r.caught)}/${players - 1}  early ${avg((r) => r.early)}  vents ${avg((r) => r.vents)}  cut ${avg((r) => r.cut)}s  stuck ${avg((r) => r.stuck)}  ${JSON.stringify(why)}`);
    }
  }
}
if (process.argv[3] !== 'chat' && process.argv[3] !== 'hide-only') {
  const combos: [number, number][] = [[5, 1], [8, 2], [10, 2], [12, 3]];
  for (const difficulty of ['easy', 'normal', 'hard'] as Difficulty[]) {
    for (const [players, impostors] of combos) {
      const rs = Array.from({ length: n }, (_, i) => playMatch({ seed: 1000 + i * 7919, players, impostors, difficulty }));
      const avg = (f: (r: MatchResult) => number) => (rs.reduce((a, r) => a + f(r), 0) / rs.length).toFixed(1);
      const why: Record<string, number> = {};
      for (const r of rs) why[`${r.winner}:${r.why}`] = (why[`${r.winner}:${r.why}`] ?? 0) + 1;
      const ei = rs.reduce((a, r) => a + r.ejectImp, 0), ec = rs.reduce((a, r) => a + r.ejectCrew, 0);
      console.log(`${difficulty.padEnd(6)} ${players}p/${impostors}i  crew ${Math.round((rs.filter((r) => r.winner === 'crew').length / n) * 100)}%  len ${avg((r) => r.seconds)}s  meet ${avg((r) => r.meetings)}  kills ${avg((r) => r.kills)}  ejects imp/crew ${ei}/${ec} skips ${avg((r) => r.skips)}  tasks ${avg((r) => r.tasks)}  stuck ${avg((r) => r.stuck)}  ${JSON.stringify(why)}`);
    }
  }
}
