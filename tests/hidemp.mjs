// Hide and seek over the network: rules as the players see them.
// Start a server first (npm run dev:server), then: node tests/hidemp.mjs
import WebSocket from 'ws';

const SERVER = process.env.SERVER ?? 'ws://127.0.0.1:8787';
const HTTP = SERVER.replace(/^ws/, 'http');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const code = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.random() * 24 | 0]).join('');
let failed = 0, passed = 0;
const check = (cond, label) => { if (cond) passed++; else { failed++; console.log('  FAIL:', label); } };

async function client(room, hello) {
  const ws = new WebSocket(`${SERVER}/room/${room}`);
  const c = { ws, you: 0, lobby: null, view: null, events: [], errors: [] };
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.t === 'welcome') c.you = m.you;
    if (m.t === 'lobby') c.lobby = m.state;
    if (m.t === 'view') c.view = m.view;
    if (m.t === 'ev') c.events.push(m.e);
    if (m.t === 'error') c.errors.push(m.code);
  });
  ws.on('error', () => {});
  await new Promise((r, j) => { ws.once('open', r); ws.once('error', j); });
  c.send = (m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
  c.act = (a) => c.send({ t: 'act', a });
  c.send({ t: 'hello', v: 2, name: 'P', color: 0, lang: 'de', ...hello });
  await sleep(300);
  return c;
}

const room = code();
const host = await client(room, { name: 'Anna', create: true, open: true });
const guest = await client(room, { name: 'Ben' });
host.send({ t: 'settings', settings: { mode: 'hide', hideTime: 90, difficulty: 'hard' } });
host.send({ t: 'addBot' }); host.send({ t: 'addBot' }); host.send({ t: 'addBot' });
await sleep(500);
check(guest.lobby?.settings.mode === 'hide' && guest.lobby.settings.hideTime === 90, 'guests see the mode');
const listed = (await (await fetch(`${HTTP}/lobbies`)).json()).lobbies.find((l) => l.code === room);
check(listed?.mode === 'hide', 'the public list says it is hide and seek');

host.send({ t: 'start' });
await sleep(1500);
const v = host.view;
check(v?.hide && v.hide.timeLeft === 90 && v.players.filter((p) => p.imp).length === 1, 'one seeker, full clock');
check(guest.view.players.find((p) => p.imp)?.id === v.hide.seeker, 'everybody knows the seeker');
const seeker = [host, guest].find((c) => c.view.you.role === 'imp');
const hider = [host, guest].find((c) => c.view.you.role === 'crew');

await sleep(4500);    // past the role reveal, into the head start
check(host.view.phase === 'play' && host.view.hide.headStart > 0 && host.view.hide.timeLeft === 90, 'head start before the clock runs');
if (seeker) {
  const at = seeker.view.you;
  seeker.act({ t: 'move', x: at.x + 8, y: at.y, seq: at.posSeq });
  await sleep(300);
  check(Math.abs(seeker.view.you.x - at.x) < 1, 'the seeker is held');
  check(seeker.view.players.filter((p) => p.id !== seeker.you && p.visible).length === 0, 'and sees nobody');
}
if (hider) {
  const at = hider.view.you;
  hider.act({ t: 'move', x: at.x + 8, y: at.y, seq: at.posSeq });
  await sleep(300);
  check(hider.view.you.x !== at.x || hider.view.you.posSeq !== at.posSeq, 'hiders may run');
  hider.act({ t: 'sabotage', kind: 'lights' });
  hider.act({ t: 'meeting' });
  await sleep(300);
  check(!hider.view.sabotage && hider.view.phase === 'play', 'no sabotage, no meetings');
  check(hider.view.hide.ventUses === 2 && hider.view.you.tasks.length > 0, 'hiders have vent hideouts and tasks');
}

// let the bots play it out
for (let i = 0; i < 200 && !host.view.over; i++) await sleep(1000);
check(host.view.over && ['caught', 'survived'].includes(host.view.over.why), `the round ends (${host.view.over?.why})`);
check(host.events.some((e) => e.type === 'caught') || host.view.over?.why === 'survived', 'catches are announced to everyone');
host.send({ t: 'again' });
await sleep(500);
check(host.lobby && !host.lobby.running && host.lobby.settings.mode === 'hide', 'back to the lobby, mode kept');
host.send({ t: 'leave' }); guest.send({ t: 'leave' });
await sleep(300);
console.log(`${passed} checks passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
