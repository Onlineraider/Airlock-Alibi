// Checks every special role against the rules it promises, then lets bots play
// many matches with all of them switched on, up to fifteen in a lobby.
import { Game } from '../shared/game';
import { BotDirector } from '../shared/bots/director';
import { CAMO_COLOR, COLORS, DEFAULT_SETTINGS, PERSONALITIES, sanitizeSettings } from '../shared/constants';
import { BUTTON } from '../shared/map';
import { ROLE_IDS, ROLE_PRESETS, type RoleId } from '../shared/roles';
import type { Difficulty, GameEvent, Player, PlayerSpec, Settings } from '../shared/types';

const fails: string[] = [];
let checks = 0;
function expect(label: string, ok: boolean) { checks++; if (!ok) fails.push(label); }

const specs = (n: number, extra: Partial<PlayerSpec> = {}): PlayerSpec[] =>
  Array.from({ length: n }, (_, i) => ({ id: i + 1, name: COLORS[i].en, color: i, isBot: true, personality: PERSONALITIES[i % PERSONALITIES.length], ...extra }));

/** A running match with hand-dealt roles: player 1 is the saboteur, everybody stands apart. */
function table(n = 7, over: Partial<Settings> = {}) {
  const settings = sanitizeSettings({ impostors: 1, ...over }, DEFAULT_SETTINGS);
  const game = new Game({ settings, players: specs(n, { isBot: false }), lang: 'en', seed: 11 });
  while (game.phase !== 'play') game.step(0.05);
  const events: { e: GameEvent; to: number[] | null }[] = [];
  game.on((e, to) => events.push({ e, to }));
  const [imp] = game.players.filter((p) => p.role === 'imp');
  const crew = game.players.filter((p) => p.role === 'crew');
  const put = (p: Player, dx: number, dy = 0) => { p.x = BUTTON.x + dx; p.y = BUTTON.y + 120 + dy; };
  game.players.forEach((p, i) => put(p, -420 + i * 5, 260));
  const ready = (p: Player, perk?: RoleId) => { if (perk) p.perk = perk; p.abilityCd = 0; p.abilityLeft = 0; p.killCd = 0; p.charges = 3; };
  const run = (seconds: number) => { for (let t = 0; t < seconds; t += 0.05) game.step(0.05); };
  const seenBy = (viewer: Player, target: Player) => game.viewFor(viewer.id).players.find((p) => p.id === target.id)!;
  return { game, imp, crew, events, put, ready, run, seenBy };
}

function rules() {
  { // medic
    const t = table(); const [medic, victim] = t.crew;
    t.put(medic, 0); t.put(victim, 40); t.put(t.imp, 70); t.ready(medic, 'medic'); t.ready(t.imp);
    expect('medic can shield', t.game.action(medic.id, { t: 'ability', target: victim.id }));
    t.game.action(t.imp.id, { t: 'kill', target: victim.id });
    expect('the shield holds', victim.alive && t.imp.killCd > 0);
    expect('the medic hears about it', medic.intel.some((i) => i.k === 'shieldHeld'));
  }
  { // sheriff
    const t = table(); const [sheriff, mate] = t.crew;
    t.put(sheriff, 0); t.put(mate, 40); t.ready(sheriff, 'sheriff');
    t.game.action(sheriff.id, { t: 'kill', target: mate.id });
    expect('a sheriff who hits crew goes', !sheriff.alive && mate.alive);
    const u = table(); const [s2] = u.crew;
    u.put(s2, 0); u.put(u.imp, 40); u.ready(s2, 'sheriff');
    u.game.action(s2.id, { t: 'kill', target: u.imp.id });
    expect('a sheriff can take out a saboteur', !u.imp.alive && u.game.over?.winner === 'crew');
  }
  { // vampire
    const t = table(); const [victim] = t.crew;
    t.put(t.imp, 0); t.put(victim, 40); t.ready(t.imp, 'vampire');
    t.game.action(t.imp.id, { t: 'kill', target: victim.id });
    expect('a bite takes a while', victim.alive);
    t.run(9);
    expect('and then it works', !victim.alive && t.game.bodies.some((b) => b.id === victim.id));
  }
  { // doppelganger
    const t = table(); const [watcher, face] = t.crew;
    t.put(t.imp, 0); t.put(watcher, 60); t.ready(t.imp, 'shifter');
    t.game.action(t.imp.id, { t: 'ability', target: face.id });
    const v = t.seenBy(watcher, t.imp);
    expect('a doppelganger wears the other face', v.name === face.name && v.color === face.color);
    t.ready(t.imp); t.imp.abilityLeft = 5; t.put(t.imp, 20);
    t.events.length = 0;
    const prey = t.crew[2]; t.put(prey, 40);
    t.game.action(t.imp.id, { t: 'kill', target: prey.id });
    expect('witnesses blame the face', t.events.some((x) => x.e.type === 'kill' && x.e.killer === face.id && x.to!.includes(watcher.id)));
    t.run(20);
    expect('the disguise ends', t.seenBy(watcher, t.imp).name !== face.name);
  }
  { // camouflage
    const t = table(); const [watcher] = t.crew;
    t.put(t.imp, 0); t.put(watcher, 60); t.ready(t.imp, 'camo');
    t.game.action(t.imp.id, { t: 'ability' });
    const v = t.seenBy(watcher, t.imp);
    expect('jammed suits all look alike', v.color === CAMO_COLOR && v.name === '???' && t.game.viewFor(watcher.id).camo);
    t.run(13);
    expect('and recover', t.seenBy(watcher, t.imp).name === t.imp.name);
  }
  { // phantom
    const t = table(); const [watcher] = t.crew;
    t.put(t.imp, 0); t.put(watcher, 60); t.ready(t.imp, 'phantom');
    t.game.action(t.imp.id, { t: 'ability' });
    expect('a phantom cannot be seen', !t.seenBy(watcher, t.imp).visible);
    expect('nor can it zap', !t.game.action(t.imp.id, { t: 'kill', target: watcher.id }));
    t.run(10);
    expect('it comes back', t.seenBy(watcher, t.imp).visible);
  }
  { // bomber
    const t = table(); const [near, far] = t.crew;
    t.put(t.imp, 0); t.put(near, 50); t.put(far, 400); t.ready(t.imp, 'bomber');
    t.game.action(t.imp.id, { t: 'ability' });
    expect('the charge is visible', t.game.viewFor(near.id).bombs.length === 1);
    t.run(7);
    expect('it takes out who stayed', !near.alive && far.alive && t.imp.alive);
  }
  { // cleaner
    const t = table(); const [victim] = t.crew;
    t.put(t.imp, 0); t.put(victim, 40); t.ready(t.imp, 'cleaner');
    t.game.action(t.imp.id, { t: 'kill', target: victim.id });
    expect('a body can be cleaned away', t.game.action(t.imp.id, { t: 'ability', target: victim.id }) && !t.game.bodies.length);
  }
  { // silencer, meeting
    const t = table(); const [quiet] = t.crew;
    t.put(t.imp, 0); t.put(quiet, 40); t.ready(t.imp, 'gagger');
    t.game.action(t.imp.id, { t: 'ability', target: quiet.id });
    const caller = t.crew[1]; caller.x = BUTTON.x; caller.y = BUTTON.y + 40;
    t.game.emergencyCd = 0;
    t.game.action(caller.id, { t: 'meeting' });
    t.run(4);
    expect('the silenced cannot chat', !t.game.action(quiet.id, { t: 'chat', text: 'hello' }));
    expect('others can', t.game.action(caller.id, { t: 'chat', text: 'hello' }));
  }
  { // mayor and anonymous votes
    const t = table(7, { anonymousVotes: true, discussionTime: 0 }); const [mayor, other] = t.crew;
    mayor.perk = 'mayor';
    mayor.x = BUTTON.x; mayor.y = BUTTON.y + 40; t.game.emergencyCd = 0;
    t.game.action(mayor.id, { t: 'meeting' });
    t.run(4);
    t.game.action(mayor.id, { t: 'vote', target: t.imp.id });
    t.game.action(t.imp.id, { t: 'vote', target: mayor.id });
    for (const p of t.game.living()) if (p !== mayor && p !== t.imp) t.game.action(p.id, { t: 'vote', target: -1 });
    const m = t.game.viewFor(other.id).meeting!;
    expect('anonymous votes hide who voted', Object.values(m.votes).filter((v) => v !== -2).length === 1);
    expect('but count, the mayor twice', m.tally![t.imp.id] === 2 && m.tally![mayor.id] === 1);
  }
  const eject = (t: ReturnType<typeof table>, target: Player, caller: Player) => {
    caller.x = BUTTON.x; caller.y = BUTTON.y + 40; t.game.emergencyCd = 0; caller.emergencies = 1;
    t.game.action(caller.id, { t: 'meeting' });
    while (t.game.phase !== 'vote') t.game.step(0.05);
    for (const p of t.game.living()) t.game.action(p.id, { t: 'vote', target: target.id });
    while ((t.game.phase as string) !== 'play' && !t.game.over) t.game.step(0.05);
  };
  { // jester
    const t = table(); const [jester, caller] = t.crew;
    jester.perk = 'jester';
    eject(t, jester, caller);
    expect('an ejected jester wins alone', t.game.over?.winner === 'jester' && t.game.over.winners.join() === String(jester.id));
  }
  { // hangman
    const t = table(); const [hang, mark, caller] = t.crew;
    hang.perk = 'hangman'; hang.mark = mark.id;
    eject(t, mark, caller);
    expect('the hangman wins with the mark', t.game.over?.winner === 'hangman' && t.game.over.winners.join() === String(hang.id));
    const u = table(); const [h2, m2] = u.crew;
    h2.perk = 'hangman'; h2.mark = m2.id;
    u.put(u.imp, 0); u.put(m2, 40); u.ready(u.imp);
    u.game.action(u.imp.id, { t: 'kill', target: m2.id });
    expect('a mark lost otherwise makes a jester', h2.perk === 'jester');
  }
  { // lovers
    const t = table(); const [a, b] = t.crew;
    a.love = b.id; b.love = a.id;
    t.put(t.imp, 0); t.put(a, 40); t.ready(t.imp);
    t.game.action(t.imp.id, { t: 'kill', target: a.id });
    expect('lovers go together', !a.alive && !b.alive);
    const u = table(5); const [c, d, e, f] = u.crew;
    c.love = d.id; d.love = c.id;
    u.put(u.imp, 0); u.put(e, 40); u.ready(u.imp);
    u.game.action(u.imp.id, { t: 'kill', target: e.id });
    expect('no early win', !u.game.over);
    u.put(f, 40); u.put(u.imp, 0); u.ready(u.imp);
    u.game.action(u.imp.id, { t: 'kill', target: f.id });
    expect('lovers among the last three win', u.game.over?.winner === 'lovers' && u.game.over.winners.length === 2);
  }
  { // lone wolf
    const t = table(5); const [wolf, a, b] = t.crew;
    wolf.perk = 'wolf';
    t.put(t.imp, 0); t.put(wolf, 40); t.ready(wolf);
    t.game.action(wolf.id, { t: 'kill', target: t.imp.id });
    expect('the game goes on while the wolf hunts', !t.imp.alive && !t.game.over);
    for (const v of [a, b]) { t.put(wolf, 0); t.put(v, 40); t.ready(wolf); t.game.action(wolf.id, { t: 'kill', target: v.id }); }
    expect('the wolf wins among the last two', t.game.over?.winner === 'wolf');
  }
  { // survivor
    const t = table(); const [surv] = t.crew;
    t.put(t.imp, 40); t.put(surv, 0); t.ready(surv, 'survivor'); t.ready(t.imp);
    t.game.action(surv.id, { t: 'ability' });
    t.game.action(t.imp.id, { t: 'kill', target: surv.id });
    expect('the vest holds', surv.alive);
  }
  { // angel
    const t = table(); const [ghost, ward] = t.crew;
    ghost.alive = false; t.ready(ghost, 'angel');
    t.put(ghost, 0); t.put(ward, 40); t.put(t.imp, 70); t.ready(t.imp);
    expect('a ghost can protect', t.game.action(ghost.id, { t: 'ability', target: ward.id }));
    t.game.action(t.imp.id, { t: 'kill', target: ward.id });
    expect('the protection holds', ward.alive);
  }
  { // mechanic, scientist, tracker, seer, sprinter, lamp bearer
    const t = table(); const [p, q] = t.crew;
    t.ready(p, 'mechanic');
    p.x = t.game.players[0].x;
    t.ready(p, 'sprinter');
    const slow = t.game.speedOf(p);
    t.game.action(p.id, { t: 'ability' });
    expect('a sprint is faster', t.game.speedOf(p) > slow * 1.3);
    t.ready(p, 'scientist');
    t.game.action(p.id, { t: 'ability' });
    expect('vitals list everybody', Object.keys(t.game.viewFor(p.id).you.vitals ?? {}).length === 7);
    t.put(p, 0); t.put(q, 50); t.ready(p, 'tracker');
    t.game.action(p.id, { t: 'ability', target: q.id });
    t.put(q, 600);
    expect('a tagged player stays on the screen', t.game.viewFor(p.id).you.track?.x === Math.round(q.x));
    t.put(p, 0); t.put(t.imp, 50); t.ready(p, 'seer');
    t.game.action(p.id, { t: 'ability', target: t.imp.id });
    expect('the seer senses a saboteur', p.intel.some((i) => i.k === 'sensedEvil'));
    const plain = t.game.visionOf(q);
    q.perk = 'lighter';
    expect('the lamp bearer sees further', t.game.visionOf(q) > plain);
  }
  { // siren and bait
    const t = table(); const [s, bait] = t.crew;
    s.perk = 'siren'; bait.perk = 'bait';
    t.put(t.imp, 0); t.put(s, 40); t.ready(t.imp);
    t.game.action(t.imp.id, { t: 'kill', target: s.id });
    expect('the siren sounds', t.events.some((x) => x.e.type === 'alert') && t.game.viewFor(bait.id).alerts.length === 1);
    t.put(t.imp, 0); t.put(bait, 40); t.ready(t.imp);
    t.game.action(t.imp.id, { t: 'kill', target: bait.id });
    t.run(1.5);
    expect('the bait gets reported', t.game.phase !== 'play' && t.game.meeting?.caller === t.imp.id);
  }
  { // host settings
    const t = table(7, { taskBar: 'never', sabotage: false, vents: false, killDistance: 'long' });
    expect('no task bar', t.game.viewFor(1).taskProgress === -1);
    expect('no sabotage', !t.game.action(t.imp.id, { t: 'sabotage', kind: 'lights' }));
    expect('long reach', t.game.viewFor(1).you.killRange > 90);
    const g = new Game({ settings: sanitizeSettings({ commonTasks: 2, longTasks: 1, shortTasks: 2, impostors: 3 }, DEFAULT_SETTINGS), players: specs(15), lang: 'en', seed: 3 });
    expect('fifteen fit in', g.players.length === 15 && g.players.filter((p) => p.role === 'imp').length === 3);
    expect('everybody has a seat of their own', new Set(g.players.map((p) => `${p.x},${p.y}`)).size === 15);
    expect('task counts follow the settings', g.players.every((p) => p.tasks.length === 5));
    const common = g.players[0].tasks.map((x) => x.type).filter((type) => g.players.every((p) => p.tasks.some((y) => y.type === type)));
    expect('common tasks are common', common.length >= 2);
  }
}

function soak(n: number) {
  const mixes = [
    ...ROLE_PRESETS.filter((p) => p.id !== 'none').map((p) => ({ id: p.id, roles: p.roles, neutrals: p.neutrals })),
    { id: 'every role at 100%', roles: Object.fromEntries(ROLE_IDS.map((id) => [id, [1, 100]])), neutrals: 3 },
  ];
  const used = new Set<string>();
  for (const mix of mixes) {
    for (const [players, impostors, difficulty] of [[6, 1, 'normal'], [10, 2, 'hard'], [15, 3, 'normal']] as [number, number, Difficulty][]) {
      const wins: Record<string, number> = {};
      let seconds = 0, unfinished = 0;
      for (let i = 0; i < n; i++) {
        const settings = sanitizeSettings({ impostors, difficulty, roles: mix.roles, maxNeutrals: mix.neutrals, view: process.env.SIGHT === '3d' ? '3d' : '2d' }, DEFAULT_SETTINGS);
        const game = new Game({ settings, players: specs(players), lang: i % 2 ? 'de' : 'en', seed: 4000 + i * 977 + players });
        const director = new BotDirector(game);
        for (const p of game.players) if (p.perk) used.add(`dealt ${p.perk}`);
        game.on((e) => {
          if (e.type === 'ability') used.add(e.role);
          if (e.type === 'boom') used.add('boom');
          if (e.type === 'blocked') used.add('blocked');
          if (e.type === 'chat' && /\{|\}|undefined|\?\?\?/.test(e.msg.text)) fails.push(`odd chat line: ${e.msg.text}`);
        });
        while (!game.over && game.time < 900) {
          game.step(0.05);
          director.step(0.05);
          // every view has to be buildable at any moment
          if (Math.round(game.time * 20) % 100 === 0) for (const p of game.players) game.viewFor(p.id);
        }
        if (!game.over) unfinished++;
        else wins[game.over.winner] = (wins[game.over.winner] ?? 0) + 1;
        seconds += game.time;
      }
      console.log(`roles ${mix.id.padEnd(19)} ${players}p/${impostors}i  ${JSON.stringify(wins)}  len ${Math.round(seconds / n)}s  unfinished ${unfinished}`);
      expect(`${mix.id} ${players}p: matches finish`, unfinished <= Math.max(1, n * 0.05));
    }
  }
  console.log('seen in play:', [...used].filter((u) => !u.startsWith('dealt')).sort().join(', '));
  const dealt = [...used].filter((u) => u.startsWith('dealt')).length;
  console.log(`dealt ${dealt} different roles`);
}

rules();
soak(Number(process.argv[2] ?? 12));
console.log(`roles: ${checks - fails.length}/${checks} checks passed`);
if (fails.length) { console.error('FAILED:\n' + [...new Set(fails)].slice(0, 30).join('\n')); process.exit(1); }
