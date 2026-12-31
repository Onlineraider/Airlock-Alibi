// End-to-end test of the multiplayer server with scripted players.
// Start the server first (npm run dev:server), then: node tests/multiplayer.mjs
import WebSocket from 'ws';

const SERVER = process.env.SERVER ?? 'ws://127.0.0.1:8787';
const TABLE = { x: 42 * 40, y: 11 * 40 };   // the emergency button
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const code = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.random() * 24 | 0]).join('');
let failed = 0, passed = 0;
const check = (cond, label) => { if (cond) passed++; else { failed++; console.log('  FAIL:', label); } };

async function client(room, hello) {
  const ws = new WebSocket(`${SERVER}/room/${room}`);
  const c = { ws, you: 0, token: '', lobby: null, view: null, views: 0, bytes: 0, events: [], errors: [], closed: false, chat: [] };
  ws.on('message', (d) => {
    c.bytes += d.length;
    const m = JSON.parse(d);
    if (m.t === 'welcome') { c.you = m.you; c.token = m.token; }
    if (m.t === 'lobby') c.lobby = m.state;
    if (m.t === 'view') { if (m.chatKept && m.view.meeting) m.view.meeting.chat = c.chat; else c.chat = m.view.meeting?.chat ?? []; c.view = m.view; c.views++; }
    if (m.t === 'ev') c.events.push(m.e);
    if (m.t === 'error') c.errors.push(m.code);
  });
  ws.on('close', () => (c.closed = true));
  ws.on('error', () => {});
  await new Promise((r, j) => { ws.once('open', r); ws.once('error', j); });
  c.send = (m) => ws.readyState === 1 && ws.send(typeof m === 'string' ? m : JSON.stringify(m));
  c.act = (a) => c.send({ t: 'act', a });
  c.send({ t: 'hello', v: 2, name: 'P', color: 0, lang: 'en', ...hello });
  await sleep(250);
  return c;
}

async function until(fn, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return true; await sleep(100); }
  return false;
}

/** Walk in small steps, the way the real client does. */
async function walk(c, to, within) {
  const goal = { x: to.x, y: to.y };
  let last = null, around = 0, side = 1;
  for (let i = 0; i < 90; i++) {
    const me = c.view.you;
    const d = Math.hypot(goal.x - me.x, goal.y - me.y);
    if (d < within) break;
    // the straight line may run into the table: slide around it
    if (last && Math.hypot(me.x - last.x, me.y - last.y) < 2) { if (around) side = -side; around = 8; }
    last = { x: me.x, y: me.y };
    const turn = around > 0 ? (around--, 1.4 * side) : (around = 0);
    const a = Math.atan2(goal.y - me.y, goal.x - me.x) + turn, step = Math.min(14, d);
    c.act({ t: 'move', x: me.x + Math.cos(a) * step, y: me.y + Math.sin(a) * step, seq: me.posSeq });
    await sleep(100);
  }
}

async function lobbyRules() {
  console.log('lobby rules');
  const room = code();
  const stranger = await client(room, { name: 'X' });
  check(stranger.errors[0] === 'notfound', 'joining an unknown room fails');
  const host = await client(room, { name: 'Ada', create: true });
  const guest = await client(room, { name: 'Ada', color: 0, create: false });
  check(host.lobby?.players.length === 2, 'two players in lobby');
  check(host.lobby.players[0].host && !host.lobby.players[1].host, 'creator is host');
  check(new Set(host.lobby.players.map((p) => p.name)).size === 2, 'names are unique');
  check(new Set(host.lobby.players.map((p) => p.color)).size === 2, 'colors are unique');
  const outfit = (1 << 0) | (3 << 6) | (5 << 12) | (1 << 18);
  guest.send({ t: 'profile', name: 'Bea', color: 4, look: outfit });
  await sleep(300);
  check(host.lobby.players[1].look === outfit, 'the others see what you wear');
  guest.send({ t: 'profile', name: 'Bea', color: 4, look: 'nonsense' });
  await sleep(300);
  check(host.lobby.players[1].look === 0, 'a made-up outfit is ignored');
  guest.send({ t: 'settings', settings: { killCooldown: 10 } });
  guest.send({ t: 'addBot' });
  guest.send({ t: 'start' });
  await sleep(300);
  check(host.lobby.players.length === 2 && host.lobby.settings.killCooldown === 30, 'guest cannot change the lobby');
  host.send({ t: 'start' });
  await sleep(300);
  check(host.errors.includes('needPlayers') && !host.view, 'cannot start with two players');
  host.send({ t: 'settings', settings: { killCooldown: 999, maxPlayers: 6, shortTasks: -4 } });
  await sleep(200);
  check(host.lobby.settings.killCooldown === 60 && host.lobby.settings.shortTasks === 0, 'settings are clamped');
  host.send({ t: 'addBot', fill: true });
  await sleep(300);
  check(host.lobby.players.length === 6 && host.lobby.players.filter((p) => p.isBot).length === 4, 'fill adds bots up to the limit');
  const third = await client(room, { name: 'Cy' });
  check(third.lobby?.players.length === 6 && third.lobby.players.filter((p) => p.isBot).length === 3, 'a human replaces a bot in a full lobby');
  const bot = host.lobby.players.find((p) => p.isBot);
  host.send({ t: 'remove', id: bot.id });
  await sleep(200);
  check(!host.lobby.players.some((p) => p.id === bot.id), 'host removes a bot');
  host.send({ t: 'remove', id: third.you });
  await sleep(300);
  check(third.errors.includes('kicked') && third.closed, 'host kicks a player');
  host.send('not json'); host.send({ t: 'act' }); host.send({ t: 'nonsense' }); host.send('x'.repeat(5000));
  host.send({ t: 'ping', ts: 1 });
  await sleep(200);
  check(!host.closed, 'garbage is ignored');
  host.send({ t: 'leave' });
  await sleep(300);
  check(guest.lobby.players.find((p) => p.id === guest.you).host, 'host moves on when the host leaves');
  guest.send({ t: 'leave' });
}

/** One match with scripted humans wandering about plus bots. */
async function match(humans, bots, { reconnect = false } = {}) {
  console.log(`match: ${humans} humans + ${bots} bots${reconnect ? ' with drop, reload and leave' : ''}`);
  const room = code();
  const cs = [await client(room, { name: 'H1', create: true, color: 1 })];
  for (let i = 1; i < humans; i++) cs.push(await client(room, { name: `H${i + 1}`, color: i + 1 }));
  const host = cs[0];
  host.send({ t: 'settings', settings: { maxPlayers: humans + bots, killCooldown: 10, discussionTime: 5, votingTime: 20 } });
  for (let i = 0; i < bots; i++) host.send({ t: 'addBot' });
  await sleep(300);
  check(host.lobby.players.length === humans + bots, 'lobby is complete');
  host.send({ t: 'start' });
  check(await until(() => cs.every((c) => c.view), 3000), 'everyone receives the match');
  const imps = Object.fromEntries(cs.map((c) => [c.you, c.view.you.role]));
  for (const c of cs) {
    check(c.view.players.length === humans + bots, 'all players listed');
    if (c.view.you.role === 'crew') check(c.view.players.every((p) => !p.imp), 'crew cannot see saboteurs');
    check(c.view.over === null, 'roles are not sent during the match');
  }
  await until(() => host.view.phase === 'play', 8000);

  // walking: small steps are accepted, teleporting is corrected
  const walker = cs[0];
  const start = { x: walker.view.you.x, y: walker.view.you.y };
  // walk away from the big table everyone starts around
  const off = Math.hypot(start.x - TABLE.x, start.y - TABLE.y);
  await walk(walker, { x: start.x + ((start.x - TABLE.x) / off) * 110, y: start.y + ((start.y - TABLE.y) / off) * 110 }, 8);
  await sleep(300);
  if (walker.view.phase === 'play') {
    const gone = Math.hypot(walker.view.you.x - start.x, walker.view.you.y - start.y);
    check(gone > 60, `movement is applied (${Math.round(gone)})`);
    const before = walker.view.you.x, seq = walker.view.you.posSeq;
    walker.act({ t: 'move', x: before + 900, y: walker.view.you.y, seq });
    await sleep(400);
    check(Math.abs(walker.view.you.x - before) < 100, 'teleporting is rejected');
    // everybody starts around one table, so give the others a moment to walk off
    check(humans + bots < 6 || (await until(() => walker.view.players.some((p) => !p.visible), 12000)), 'players out of sight are hidden');
    check(walker.view.players.filter((p) => !p.visible).every((p) => p.x === 0 && p.y === 0), 'no positions leak');
  }

  if (reconnect) {
    const late = await client(room, { name: 'Late' });
    check(late.errors[0] === 'started', 'nobody joins a running match');
    // connection drops, then the tab comes back with its token
    const lost = cs[1];
    lost.ws.terminate();
    check(await until(() => host.view.players.find((p) => p.id === lost.you)?.botControlled, 12000), 'a bot takes over after a drop');
    const back = await client(room, { name: 'H2', token: lost.token });
    check(back.you === lost.you, 'the seat is reclaimed');
    check(await until(() => back.view && !back.view.players.find((p) => p.id === lost.you).botControlled, 3000), 'control returns to the player');
    check(back.view.you.role === imps[lost.you], 'role is unchanged');
    cs[1] = back;
    // the host leaves for good
    host.send({ t: 'leave' });
    check(await until(() => cs[1].lobby.players.find((p) => p.id === cs[1].you)?.host, 3000), 'host role moves during a match');
    check(await until(() => cs[1].view.players.find((p) => p.id === host.you)?.botControlled, 3000), 'a bot plays on for the leaver');
    cs.shift();
  }

  // play until the end; humans vote skip and greet in meetings
  let meetings = 0, said = -1, heard = 0;
  const t0 = Date.now(), b0 = cs[0].bytes;
  const limit = Number(process.env.LIMIT ?? 420) * 1000;
  while (!cs[0].view.over && Date.now() - t0 < limit) {
    await sleep(500);
    const m = cs[0].view.meeting;
    if (cs[0].view.phase === 'vote' && m && said !== m.number) {
      said = m.number; meetings++;
      cs[0].act({ t: 'chat', text: 'where was everyone?' });
      await sleep(1500);
      heard = Math.max(heard, cs[cs.length - 1].view.meeting?.chat.length ?? 0);
      for (const c of cs) c.act({ t: 'vote', target: -1 });
    }
    for (const c of cs) c.send({ t: 'ping', ts: Date.now() });
  }
  const secs = (Date.now() - t0) / 1000;
  const over = cs[0].view.over;
  console.log(`  ${over ? `${over.winner} win (${over.why})` : `still running (${cs[0].view.phase}, tasks ${Math.round(cs[0].view.taskProgress * 100)}%)`} after ${secs.toFixed(0)}s, ${meetings} meetings, ${((cs[0].bytes - b0) / secs / 1024).toFixed(1)} KB/s per player`);
  if (meetings) check(heard > 0, 'meeting chat reaches players');
  if (over) {
    await sleep(1200);
    check(cs.every((c) => c.view.over?.winner === over.winner), 'everyone sees the same result');
    cs[0].send({ t: 'again' });
    check(await until(() => cs.every((c) => c.lobby && !c.lobby.running), 3000), 'back to the lobby');
    cs[0].send({ t: 'start' });
    cs.forEach((c) => (c.view = null));
    check(await until(() => cs.every((c) => c.view && !c.view.over), 3000), 'second match starts');
  }
  for (const c of cs) c.send({ t: 'leave' });
}

/** Five humans, no bots: a takedown, a report and a vote, all over the network. */
async function humansOnly() {
  console.log('match: 5 humans, takedown, report, vote');
  const room = code();
  const cs = [await client(room, { name: 'H1', create: true, color: 1 })];
  for (let i = 1; i < 5; i++) cs.push(await client(room, { name: `H${i + 1}`, color: i + 1 }));
  cs[0].send({ t: 'settings', settings: { killCooldown: 10, discussionTime: 5, votingTime: 20 } });
  cs[0].send({ t: 'start' });
  check(await until(() => cs.every((c) => c.view?.phase === 'play'), 12000), 'match starts for all five');
  const imp = cs.find((c) => c.view.you.role === 'imp');
  check(cs.filter((c) => c.view.you.role === 'imp').length === 1, 'one saboteur among five');
  await until(() => imp.view.you.killCd <= 0, 20000);
  // nearest first: everyone starts around the big table
  const dist = (c) => Math.hypot(c.view.you.x - imp.view.you.x, c.view.you.y - imp.view.you.y);
  const crew = cs.filter((c) => c !== imp).sort((p, q) => dist(p) - dist(q));
  const victim = crew[0];
  crew[1].act({ t: 'kill', target: victim.you });
  await sleep(300);
  check(victim.view.you.alive, 'crew cannot take anyone down');
  // walk over to the victim, then strike
  await walk(imp, victim.view.you, 50);
  imp.act({ t: 'kill', target: victim.you });
  check(await until(() => !victim.view.you.alive, 2000), `takedown works (distance ${Math.round(dist(victim))})`);
  check(await until(() => crew[1].view.bodies.length === 1, 2000), 'the body is seen nearby');
  await walk(crew[1], victim.view.you, 45);   // close: the table must not block the view
  crew[1].act({ t: 'report', body: victim.you });
  check(await until(() => cs.every((c) => c.view.meeting), 2000), 'report opens a meeting for everyone');
  check(await until(() => cs.every((c) => c.view.phase === 'vote'), 15000), 'voting opens');
  victim.act({ t: 'chat', text: 'ghost secret' });
  crew[1].act({ t: 'chat', text: 'it was him' });
  await sleep(600);
  check(crew[2].view.meeting.chat.some((m) => m.text === 'it was him'), 'chat arrives');
  check(!crew[2].view.meeting.chat.some((m) => m.text === 'ghost secret'), 'the living cannot read ghost chat');
  crew[1].act({ t: 'vote', target: imp.you });
  await sleep(500);
  check(crew[2].view.meeting.votes[crew[1].you] === -2, 'votes stay secret while voting');
  for (const c of cs) c.act({ t: 'vote', target: imp.you });
  check(await until(() => cs.every((c) => c.view.over), 20000), 'match ends after the vote');
  check(cs.every((c) => c.view.over?.winner === 'crew'), 'crew wins by voting out the saboteur');
  cs[0].send({ t: 'again' });
  check(await until(() => cs.every((c) => c.lobby && !c.lobby.running), 3000), 'back to the lobby');
  for (const c of cs) c.send({ t: 'leave' });
}

await lobbyRules();
await humansOnly();
await match(1, 5);
await match(2, 6, { reconnect: true });
await match(1, 9);
console.log(`\n${passed} checks passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
