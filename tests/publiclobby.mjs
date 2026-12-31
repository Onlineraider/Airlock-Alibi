// Public lobby list: what appears, what disappears, who gets in.
// Start the server first (npm run dev:server), then: node tests/publiclobby.mjs
import WebSocket from 'ws';

const SERVER = process.env.SERVER ?? 'ws://127.0.0.1:8787';
const HTTP = SERVER.replace(/^ws/, 'http');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const code = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.random() * 24 | 0]).join('');
let failed = 0, passed = 0;
const check = (cond, label) => { if (cond) passed++; else { failed++; console.log('  FAIL:', label); } };

async function client(room, hello) {
  const ws = new WebSocket(`${SERVER}/room/${room}`);
  const c = { ws, you: 0, lobby: null, errors: [] };
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.t === 'welcome') c.you = m.you;
    if (m.t === 'lobby') c.lobby = m.state;
    if (m.t === 'error') c.errors.push(m.code);
  });
  ws.on('error', () => {});
  await new Promise((r, j) => { ws.once('open', r); ws.once('error', j); });
  c.send = (m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
  c.send({ t: 'hello', v: 2, name: 'P', color: 0, lang: 'de', ...hello });
  await sleep(300);
  return c;
}
const list = async () => (await (await fetch(`${HTTP}/lobbies`)).json()).lobbies;
const find = async (room) => (await list()).find((l) => l.code === room);

const priv = code(), pub = code();
const quiet = await client(priv, { name: 'Secret', create: true });
const host = await client(pub, { name: 'Open', create: true, open: true, color: 2 });
check(!(await find(priv)), 'private lobbies are never listed');
let l = await find(pub);
check(l && l.host === 'Open' && l.humans === 1 && l.players === 1 && !l.running && l.lang === 'de', 'a public lobby is listed');
check(l && !JSON.stringify(l).includes('token'), 'nothing secret in the list');

const guest = await client(pub, { name: 'Gast' });
check((await find(pub))?.humans === 2, 'the head count updates');
guest.send({ t: 'settings', settings: { isPublic: false } });
await sleep(300);
check(!!(await find(pub)), 'a guest cannot hide the lobby');

host.send({ t: 'settings', settings: { isPublic: false } });
await sleep(400);
check(!(await find(pub)), 'switching to private removes it');
host.send({ t: 'settings', settings: { isPublic: true } });
await sleep(400);
check(!!(await find(pub)), 'and back again');

host.send({ t: 'settings', settings: { view: '3d' } });
await sleep(400);
check(guest.lobby?.settings.view === '3d' && (await find(pub))?.view === '3d', 'guests and the list see that the host chose 3D');
host.send({ t: 'addBot', fill: true });
await sleep(400);
l = await find(pub);
check(l && l.players === 10 && l.humans === 2, 'bots are counted separately');
host.send({ t: 'start' });
await sleep(700);
check((await find(pub))?.running === true, 'a running match is marked');
const late = await client(pub, { name: 'Late' });
check(late.errors.includes('started'), 'nobody joins a running match');

host.send({ t: 'leave' });
guest.send({ t: 'leave' });
quiet.send({ t: 'leave' });
await sleep(800);
check(!(await find(pub)), 'an abandoned lobby disappears');

// a lobby whose only player just drops is hidden at once
const gone = code();
const lost = await client(gone, { name: 'Lost', create: true, open: true });
check(!!(await find(gone)), 'listed while connected');
lost.ws.terminate();
await sleep(800);
check(!(await find(gone)), 'hidden after the connection drops');

const res = await fetch(`${HTTP}/lobbies`);
check(res.headers.get('access-control-allow-origin') === '*', 'the list may be read by the game website');

console.log(`${passed} checks passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
