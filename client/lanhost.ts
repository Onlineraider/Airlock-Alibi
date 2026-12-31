// Inside the Android app this page can host lobbies for the local network. The
// app only moves bytes (LanServer.java); the rooms run here, with the same code
// the Cloudflare Worker uses.
import { RoomCore, type RoomHost, type Socket } from '../shared/room';
import type { LobbyListing } from '../shared/protocol';

/** The bridge MainActivity puts into the page. */
interface NativeHost {
  /** open or close the server for the network; answers with LanInfo as JSON */
  share(on: boolean): string | Promise<string>;
  send(id: number, text: string): void;
  close(id: number, code: number, reason: string): void;
  lobbies(json: string): void;
  invite(text: string): void;
  /** fetch the game files of release 1.1.n, then reload; missing in older apps */
  update?(n: number): void;
  booted?(): void;
}

export interface LanInfo { port: number; addresses: string[]; }

declare global {
  interface Window {
    AirlockHost?: NativeHost;
    __lan?: {
      open(id: number, path: string, ip: string): void;
      message(id: number, text: string): void;
      closed(id: number): void;
      tick(): void;
    };
  }
}

/** The app around this page, if there is one. */
export const nativeApp = () => window.AirlockHost;

const rooms = new Map<string, RoomCore>();
const conns = new Map<number, { code: string; message(data: unknown): void; close(): void }>();
const timers = new Set<() => void>();
const listings = new Map<string, LobbyListing>();
let hosting = false;

const env: RoomHost = {
  // the app drives the clock, so the match goes on while the screen is not redrawn
  every(_ms, fn) {
    timers.add(fn);
    return () => timers.delete(fn);
  },
  report(code, listing) {
    if (listing) listings.set(code, listing);
    else listings.delete(code);
    nativeApp()?.lobbies(JSON.stringify({ lobbies: [...listings.values()] }));
  },
};

/** Open the server to the network. Answers with the addresses others can use. */
export async function startHosting(): Promise<LanInfo> {
  hosting = true;
  return JSON.parse(await nativeApp()!.share(true)) as LanInfo;
}

export function stopHosting() {
  if (!hosting) return;
  hosting = false;
  for (const room of rooms.values()) room.shutdown();
  rooms.clear();
  conns.clear();
  timers.clear();
  listings.clear();
  void nativeApp()?.share(false);
}

if (window.AirlockHost) {
  window.__lan = {
    open(id, path, ip) {
      const host = nativeApp()!;
      const code = path.slice(path.lastIndexOf('/') + 1);
      if (!hosting) { host.close(id, 1001, 'closed'); return; }
      let room = rooms.get(code);
      if (!room) rooms.set(code, (room = new RoomCore(code, env)));
      const socket: Socket = {
        send: (data) => host.send(id, data),
        close: (status, reason) => host.close(id, status, reason),
      };
      conns.set(id, { code, ...room.connect(socket, ip) });
    },
    message(id, text) {
      conns.get(id)?.message(text);
    },
    closed(id) {
      const conn = conns.get(id);
      if (!conn) return;
      conns.delete(id);
      conn.close();
      if (rooms.get(conn.code)?.empty && ![...conns.values()].some((c) => c.code === conn.code)) rooms.delete(conn.code);
    },
    tick() {
      for (const fn of [...timers]) {
        try { fn(); } catch (err) { console.error(err); }
      }
    },
  };
}
