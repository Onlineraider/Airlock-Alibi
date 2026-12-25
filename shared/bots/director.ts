// Runs all bot brains of a match and paces the meeting chat so it reads like a
// conversation instead of a burst of messages.
import type { Game } from '../game';
import type { ChatMsg, GameEvent } from '../types';
import { Brain } from './brain';
import { HideBrain } from './hide';
import { render, type Stmt } from './dialogue';
import { parseChat } from './parse';

export class BotDirector {
  brains = new Map<number, Brain>();
  private nextLineAt = 0;
  private used = new Set<string>();
  private casual = new Map<number, boolean>();
  private pending: Stmt | null = null;
  private heard: { from: number; stmts: Stmt[] }[] = [];

  constructor(private game: Game) {
    for (const p of game.players) if (p.botControlled) this.add(p.id);
    game.on((e, to) => this.onEvent(e, to));
  }

  private add(id: number): Brain {
    let b = this.brains.get(id);
    if (!b) {
      b = this.game.hide ? new HideBrain(this.game, id) : new Brain(this.game, id);
      this.brains.set(id, b);
      this.casual.set(id, this.game.rng.chance(b.trait.casual));
    }
    return b;
  }

  /** A bot takes over a disconnected player, or hands control back. */
  setControlled(id: number, on: boolean) {
    const p = this.game.player(id);
    if (!p || p.isBot) return;
    p.botControlled = on;
    if (on) this.add(id);
    else this.brains.delete(id);
  }

  private onEvent(e: GameEvent, to: number[] | null) {
    if (e.type === 'chat') { this.onChat(e.msg); return; }
    for (const [id, b] of this.brains) if (!to || to.includes(id)) b.onEvent(e);
  }

  private onChat(msg: ChatMsg) {
    if (msg.ghost) return;
    const stmts = this.pending ? [this.pending] : parseChat(msg.text, msg.from, this.game.players);
    this.pending = null;
    if (stmts.length) this.heard.push({ from: msg.from, stmts });
  }

  step(dt: number) {
    const g = this.game;
    for (const [id, b] of this.brains) {
      const p = g.player(id);
      if (!p || p.left) continue;
      b.update(dt);
    }
    while (this.heard.length) {
      const h = this.heard.shift()!;
      for (const b of this.brains.values()) for (const s of h.stmts) b.social.hear(h.from, s);
    }
    if (g.phase === 'discuss' || g.phase === 'vote') this.talk();
    if (g.phase === 'vote') {
      for (const [id, b] of this.brains) {
        if (g.phase !== 'vote') break;
        const p = g.player(id);
        if (!p?.alive) continue;
        const v = b.social.decideVote();
        if (v !== null) g.action(id, { t: 'vote', target: v });
      }
    }
  }

  private talk() {
    const g = this.game;
    if (g.time < this.nextLineAt) return;
    let best: { b: Brain; i: number; prio: number; at: number } | null = null;
    for (const b of this.brains.values()) {
      if (!b.me.alive) continue;
      b.social.queue.forEach((l, i) => {
        if (l.at > g.time) return;
        if (!best || l.prio > best.prio || (l.prio === best.prio && l.at < best.at)) best = { b, i, prio: l.prio, at: l.at };
      });
    }
    if (!best) return;
    const { b, i } = best as { b: Brain; i: number; prio: number; at: number };
    const line = b.social.queue.splice(i, 1)[0];
    const target = (line.stmt as { target?: number | null }).target;
    // no point talking about somebody who is gone
    if (target !== undefined && target !== null && !g.player(target)?.alive) return;
    const text = render(line.stmt, {
      lang: g.lang,
      personality: b.me.personality,
      casual: this.casual.get(b.id) ?? false,
      name: (id) => g.player(id)?.name ?? '?',
      rng: g.rng,
      used: this.used,
    });
    this.pending = line.stmt;
    if (g.action(b.id, { t: 'chat', text })) {
      b.social.hear(b.id, line.stmt);
      this.nextLineAt = g.time + g.rng.range(0.75, 1.5);
    }
    this.pending = null;
    if (this.used.size > 140) this.used.clear();
  }
}
