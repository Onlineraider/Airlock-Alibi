// Multiplayer server. Each lobby is one Durable Object that owns the only real
// copy of the match: it runs the same simulation and bot AI as singleplayer and
// sends every player just what that player is allowed to know.
import { Directory } from './directory';
import { RoomCore } from '../shared/room';

export { Directory };

export interface Env {
  ROOMS: DurableObjectNamespace;
  DIRECTORY: DurableObjectNamespace;
  ALLOWED_ORIGINS?: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
    const origin = request.headers.get('Origin') ?? '';
    const refused = allowed.length > 0 && !allowed.includes(origin);
    if (url.pathname === '/lobbies' && request.method === 'GET') {
      if (refused) return new Response('Origin not allowed', { status: 403 });
      const res = await directory(env).fetch('https://directory/list');
      return new Response(res.body, {
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': allowed.length ? origin : '*', vary: 'Origin' },
      });
    }
    const m = url.pathname.match(/^\/room\/([A-Z]{5})$/);
    if (!m) return new Response('Space Intrigues multiplayer server is running.\n', { headers: { 'content-type': 'text/plain' } });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (refused) return new Response('Origin not allowed', { status: 403 });
    return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(request);
  },
};

const directory = (env: Env) => env.DIRECTORY.get(env.DIRECTORY.idFromName('main'));

/** The Durable Object is only the shell: sockets and timers for one RoomCore. */
export class Room {
  private core: RoomCore | null = null;

  constructor(_state: DurableObjectState, private env: Env) {}

  async fetch(request: Request): Promise<Response> {
    this.core ??= new RoomCore(new URL(request.url).pathname.split('/').pop()!, {
      report: (code, listing) => directory(this.env).fetch('https://directory/report', { method: 'POST', body: JSON.stringify({ code, listing }) }),
      every: (ms, fn) => { const timer = setInterval(fn, ms); return () => clearInterval(timer); },
    });
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    server.accept();
    const link = this.core.connect(server, request.headers.get('CF-Connecting-IP') ?? '');
    server.addEventListener('message', (ev) => link.message(ev.data));
    server.addEventListener('close', () => link.close());
    server.addEventListener('error', () => link.close());
    return new Response(null, { status: 101, webSocket: client });
  }
}
