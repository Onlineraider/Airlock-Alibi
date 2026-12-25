// The list of public lobbies. There is exactly one of these objects; rooms tell
// it about themselves and players read it. Nothing private ever gets here.
import type { LobbyListing } from '../shared/protocol';

const TTL = 80_000;                   // silent entries vanish after this
const LIMIT = 40;

interface Stored { listing: LobbyListing; seen: number; }

export class Directory {
  private rooms: Map<string, Stored> | null = null;

  constructor(private state: DurableObjectState) {}

  private async load(): Promise<Map<string, Stored>> {
    // kept in storage as well, so the list survives the object going to sleep
    this.rooms ??= await this.state.storage.list<Stored>();
    return this.rooms;
  }

  async fetch(request: Request): Promise<Response> {
    const rooms = await this.load();
    const now = Date.now();
    if (request.method === 'POST') {
      const { code, listing } = (await request.json()) as { code: string; listing: LobbyListing | null };
      if (listing) {
        const entry = { listing, seen: now };
        rooms.set(code, entry);
        await this.state.storage.put(code, entry);
      } else if (rooms.delete(code)) await this.state.storage.delete(code);
      return new Response('ok');
    }
    const stale = [...rooms].filter(([, e]) => now - e.seen > TTL).map(([code]) => code);
    for (const code of stale) rooms.delete(code);
    if (stale.length) await this.state.storage.delete(stale.slice(0, 128));
    // lobbies you can actually join come first, the busiest at the top
    const joinable = (l: LobbyListing) => !l.running && l.humans < l.max;
    const lobbies = [...rooms.values()].map((e) => e.listing)
      .sort((a, b) => Number(joinable(b)) - Number(joinable(a)) || b.humans - a.humans)
      .slice(0, LIMIT);
    return Response.json({ lobbies });
  }
}
