// A match as the client sees it, whether it runs in this tab or on the server.
import { Game } from '../shared/game';
import { BotDirector } from '../shared/bots/director';
import { COLORS, PERSONALITIES, maxImpostorsFor } from '../shared/constants';
import type { Action, GameEvent, Lang, PlayerSpec, RolePref, Settings, View } from '../shared/types';
import type { ClientMsg, ErrorCode, LobbyListing, LobbyState, ServerMsg } from '../shared/protocol';
import { CODE_ALPHABET, PROTOCOL } from '../shared/protocol';
import type { RoleId } from '../shared/roles';
import { Rng } from '../shared/rng';
import { randomLook } from '../shared/looks';

export interface Session {
  readonly online: boolean;
  view: View | null;
  onEvent: (e: GameEvent) => void;
  update(dt: number): void;
  act(a: Action): void;
  dispose(): void;
  speed: number;
}

export const BOT_NAMES = ['Nova', 'Pixel', 'Juno', 'Kosmo', 'Vega', 'Bolt', 'Mika', 'Orbit', 'Luna', 'Rusty', 'Comet', 'Dash', 'Ivy', 'Quill', 'Sol', 'Tara'];

export class LocalSession implements Session {
  readonly online = false;
  view: View | null = null;
  speed = 1;
  onEvent: (e: GameEvent) => void = () => {};
  readonly game: Game;
  private director: BotDirector;
  readonly myId = 1;

  constructor(opts: { name: string; color: number; look?: number; rolePref: RolePref; wish?: RoleId; settings: Settings; lang: Lang; spectate?: boolean }) {
    const rng = new Rng();
    const colors = rng.shuffle(COLORS.map((_, i) => i).filter((i) => i !== opts.color));
    const names = rng.shuffle([...BOT_NAMES]).filter((n) => n.toLowerCase() !== opts.name.toLowerCase());
    const kinds = rng.shuffle([...PERSONALITIES]);
    const specs: PlayerSpec[] = [{ id: 1, name: opts.name, color: opts.color, look: opts.look ?? randomLook(Math.random), isBot: !!opts.spectate, rolePref: opts.rolePref, wish: opts.wish }];
    for (let i = 0; i < opts.settings.botCount; i++) {
      specs.push({ id: i + 2, name: names[i], color: colors[i], look: randomLook(Math.random), isBot: true, personality: kinds[i % kinds.length] });
    }
    const settings = { ...opts.settings, impostors: Math.min(opts.settings.impostors, maxImpostorsFor(specs.length)) };
    this.game = new Game({ settings, players: specs, lang: opts.lang });
    this.director = new BotDirector(this.game);
    this.game.on((e, to) => {
      if (to && !to.includes(this.myId)) return;
      this.refresh();
      this.onEvent(e);
    });
    this.refresh();
  }

  refresh() { this.view = this.game.viewFor(this.myId); }

  update(dt: number) {
    let left = Math.min(0.1, dt) * this.speed;
    while (left > 0.0001) {
      const step = Math.min(1 / 30, left);
      left -= step;
      this.game.step(step);
      this.director.step(step);
    }
    this.refresh();
  }

  act(a: Action) {
    this.game.action(this.myId, a);
    this.refresh();
  }

  dispose() { this.onEvent = () => {}; }
}

export interface NetHandlers {
  lobby: (s: LobbyState) => void;
  error: (c: ErrorCode | 'server') => void;
  status: (reconnecting: boolean) => void;
  started: () => void;
}

export function makeCode(): string {
  const b = new Uint8Array(5);
  crypto.getRandomValues(b);
  return [...b].map((v) => CODE_ALPHABET[v % CODE_ALPHABET.length]).join('');
}

export function wsUrl(server: string, code: string): string {
  let s = server.trim().replace(/\/+$/, '');
  if (!/^(wss?|https?):\/\//i.test(s)) s = (/^(localhost|127\.|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(s) ? 'ws://' : 'wss://') + s;
  s = s.replace(/^http/i, 'ws');
  return `${s}/room/${code}`;
}

/** The public lobby list, or null if the server cannot be reached. */
export async function fetchLobbies(server: string): Promise<LobbyListing[] | null> {
  try {
    const url = wsUrl(server, '').replace(/^ws/, 'http').replace(/\/room\/$/, '/lobbies');
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout?.(8000) });
    if (!res.ok) return null;
    const data = (await res.json()) as { lobbies?: LobbyListing[] };
    return Array.isArray(data.lobbies) ? data.lobbies : null;
  } catch {
    return null;
  }
}

const tokenKey = (code: string) => `airlock-alibi:token:${code}`;

export class NetSession implements Session {
  readonly online = true;
  view: View | null = null;
  speed = 1;
  myId = 0;
  lobby: LobbyState | null = null;
  onEvent: (e: GameEvent) => void = () => {};
  private ws: WebSocket | null = null;
  private closed = false;
  private tries = 0;
  private pingTimer = 0;
  private retryTimer = 0;
  private token = '';
  private everJoined = false;

  constructor(private server: string, readonly code: string, private profile: { name: string; color: number; look?: number; lang: Lang }, private h: NetHandlers, private create: boolean, private open = false) {
    // sessionStorage: a reload of this tab reclaims the seat, a second tab gets its own
    try { this.token = sessionStorage.getItem(tokenKey(code)) ?? ''; } catch { /* ignore */ }
    this.connect();
  }

  private connect() {
    if (this.closed) return;
    let ws: WebSocket;
    try { ws = new WebSocket(wsUrl(this.server, this.code)); }
    catch { this.h.error('server'); return; }
    this.ws = ws;
    ws.onopen = () => {
      this.send({ t: 'hello', v: PROTOCOL, ...this.profile, token: this.token || undefined, create: this.create && !this.everJoined, open: this.create && this.open });
      clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => this.send({ t: 'ping', ts: Date.now() }), 4000);
    };
    ws.onmessage = (ev) => {
      let m: ServerMsg;
      try { m = JSON.parse(ev.data as string); } catch { return; }
      this.receive(m);
    };
    ws.onclose = () => {
      clearInterval(this.pingTimer);
      if (this.closed || this.ws !== ws) return;
      this.tries++;
      if (this.tries > (this.everJoined ? 12 : 2)) { this.h.error(this.everJoined ? 'closed' : 'server'); this.dispose(); return; }
      this.h.status(true);
      this.retryTimer = window.setTimeout(() => this.connect(), Math.min(5000, 500 * this.tries));
    };
  }

  private receive(m: ServerMsg) {
    switch (m.t) {
      case 'welcome':
        this.myId = m.you;
        this.token = m.token;
        this.everJoined = true;
        this.tries = 0;
        this.h.status(false);
        try { sessionStorage.setItem(tokenKey(this.code), m.token); } catch { /* ignore */ }
        break;
      case 'lobby':
        // a server from before this version would not understand half the rules
        if (!m.state.settings.roles) { this.h.error('outdated'); this.dispose(); return; }
        this.lobby = m.state;
        if (!m.state.running) this.view = null;
        this.h.lobby(m.state);
        break;
      case 'view': {
        const first = !this.view;
        if (m.chatKept && m.view.meeting) m.view.meeting.chat = this.view?.meeting?.chat ?? [];
        this.view = m.view;
        if (first) this.h.started();
        break;
      }
      case 'ev':
        this.onEvent(m.e);
        break;
      case 'error':
        this.h.error(m.code);
        if (m.code !== 'needPlayers') this.dispose();
        break;
    }
  }

  send(m: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  update() {}

  act(a: Action) { this.send({ t: 'act', a }); }

  leave() {
    this.send({ t: 'leave' });
    try { sessionStorage.removeItem(tokenKey(this.code)); } catch { /* ignore */ }
    this.dispose();
  }

  dispose() {
    this.closed = true;
    clearInterval(this.pingTimer);
    clearTimeout(this.retryTimer);
    this.onEvent = () => {};
    this.ws?.close();
  }
}
