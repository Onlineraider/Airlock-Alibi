// A lobby with its match. It runs the same simulation and bot AI as singleplayer
// and sends every player just what that player is allowed to know. Used by the
// Cloudflare Worker and by the WLAN server inside the Android app.
import { Game } from './game';
import { BotDirector } from './bots/director';
import { COLORS, DEFAULT_SETTINGS, PERSONALITIES, cleanName, maxImpostorsFor, sanitizeSettings } from './constants';
import { cleanLook, randomLook } from './looks';
import { PROTOCOL, type ClientMsg, type ErrorCode, type LobbyListing, type LobbyState, type ServerMsg } from './protocol';
import type { Difficulty, Lang, Personality, PlayerSpec, Settings } from './types';

export const HEARTBEAT = 30_000;      // how often a public room checks in

const newToken = () => [...crypto.getRandomValues(new Uint8Array(18))].map((v) => v.toString(16).padStart(2, '0')).join('');

interface Seat {
  id: number;
  name: string;
  color: number;
  look: number;
  isBot: boolean;
  personality: Personality;
  token: string;
  lang: Lang;
  ws: Socket | null;
  lostAt: number;       // time of disconnect, 0 while connected
  chatKey: string;
  ip: string;           // only used in memory, to keep kicked strangers out
}

const TICK_MS = 50;
const GRACE_LOBBY = 25_000;    // keep a lobby seat this long after a disconnect
const GRACE_MATCH = 6_000;     // then a bot takes the controls
const GRACE_REMOVE = 45_000;   // or, without bot takeover, the player is removed
const EMPTY_MATCH = 90_000;    // a match nobody is watching is ended
const IDLE_LOBBY = 45 * 60_000;
const BOT_NAMES = ['Nova', 'Pixel', 'Juno', 'Kosmo', 'Vega', 'Bolt', 'Mika', 'Orbit', 'Luna', 'Rusty', 'Comet', 'Dash', 'Ivy', 'Quill', 'Sol', 'Tara'];

/** What the room needs from a connection; a browser or Worker WebSocket fits. */
export interface Socket { send(data: string): void; close(code: number, reason: string): void; }

/** What the room needs from wherever it runs. */
export interface RoomHost {
  /** publish or withdraw the entry in the list of public lobbies */
  report(code: string, listing: LobbyListing | null): Promise<unknown> | void;
  /** call fn about every ms milliseconds until the returned function is called */
  every(ms: number, fn: () => void): () => void;
}

/** One lobby and its match: the only authoritative copy, wherever it is hosted. */
export class RoomCore {
  private seats: Seat[] = [];
  private host = 0;
  private settings: Settings = { ...DEFAULT_SETTINGS };
  private game: Game | null = null;
  private director: BotDirector | null = null;
  private stop: (() => void) | null = null;
  private nextId = 1;
  private last = 0;
  private sendIn = 0;
  private emptySince = 0;
  private lastActivity = Date.now();
  private listed = '';          // what the public directory currently knows
  private listedAt = 0;
  private banned = new Set<string>();

  constructor(private code: string, private env: RoomHost) {}

  /** A new connection. Feed it what arrives and tell it when it is gone. */
  connect(ws: Socket, ip: string): { message(data: unknown): void; close(): void } {
    let seat: Seat | null = null;
    let budget = 90, stamp = Date.now();
    return {
      message: (data) => {
        const now = Date.now();
        budget = Math.min(90, budget + ((now - stamp) / 1000) * 60);
        stamp = now;
        if (--budget < 0) return;                        // flooding
        if (typeof data !== 'string' || data.length > 2000) return;
        let m: ClientMsg;
        try { m = JSON.parse(data); } catch { return; }
        if (!m || typeof m !== 'object') return;
        try {
          if (!seat) {
            if (m.t === 'hello') seat = this.hello(ws, m, ip);
          } else if (seat.ws === ws) this.handle(seat, m);
        } catch (err) {
          console.error('message failed', err);
        }
      },
      close: () => {
        if (!seat || seat.ws !== ws) return;
        seat.ws = null;
        seat.lostAt = Date.now();
        this.passHost();
        this.broadcastLobby();
        this.ensureTimer();
      },
    };
  }

  /** Nobody is seated, so the host may forget this room. */
  get empty() { return !this.seats.length; }

  /** The server is going away: tell everyone and stop. */
  shutdown() {
    for (const s of this.seats) if (s.ws) this.reject(s.ws, 'closed');
    this.seats = [];
    this.game = null;
    this.director = null;
    this.stopTimer();
    this.announce();
  }

  private reject(ws: Socket, code: ErrorCode): null {
    this.send(ws, { t: 'error', code });
    try { ws.close(1000, code); } catch { /* already closed */ }
    return null;
  }

  private hello(ws: Socket, m: Extract<ClientMsg, { t: 'hello' }>, ip: string): Seat | null {
    const lang: Lang = m.lang === 'de' ? 'de' : 'en';
    // pages from before version 2 know no word for this, so they are told the lobby is closed
    if (m.v !== PROTOCOL) return this.reject(ws, m.v === undefined ? 'closed' : 'outdated');
    let seat = typeof m.token === 'string' ? this.seats.find((s) => !s.isBot && s.token === m.token) : undefined;
    if (seat) {
      try { seat.ws?.close(1000, 'replaced'); } catch { /* ignore */ }
    } else {
      const humans = this.seats.filter((s) => !s.isBot);
      if (!humans.length && !m.create) return this.reject(ws, 'notfound');
      if (this.game) return this.reject(ws, 'started');
      if (!humans.length) {
        this.seats = []; this.host = 0; this.nextId = 1; this.banned.clear();
        this.settings = { ...DEFAULT_SETTINGS, isPublic: !!m.open };
      }
      if (ip && this.banned.has(ip)) return this.reject(ws, 'kicked');
      if (this.seats.length >= this.settings.maxPlayers) {
        // a human may take the place of a bot
        const bot = [...this.seats].reverse().find((s) => s.isBot);
        if (!bot) return this.reject(ws, 'full');
        this.seats = this.seats.filter((s) => s !== bot);
      }
      seat = {
        id: this.nextId++, name: this.uniqueName(cleanName(m.name) || 'Crew'), color: this.freeColor(Number(m.color)), look: cleanLook(m.look), isBot: false,
        personality: PERSONALITIES[0], token: newToken(), lang, ws: null, lostAt: 0, chatKey: '', ip,
      };
      this.seats.push(seat);
    }
    seat.ws = ws;
    seat.lostAt = 0;
    seat.lang = lang;
    seat.chatKey = '';
    this.lastActivity = Date.now();
    if (!this.seats.some((s) => s.id === this.host && s.ws)) this.host = seat.id;
    this.send(ws, { t: 'welcome', you: seat.id, token: seat.token, code: this.code });
    if (this.game) {
      const p = this.game.player(seat.id);
      if (p && !p.left) this.director!.setControlled(seat.id, false);
      this.game.posSeq.set(seat.id, (this.game.posSeq.get(seat.id) ?? 0) + 1);
    }
    this.broadcastLobby();
    if (this.game) this.sendView(seat);
    this.ensureTimer();
    return seat;
  }

  private passHost() {
    if (this.seats.some((s) => s.id === this.host && s.ws)) return;
    const next = this.seats.find((s) => !s.isBot && s.ws);
    if (next) this.host = next.id;
  }

  private uniqueName(name: string, self?: number): string {
    const taken = new Set(this.seats.filter((s) => s.id !== self).map((s) => s.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let i = 2; ; i++) {
      const next = `${name.slice(0, 10)} ${i}`;
      if (!taken.has(next.toLowerCase())) return next;
    }
  }

  private freeColor(wanted: number, self?: number): number {
    const taken = new Set(this.seats.filter((s) => s.id !== self).map((s) => s.color));
    if (Number.isInteger(wanted) && wanted >= 0 && wanted < COLORS.length && !taken.has(wanted)) return wanted;
    return COLORS.findIndex((_, i) => !taken.has(i));
  }

  // ------------------------------------------------------------ messages

  private handle(seat: Seat, m: ClientMsg) {
    const isHost = seat.id === this.host;
    if (m.t !== 'ping') this.lastActivity = Date.now();
    switch (m.t) {
      case 'ping':
        this.send(seat.ws, { t: 'pong', ts: Number(m.ts) || 0 });
        break;
      case 'act':
        // every action is checked by the simulation itself
        if (this.game && m.a) this.game.action(seat.id, m.a);
        break;
      case 'profile':
        if (this.game) break;
        seat.name = this.uniqueName(cleanName(m.name) || seat.name, seat.id);
        seat.color = this.freeColor(Number(m.color), seat.id) ?? seat.color;
        seat.look = cleanLook(m.look);
        this.broadcastLobby();
        break;
      case 'settings':
        if (!isHost || this.game) break;
        this.settings = sanitizeSettings(m.settings, this.settings);
        this.settings.maxPlayers = Math.max(this.settings.maxPlayers, this.seats.length);
        this.broadcastLobby();
        break;
      case 'addBot': {
        if (!isHost || this.game) break;
        const difficulty: Difficulty | undefined = m.difficulty;
        if (difficulty) this.settings = sanitizeSettings({ difficulty }, this.settings);
        do {
          if (this.seats.length >= this.settings.maxPlayers) break;
          const used = new Set(this.seats.map((s) => s.name.toLowerCase()));
          const free = BOT_NAMES.filter((n) => !used.has(n.toLowerCase()));
          const id = this.nextId++;
          this.seats.push({
            id, name: free[Math.floor(Math.random() * free.length)] ?? `Bot ${id}`, color: this.freeColor(Math.floor(Math.random() * COLORS.length)), look: randomLook(Math.random), isBot: true,
            personality: PERSONALITIES[(id + Math.floor(Math.random() * 7)) % PERSONALITIES.length], token: '', lang: seat.lang, ws: null, lostAt: 0, chatKey: '', ip: '',
          });
        } while (m.fill);
        this.broadcastLobby();
        break;
      }
      case 'remove': {
        if (!isHost || this.game || m.id === seat.id) break;
        const target = this.seats.find((s) => s.id === m.id);
        if (!target) break;
        this.seats = this.seats.filter((s) => s !== target);
        if (this.settings.isPublic && target.ip && target.ip !== seat.ip) this.banned.add(target.ip);
        if (target.ws) this.reject(target.ws, 'kicked');
        this.broadcastLobby();
        break;
      }
      case 'start':
        if (isHost && !this.game) this.start(seat);
        break;
      case 'again':
        if (isHost && this.game?.over) this.backToLobby();
        break;
      case 'leave': {
        const ws = seat.ws;
        seat.ws = null;
        if (this.game) {
          seat.token = '';
          seat.lostAt = 1;            // no grace period for a deliberate exit
          this.expire(seat);
        } else this.seats = this.seats.filter((s) => s !== seat);
        this.passHost();
        this.broadcastLobby();
        try { ws?.close(1000, 'left'); } catch { /* ignore */ }
        break;
      }
    }
  }

  // ------------------------------------------------------------ match

  private start(host: Seat) {
    if (this.seats.length < 4) { this.send(host.ws, { t: 'error', code: 'needPlayers' }); return; }
    const specs: PlayerSpec[] = this.seats.map((s) => ({ id: s.id, name: s.name, color: s.color, look: s.look, isBot: s.isBot, personality: s.isBot ? s.personality : undefined }));
    const settings = { ...this.settings, impostors: Math.min(this.settings.impostors, maxImpostorsFor(specs.length)) };
    const game = new Game({ settings, players: specs, lang: host.lang });
    this.game = game;
    this.director = new BotDirector(game);
    game.on((e, to) => {
      this.sendIn = 0;    // follow up with fresh views right away
      for (const s of this.seats) if (s.ws && (!to || to.includes(s.id))) this.send(s.ws, { t: 'ev', e });
    });
    for (const s of this.seats) s.chatKey = '';
    this.last = Date.now();
    this.broadcastLobby();
    for (const s of this.seats) this.sendView(s);
    this.ensureTimer();
  }

  private backToLobby() {
    this.game = null;
    this.director = null;
    this.seats = this.seats.filter((s) => s.isBot || s.ws);
    this.passHost();
    this.broadcastLobby();
  }

  /** A disconnected player's grace period is over. */
  private expire(seat: Seat) {
    const game = this.game;
    if (!game) return;
    const p = game.player(seat.id);
    if (!p || p.left || game.over) return;
    if (this.settings.botsReplaceLeavers) {
      if (!p.botControlled) this.director!.setControlled(seat.id, true);
    } else if (seat.lostAt === 1 || Date.now() - seat.lostAt > GRACE_REMOVE) {
      game.removePlayer(seat.id);
    }
  }

  private ensureTimer() {
    if (this.stop) return;
    this.last = Date.now();
    this.stop = this.env.every(TICK_MS, () => this.tick());
  }

  private stopTimer() {
    this.stop?.();
    this.stop = null;
  }

  private tick() {
    const now = Date.now();
    const dt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    const humans = this.seats.filter((s) => !s.isBot);
    const connected = humans.filter((s) => s.ws);
    this.emptySince = connected.length ? 0 : this.emptySince || now;

    this.announce();

    if (!this.game) {
      const stale = humans.filter((s) => !s.ws && now - s.lostAt > GRACE_LOBBY);
      if (stale.length) {
        this.seats = this.seats.filter((s) => !stale.includes(s));
        this.passHost();
        this.broadcastLobby();
      }
      if (connected.length && now - this.lastActivity > IDLE_LOBBY) {
        for (const s of connected) this.reject(s.ws!, 'closed');
        this.seats = [];
      }
      if (!this.seats.some((s) => !s.isBot)) { this.seats = []; this.announce(); this.stopTimer(); }
      return;
    }

    if (this.emptySince && now - this.emptySince > EMPTY_MATCH) {
      this.game = null;
      this.director = null;
      this.seats = [];
      this.announce();
      this.stopTimer();
      return;
    }
    for (const s of humans) if (!s.ws && now - s.lostAt > GRACE_MATCH) this.expire(s);

    const game = this.game;
    let left = dt;
    while (left > 0.001) {
      const step = Math.min(0.05, left);
      left -= step;
      game.step(step);
      this.director!.step(step);
    }
    this.sendIn -= dt;
    if (this.sendIn <= 0) {
      this.sendIn = game.phase === 'play' ? 1 / 15 : game.phase === 'over' ? 1 : 1 / 8;
      for (const s of connected) this.sendView(s);
    }
  }

  // ------------------------------------------------------------ output

  private sendView(seat: Seat) {
    if (!seat.ws || !this.game || !this.game.player(seat.id)) return;
    const view = this.game.viewFor(seat.id);
    let chatKept = false;
    if (view.meeting) {
      const chat = view.meeting.chat;
      const key = `${view.meeting.number}:${chat.length}:${chat[chat.length - 1]?.id ?? 0}`;
      if (key === seat.chatKey) { view.meeting = { ...view.meeting, chat: [] }; chatKept = true; }
      else seat.chatKey = key;
    }
    this.send(seat.ws, { t: 'view', view, chatKept });
  }

  private broadcastLobby() {
    const state: LobbyState = {
      code: this.code,
      settings: this.settings,
      running: !!this.game,
      players: this.seats.map((s) => ({ id: s.id, name: s.name, color: s.color, look: s.look, isBot: s.isBot, connected: s.isBot || !!s.ws, host: s.id === this.host })),
    };
    for (const s of this.seats) if (s.ws) this.send(s.ws, { t: 'lobby', state });
    this.announce();
  }

  /** Keep the public directory up to date; private rooms never appear there. */
  private announce() {
    const humans = this.seats.filter((s) => !s.isBot && s.ws);
    const host = humans.find((s) => s.id === this.host) ?? humans[0];
    const listing: LobbyListing | null = this.settings.isPublic && host ? {
      code: this.code, host: host.name, color: host.color, look: host.look, lang: host.lang,
      players: this.seats.length, humans: this.seats.filter((s) => !s.isBot).length,
      max: this.settings.maxPlayers, running: !!this.game, mode: this.settings.mode, view: this.settings.view,
    } : null;
    const next = listing ? JSON.stringify(listing) : '';
    const now = Date.now();
    if (next === this.listed && (!listing || now - this.listedAt < HEARTBEAT)) return;
    this.listed = next;
    this.listedAt = now;
    this.env.report(this.code, listing)?.catch((err: unknown) => { console.error('directory report failed', err); this.listed = '?'; });
  }

  private send(ws: Socket | null, msg: ServerMsg) {
    try { ws?.send(JSON.stringify(msg)); } catch { /* socket is closing */ }
  }
}
