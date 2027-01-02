// Checks every special role against the rules it promises, then lets bots play
// many matches with all of them switched on, up to fifteen in a lobby.
import { Game } from '../shared/game';
import { BotDirector } from '../shared/bots/director';
import { CAMO_COLOR, COLORS, DEFAULT_SETTINGS, PERSONALITIES, sanitizeSettings } from '../shared/constants';
import { BUTTON } from '../shared/map';
import { HIDE_PRESETS, ROLE_IDS, ROLE_PRESETS, roleDef, type RoleId } from '../shared/roles';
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

/** A hide and seek round past the head start: player 1 may be anybody, everybody stands apart. */
function den(over: Partial<Settings> = {}, n = 7) {
  const settings = sanitizeSettings({ mode: 'hide', hideRoles: {}, ...over }, DEFAULT_SETTINGS);
  const game = new Game({ settings, players: specs(n, { isBot: false }), lang: 'en', seed: 11 });
  while (game.phase !== 'play') game.step(0.05);
  game.headStart = 0;
  const events: { e: GameEvent; to: number[] | null }[] = [];
  game.on((e, to) => events.push({ e, to }));
  const seeker = game.seeker()!;
  const hiders = game.players.filter((p) => p.role === 'crew');
  const put = (p: Player, dx: number, dy = 0) => { p.x = BUTTON.x + dx; p.y = BUTTON.y + 120 + dy; };
  game.players.forEach((p, i) => put(p, -420 + i * 5, 260));
  const ready = (p: Player, perk?: RoleId) => { if (perk) { p.perk = perk; p.charges = roleDef(perk).charges ?? 0; } p.abilityCd = 0; p.abilityLeft = 0; p.killCd = 0; };
  const run = (seconds: number) => { for (let t = 0; t < seconds; t += 0.05) game.step(0.05); };
  const use = (p: Player) => game.action(p.id, { t: 'ability' });
  const catching = (id: number) => game.action(seeker.id, { t: 'kill', target: id });
  const hd = (p: Player) => game.viewFor(p.id).hide!;
  const seenBy = (viewer: Player, id: number) => game.viewFor(viewer.id).players.find((p) => p.id === id);
  const walk = (p: Player, dx: number) => game.action(p.id, { t: 'move', x: p.x + dx, y: p.y, seq: game.posSeq.get(p.id) ?? 0 });
  return { game, seeker, hiders, events, put, ready, run, use, catching, hd, seenBy, walk };
}

function hideRules() {
  { // crate
    const t = den(); const [box, mate] = t.hiders;
    t.put(box, 0); t.put(mate, 60); t.put(t.seeker, 70, 0); t.ready(box, 'crate'); t.ready(t.seeker);
    expect('a hider can turn into a crate', t.use(box));
    expect('the seeker sees a crate, not a person', !t.seenBy(t.seeker, box.id)!.visible && t.hd(t.seeker).crates.length === 1);
    expect('and cannot catch it', !t.catching(box.id) && box.alive);
    expect('the crate knows it is one', t.hd(box).crates[0].own && t.hd(box).rooted > 0);
    t.run(0.7);
    t.walk(box, 4);
    expect('moving ends the act', box.abilityLeft === 0 && t.seenBy(t.seeker, box.id)!.visible);
    t.ready(box); t.use(box); t.put(t.seeker, 20); t.seeker.moving = true;
    t.game.roles!.step(t.game, 0.05);
    expect('a seeker who walks into it finds out', box.abilityLeft === 0);
  }
  { // illusionist
    const t = den(); const [magician, watcher] = t.hiders;
    t.put(magician, 0); t.put(watcher, -80); t.put(t.seeker, 220); t.ready(magician, 'decoy'); t.ready(t.seeker);
    t.game.action(magician.id, { t: 'aim', a: 0 });
    t.use(magician);
    t.run(0.4);
    const double = t.game.viewFor(t.seeker.id).players.find((p) => p.copy)!;
    expect('the seeker sees a second one of them', !!double && double.name === magician.name && double.x > magician.x + 20 && !double.faded);
    expect('its owner can tell it apart', t.game.viewFor(magician.id).players.find((p) => p.copy)!.faded === true);
    t.put(t.seeker, double.x - BUTTON.x + 30);
    expect('grabbing at the double', t.catching(double.id));
    expect('dazes the seeker', t.hd(t.seeker).dazed > 1 && !t.game.viewFor(t.seeker.id).players.find((p) => p.id === watcher.id)!.visible);
    expect('and a dazed seeker catches nobody', !t.catching(magician.id) && magician.alive && !t.game.roles!.decoys.length);
    t.run(3);
    expect('until they come round', t.hd(t.seeker).dazed === 0);
    t.ready(magician, 'decoy'); t.use(magician); t.game.phase = 'over';
    expect('no doubles on the end screen', !t.game.viewFor(magician.id).players.some((p) => p.copy));
  }
  { // flasher
    const t = den(); const [flash] = t.hiders;
    t.put(flash, 0); t.put(t.seeker, 500); t.ready(flash, 'flash');
    expect('no flash from far away', !t.use(flash) && flash.charges === 1);
    t.put(t.seeker, 120);
    expect('a flash up close', t.use(flash) && t.hd(t.seeker).dazed > 1.5);
    t.run(0.1);
    expect('the blinded cannot walk', !t.walk(t.seeker, 5));
    t.ready(flash);
    expect('one flash per round', !t.use(flash));
  }
  { // ventriloquist
    const t = den(); const [voice] = t.hiders;
    t.put(voice, 0); t.ready(voice, 'ventriloquist');
    t.use(voice);
    const n = t.hd(t.seeker).noises[0];
    expect('the seeker hears somebody far away', !!n && Math.hypot(n.x - voice.x, n.y - voice.y) > 400);
    expect('and nobody else is told', t.hd(voice).noises.length === 0 && t.events.filter((x) => x.e.type === 'hidefx' && x.e.fx === 'noise').every((x) => x.to!.join() === String(t.seeker.id)));
  }
  { // nine lives
    const t = den(); const [cat] = t.hiders;
    t.put(cat, 40); t.put(t.seeker, 0); t.ready(cat, 'ninelives'); t.ready(t.seeker);
    const slow = t.game.speedOf(cat);
    expect('the first catch slips', t.catching(cat.id) && cat.alive && t.game.speedOf(cat) > slow * 1.3);
    t.run(2.5); t.put(cat, 40); t.put(t.seeker, 0); t.seeker.killCd = 0;
    t.catching(cat.id);
    expect('the second one holds', !cat.alive);
    const u = den(); const [late] = u.hiders;
    u.put(late, 40); u.put(u.seeker, 0); u.ready(late, 'ninelives'); u.ready(u.seeker);
    u.game.finalHunt = true;
    u.catching(late.id);
    expect('no spare life in the final hunt', !late.alive);
  }
  { // poltergeist
    const t = den(); const [ghost] = t.hiders;
    t.ready(ghost, 'poltergeist'); t.put(ghost, 0); t.put(t.seeker, 60);
    expect('the living cannot haunt', !t.use(ghost));
    ghost.alive = false;
    const pace = t.game.speedOf(t.seeker);
    expect('a ghost slows the seeker', t.use(ghost) && t.game.speedOf(t.seeker) < pace * 0.8 && t.hd(t.seeker).slowed);
    t.run(3.5);
    expect('for a moment', t.game.speedOf(t.seeker) === pace);
  }
  { // clockmaker
    const cut = (perk: RoleId | null) => {
      const t = den(); const [p] = t.hiders;
      p.perk = perk;
      const task = p.tasks[0];
      const s = t.game.stationFor(task);
      p.x = s.x; p.y = s.y;
      t.game.action(p.id, { t: 'taskStart', uid: task.uid });
      t.run(12);
      const before = t.game.hideLeft;
      t.game.action(p.id, { t: 'taskDone', uid: task.uid });
      return before - t.game.hideLeft;
    };
    expect('a clockmaker takes twice as much off the clock', Math.abs(cut('clockmaker') - 2 * cut(null)) < 0.01 && cut(null) > 0);
  }
  { // trapper
    const t = den(); const [prey, far] = t.hiders;
    t.put(t.seeker, 0); t.ready(t.seeker, 'trapper');
    expect('the seeker lays a snare', t.use(t.seeker) && t.hd(t.seeker).traps.length === 1);
    t.put(prey, 100); t.put(far, 500); t.put(t.seeker, -300);
    expect('a hider close by can spot it', t.hd(prey).traps.length === 1 && t.hd(far).traps.length === 0);
    t.run(1.2); t.put(prey, 10);
    t.run(0.1);
    expect('stepping in holds you', t.hd(prey).stuck > 3 && t.hd(prey).rooted > 3 && !t.walk(prey, 5));
    expect('the seeker hears it', t.hd(t.seeker).noises.length === 1);
    t.run(5);
    expect('then you are free', t.hd(prey).stuck === 0 && t.walk(prey, 2));
    for (let i = 0; i < 6; i++) { t.ready(t.seeker); t.put(t.seeker, -300 + i * 90, -60); t.use(t.seeker); }
    expect('four snares at most', t.game.roles!.traps.length === 4);
  }
  { // bloodhound
    const t = den(); const [runner] = t.hiders;
    t.put(runner, 0); t.put(t.seeker, 500); t.ready(t.seeker, 'hound');
    for (let i = 0; i < 20; i++) { runner.x += 8; (t.game as unknown as { lastMove: Map<number, number> }).lastMove.set(runner.id, t.game.time + 0.05); t.run(0.1); }
    expect('no footprints without sniffing', t.hd(t.seeker).tracks.length === 0);
    t.use(t.seeker);
    expect('sniffing shows where they walked', t.hd(t.seeker).tracks.length >= 3 && t.hd(runner).tracks.length === 0);
    t.run(6);
    expect('the scent fades', t.hd(t.seeker).tracks.length === 0);
  }
  { // sonar
    const t = den(); const [runner, statue] = t.hiders;
    t.put(runner, 0); t.put(statue, 200); t.put(t.seeker, 500); t.ready(t.seeker, 'sonar');
    t.use(t.seeker);
    expect('everybody hears it coming', t.hd(runner).sonar > 1 && t.events.some((x) => x.e.type === 'hidefx' && x.e.fx === 'sonarWarn' && x.to === null));
    for (let i = 0; i < 20; i++) { (t.game as unknown as { lastMove: Map<number, number> }).lastMove.set(runner.id, t.game.time + 0.05); t.run(0.1); }
    const pings = t.hd(t.seeker).pings;
    expect('only who moves is found', pings.length === 1 && Math.abs(pings[0].x - runner.x) < 2);
    expect('hiders see no pings', t.hd(statue).pings.length === 0);
    t.run(6);
    expect('the echo fades', t.hd(t.seeker).pings.length === 0);
  }
  { // shade
    const t = den(); const [prey] = t.hiders;
    t.put(prey, 40); t.put(t.seeker, 0); t.ready(t.seeker, 'shade');
    expect('the heart beats', t.hd(prey).danger > 0.5);
    t.use(t.seeker);
    expect('a shade is neither seen nor heard', !t.seenBy(prey, t.seeker.id)!.visible && t.hd(prey).danger === 0);
    expect('and cannot catch like that', !t.catching(prey.id));
    expect('it appears at will', t.use(t.seeker) && t.seenBy(prey, t.seeker.id)!.visible && t.seeker.killCd > 0.4);
    t.run(0.8);
    expect('and then catches', t.catching(prey.id) && !prey.alive);
  }
  { // dealing
    const all = HIDE_PRESETS.find((p) => p.id === 'chaos')!.roles;
    const settings = sanitizeSettings({ mode: 'hide', hideRoles: all }, DEFAULT_SETTINGS);
    for (let seed = 1; seed < 30; seed++) {
      const g = new Game({ settings, players: specs(9), lang: 'en', seed });
      const s = g.seeker()!;
      const crew = g.players.filter((p) => p.role === 'crew' && p.perk);
      expect('the seeker gets a seeker role', !!s.perk && roleDef(s.perk).team === 'seeker');
      expect('at most every second hider has a role', crew.length === 4 && crew.every((p) => roleDef(p.perk!).team === 'hider'));
    }
    const wished = new Game({ settings, players: specs(8, { isBot: false }).map((p) => (p.id === 3 ? { ...p, wish: 'shade' as RoleId } : p.id === 5 ? { ...p, wish: 'crate' as RoleId } : p)), lang: 'en', seed: 5 });
    expect('a wished seeker role makes you the seeker', wished.seeker()!.id === 3 && wished.player(3)!.perk === 'shade' && wished.player(5)!.perk === 'crate');
    const plain = new Game({ settings: sanitizeSettings({ mode: 'hide', hideRoles: {} }, DEFAULT_SETTINGS), players: specs(8), lang: 'en', seed: 2 });
    expect('they can be switched off', plain.players.every((p) => !p.perk));
    const mixed = sanitizeSettings({ roles: { crate: [1, 100], medic: [1, 100] }, hideRoles: { medic: [1, 100], trapper: [3, 100] } }, DEFAULT_SETTINGS);
    expect('each mode keeps its own roles', !mixed.roles.crate && !!mixed.roles.medic && !mixed.hideRoles.medic && mixed.hideRoles.trapper![0] === 1);
    expect('no hide roles in a classic match', Object.keys(ROLE_PRESETS.find((p) => p.id === 'chaos')!.roles).every((id) => !['hider', 'seeker'].includes(roleDef(id as RoleId).team)));
  }
}

/** Bots with every hide and seek role in play. */
function hideSoak(n: number) {
  const roles = HIDE_PRESETS.find((p) => p.id === 'chaos')!.roles;
  const used = new Set<string>();
  let unfinished = 0;
  for (let i = 0; i < n * 6; i++) {
    const players = [5, 8, 15][i % 3];
    const settings = sanitizeSettings({ mode: 'hide', hideRoles: roles, difficulty: (['easy', 'normal', 'hard'] as const)[(i >> 2) % 3], view: i % 4 === 3 ? '3d' : '2d' }, DEFAULT_SETTINGS);
    const game = new Game({ settings, players: specs(players), lang: 'en', seed: 300 + i * 613 });
    const director = new BotDirector(game);
    game.on((e) => { if (e.type === 'hidefx') used.add(e.fx); });
    while (!game.over && game.time < 600) {
      game.step(0.05);
      director.step(0.05);
      if (Math.round(game.time * 20) % 100 === 0) for (const p of game.players) game.viewFor(p.id);
    }
    if (!game.over) unfinished++;
  }
  console.log('hide roles seen in play:', [...used].sort().join(', '));
  expect('hide matches with roles finish', unfinished === 0);
  const wanted = ['crate', 'burst', 'decoy', 'flash', 'noise', 'saved', 'haunt', 'trap', 'snap', 'sonarWarn', 'sonar', 'stalk', 'appear', 'sniff', 'fooled'];
  if (n >= 6) expect(`bots use every hide role (missing: ${wanted.filter((f) => !used.has(f)).join()})`, wanted.every((f) => used.has(f)));
}

function soak(n: number) {
  const mixes = [
    ...ROLE_PRESETS.filter((p) => p.id !== 'none').map((p) => ({ id: p.id, roles: p.roles, neutrals: p.neutrals })),
    { id: 'every role at 100%', roles: Object.fromEntries(ROLE_IDS.filter((id) => !['hider', 'seeker'].includes(roleDef(id).team)).map((id) => [id, [1, 100]])), neutrals: 3 },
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
hideRules();
hideSoak(Number(process.argv[2] ?? 12));
soak(Number(process.argv[2] ?? 12));
console.log(`roles: ${checks - fails.length}/${checks} checks passed`);
if (fails.length) { console.error('FAILED:\n' + [...new Set(fails)].slice(0, 30).join('\n')); process.exit(1); }
