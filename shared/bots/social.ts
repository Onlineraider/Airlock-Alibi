// Meeting behaviour: what a bot says, how it updates its opinion from what
// others say, and how it votes.
import type { Brain } from './brain';
import type { Role } from '../types';
import type { Stmt, Why } from './dialogue';
import { roomCenter, STATIONS } from '../map';
import { COLORS } from '../constants';
import { unpackLook } from '../looks';

export interface Line { stmt: Stmt; at: number; prio: number; }

export class Social {
  queue: Line[] = [];
  private said = new Set<string>();
  private count = 0;
  private claims = new Map<number, string>();
  private accusedBy = new Map<number, Set<number>>();   // target -> speakers this meeting
  private defendedBy = new Map<number, Set<number>>();
  private heat = new Map<number, number>();             // public pressure on a player
  private announced = new Map<number, number>();        // speaker -> declared vote
  private myClaim: string | null = null;
  private bodyRoom: string | null = null;
  private victims: number[] = [];
  private knownVictims = new Set<number>();
  private seenThings: { kind: 'kill' | 'vent' | 'powers'; who: number; room: string; victim?: number; told: boolean }[] = [];
  private clue: { light: boolean; hat: boolean } | null = null;
  private mechanics = new Set<number>();                // who claimed to be one
  private lastAccused: number | null = null;
  private startT = 0;
  private voteAt: number | null = null;

  constructor(private b: Brain) {}

  private get g() { return this.b.game; }
  private get rng() { return this.b.rng; }
  private get me() { return this.b.me; }
  private alive(id: number) { const p = this.g.player(id); return !!p && p.alive && !p.left; }
  private others() { return this.g.living().filter((p) => p.id !== this.b.id); }

  /** A detective's finding: applied to own suspicions and told at the meeting. */
  gotClue(light: boolean, hat: boolean) {
    this.clue = { light, hat };
    this.weighClue(light, hat, 1);
  }

  private weighClue(light: boolean, hat: boolean, cred: number) {
    const g = this.g;
    for (const p of this.others()) {
      const hex = COLORS[p.color].hex;
      const [r, gr, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      const fits = (0.299 * r + 0.587 * gr + 0.114 * bl > 140) === light && (unpackLook(p.look).hat > 0) === hat;
      this.b.mem.add(p.id, 'near_scene', (fits ? 0.55 : -0.7) * cred, g.time, g.stats.meetings);
    }
  }

  witnessed(kind: 'kill' | 'vent' | 'powers', who: number, room: string, victim?: number) {
    this.seenThings.push({ kind, who, room, victim, told: false });
  }

  private queueLine(stmt: Stmt, prio: number, lo: number, hi: number) {
    const t = (stmt as { target?: number | null }).target;
    const key = `${stmt.k}:${t ?? ''}`;
    if (this.me.gagged || this.said.has(key) || this.count >= (this.b.me.personality === 'quiet' ? 4 : 7)) return;
    this.said.add(key);
    this.count++;
    this.queue.push({ stmt, prio, at: this.g.time + this.rng.range(lo, hi) * this.b.trait.delay });
  }

  private chance(p: number) { return this.rng.chance(Math.min(1, p)); }

  // ---------------------------------------------------------------- start of a meeting

  begin(caller: number, reason: 'body' | 'emergency', bodyId: number | null, bodyRoom: string | null) {
    const g = this.g, mem = this.b.mem, now = g.time, m = g.stats.meetings;
    this.queue = [];
    this.said.clear();
    this.count = 0;
    this.claims.clear();
    this.accusedBy.clear();
    this.defendedBy.clear();
    this.heat.clear();
    this.announced.clear();
    this.myClaim = null;
    this.lastAccused = null;
    this.bodyRoom = bodyRoom;
    this.startT = now;
    this.voteAt = null;
    this.victims = g.players.filter((p) => !p.alive && !p.ejected && !this.knownVictims.has(p.id)).map((p) => p.id);
    for (const v of this.victims) this.knownVictims.add(v);
    if (!this.me.alive) return;

    if (!this.b.hostile) this.reviewDeaths(bodyId);

    // the speaker who started it explains why
    if (caller === this.b.id) {
      if (reason === 'body' && bodyId !== null) this.queueLine({ k: 'found', room: bodyRoom ?? 'hall', victim: bodyId }, 10, 0.4, 1.4);
      else {
        const top = this.b.hostile ? null : this.topSuspect();
        const t = top && top.score > 2 ? top.id : null;
        this.queueLine({ k: 'called', target: t }, 10, 0.4, 1.4);
        if (t !== null) this.accuse(t, 8, 2, 4);
      }
    }
    if (this.me.perk === 'jester') this.openJester();
    else if (this.me.perk === 'hangman' && this.me.mark !== null && this.alive(this.me.mark)) this.openHangman(this.me.mark);
    else if (this.b.hostile) this.openImpostor(caller, reason);
    else this.openCrew(caller, reason);
    void mem; void m;
  }

  private reviewDeaths(reported: number | null) {
    const g = this.g, mem = this.b.mem, now = g.time, m = g.stats.meetings;
    for (const v of this.victims) {
      const seen = mem.lastSeen(v);
      if (seen && now - seen.t1 < 45) {
        const fresh = now - seen.t1 < 15;
        const company = [...seen.withIds].filter((id) => id !== this.b.id && this.alive(id));
        for (const id of company) mem.add(id, 'last_with', (fresh ? 1.7 : 0.7) / Math.sqrt(company.length), now, m, seen.room);
      }
    }
    if (reported === null || !this.bodyRoom) return;
    const c = this.bodyRoom === 'hall' ? null : roomCenter(this.bodyRoom);
    for (const p of this.others()) {
      const s = mem.lastSeen(p.id);
      if (!s || !c) continue;
      if (s.room === this.bodyRoom && now - s.t1 < 18) mem.add(p.id, 'near_scene', 0.5, now, m, this.bodyRoom);
      else if (now - s.t1 < 4 && Math.hypot(s.x - c.x, s.y - c.y) > 1100) mem.add(p.id, 'near_scene', -0.6, now, m);
    }
  }

  /** A jester talks itself into trouble: shaky alibis and odd remarks. */
  private openJester() {
    const room = this.rng.pick(STATIONS.map((s) => s.room).filter((r) => r !== this.b.mem.myRoom(this.startT)));
    if (this.chance(0.7)) this.queueLine({ k: 'where', room }, 4, 1.5, 6);
    if (this.chance(0.5)) this.queueLine({ k: 'deny' }, 3, 3, 10);
    if (this.chance(0.35)) this.queueLine({ k: 'vouch', target: this.rng.pick(this.others()).id, room }, 3, 5, 12);
    if (this.chance(0.3)) this.queueLine({ k: 'skip' }, 1, 9, 16);
  }

  /** A hangman pushes one name, with whatever sounds plausible. */
  private openHangman(target: number) {
    if (this.chance(0.6)) this.sayWhere(4, 2, 8);
    this.lastAccused = target;
    if (this.bodyRoom && this.chance(0.4)) this.queueLine({ k: 'sawAt', target, room: this.bodyRoom }, 6, 2, 6);
    this.queueLine({ k: 'accuse', target, why: 'gut' }, 6, 3, 9);
    this.queueLine({ k: 'voteCall', target }, 5, 9, 15);
  }

  private openCrew(caller: number, reason: 'body' | 'emergency') {
    const b = this.b, mem = b.mem, talk = b.trait.talk;
    for (const s of this.seenThings) {
      if (s.told || !this.alive(s.who)) continue;
      s.told = true;
      // a mechanic is allowed in there and need not report every other one
      if (s.kind === 'vent' && this.me.perk === 'mechanic') continue;
      this.lastAccused = s.who;
      if (s.kind === 'kill') this.queueLine({ k: 'sawKill', target: s.who, victim: s.victim, room: s.room }, 9, 0.6, 2.4);
      else if (s.kind === 'powers') this.queueLine({ k: 'sawPowers', target: s.who, room: s.room }, 9, 0.7, 2.6);
      else this.queueLine({ k: 'sawVent', target: s.who, room: s.room }, 9, 0.8, 2.8);
      this.queueLine({ k: 'voteCall', target: s.who }, 5, 6, 11);
    }
    // what an ability told me
    for (const p of this.others()) {
      if (!mem.evidence.get(p.id)?.some((e) => e.why === 'sensed')) continue;
      this.lastAccused = p.id;
      this.queueLine({ k: 'knows', target: p.id }, 9, 0.8, 3);
      this.queueLine({ k: 'voteCall', target: p.id }, 5, 6, 11);
    }
    if (this.clue) {
      this.queueLine({ k: 'clue', ...this.clue }, 7, 2, 5);
      this.clue = null;
    }
    this.seenThings = this.seenThings.filter((s) => !s.told);

    if (caller !== b.id && this.chance(talk * 0.7)) this.sayWhere(4, 2, 9);
    if (caller !== b.id && this.chance(this.me.personality === 'aggressive' || this.me.personality === 'veteran' ? 0.4 : 0.14)) {
      this.queueLine({ k: 'askWhere', target: null }, 5, 1, 4);
    }
    const top = this.topSuspect();
    if (top && !mem.certain(top.id) && top.id !== this.me.love) {
      const ev = mem.strongest(top.id);
      if (ev && top.score > b.trait.threshold * 0.8 && this.chance(talk)) this.accuse(top.id, 6, 3, 9);
    }
    // useful details even when there is nothing suspicious to report
    const dead = this.victims[0];
    const gone = dead === undefined ? undefined : mem.lastSeen(dead);
    if (dead !== undefined && gone && gone.room !== 'hall' && this.g.time - gone.t1 < 40 && this.chance(talk * 0.35)) this.queueLine({ k: 'sawVictim', victim: dead, room: gone.room }, 3, 4, 11);
    if (reason === 'body' && this.bodyRoom && this.bodyRoom !== 'hall' && caller !== b.id && this.chance(talk * 0.16)) this.queueLine({ k: 'askNear', room: this.bodyRoom }, 4, 3, 8);
    if (this.chance(talk * 0.3)) this.queueLine({ k: 'askQuiet', target: this.rng.pick(this.others()).id }, 2, 11, 18);

    // share who was last with the victim
    const victim = this.victims[0];
    if (victim !== undefined && this.chance(talk * 0.5)) {
      const s = mem.lastSeen(victim);
      const comp = s && this.g.time - s.t1 < 20 ? [...s.withIds].find((id) => id !== b.id && this.alive(id)) : undefined;
      if (s && comp !== undefined) this.queueLine({ k: 'lastWith', target: comp, victim, room: s.room }, 4, 4, 10);
    }
    const buddy = this.others().find((p) => (mem.together.get(p.id) ?? 0) > 9 && mem.score(p.id) < 0);
    if (buddy && reason === 'body' && this.chance(talk * 0.4)) this.queueLine({ k: 'vouch', target: buddy.id, room: mem.myRoom(this.g.time) }, 3, 6, 14);
    if (!top || top.score < 0.6) {
      if (this.chance(talk * 0.45)) this.queueLine(this.chance(0.5) ? { k: 'noInfo' } : { k: 'skip' }, 1, 8, 16);
    }
  }

  private openImpostor(caller: number, reason: 'body' | 'emergency') {
    const b = this.b, talk = b.trait.talk, skill = b.skill;
    if (caller !== b.id && this.chance(talk * 0.75)) this.sayWhere(4, 2, 9);
    if (caller !== b.id && this.chance(talk * 0.2)) this.queueLine({ k: 'askWhere', target: null }, 5, 1.5, 5);
    // steer suspicion onto a crewmate
    const scheming = this.me.personality === 'manipulator' ? 0.65 : this.me.personality === 'aggressive' ? 0.4 : 0.18;
    if (reason === 'body' && this.bodyRoom && this.chance(scheming * skill.plan)) {
      const partners = b.partners();
      const marks = this.others().filter((p) => !partners.includes(p.id));
      const seenNear = marks.filter((p) => { const s = b.mem.lastSeen(p.id); return s && s.room === this.bodyRoom && this.g.time - s.t1 < 25; });
      const mark = seenNear.length ? this.rng.pick(seenNear) : marks.length && this.me.personality === 'manipulator' && this.chance(0.35) ? this.rng.pick(marks) : null;
      if (mark) {
        this.lastAccused = mark.id;
        this.queueLine({ k: 'sawAt', target: mark.id, room: this.bodyRoom }, 6, 3, 8);
      }
    }
    if (this.chance(talk * 0.25)) this.queueLine({ k: 'skip' }, 1, 9, 17);
  }

  /** The room this bot says it was in. Impostors keep their story consistent. */
  private claimRoom(): string {
    if (this.myClaim) return this.myClaim;
    const mem = this.b.mem;
    let room = mem.myRoom(this.startT);
    if (this.b.hostile) {
      const k = this.b.lastKill;
      const bad = new Set([this.bodyRoom, k && this.startT - k.t < 45 ? k.room : null]);
      if (bad.has(room) || (k && this.startT - k.t < 25 && this.chance(this.b.skill.plan * 0.5))) {
        const visited = [...mem.own].reverse().map((s) => s.room).filter((r) => r !== 'hall' && !bad.has(r));
        room = visited[0] ?? this.rng.pick(STATIONS.map((s) => s.room).filter((r) => !bad.has(r)));
      }
    }
    return (this.myClaim = room);
  }

  private sayWhere(prio: number, lo: number, hi: number) {
    const room = this.claimRoom();
    const mate = this.others().find((p) => {
      const s = this.b.mem.lastSeen(p.id);
      return s && s.room === room && this.startT - s.t1 < 6 && (this.b.mem.together.get(p.id) ?? 0) > 4;
    });
    this.queueLine({ k: 'where', room, withId: mate && this.chance(0.6) ? mate.id : undefined }, prio, lo, hi);
  }

  private accuse(target: number, prio: number, lo: number, hi: number) {
    const ev = this.b.mem.strongest(target);
    const why: Why = ev && ev.why !== 'heard' && ev.why !== 'rumor' ? ev.why : ev ? 'heard' : 'gut';
    this.lastAccused = target;
    this.queueLine({ k: 'accuse', target, why, room: ev?.room }, prio, lo, hi);
  }

  private topSuspect(): { id: number; score: number } | null {
    let best: { id: number; score: number } | null = null;
    const partners = this.b.partners();
    for (const p of this.others()) {
      if (partners.includes(p.id) || p.id === this.me.love) continue;
      const score = this.b.mem.score(p.id);
      if (!best || score > best.score) best = { id: p.id, score };
    }
    return best;
  }

  // ---------------------------------------------------------------- listening

  private bump(id: number, v: number) { this.heat.set(id, (this.heat.get(id) ?? 0) + v); }
  private note(map: Map<number, Set<number>>, target: number, speaker: number) {
    let s = map.get(target);
    if (!s) map.set(target, (s = new Set()));
    s.add(speaker);
  }

  /** How much this bot believes a given speaker. */
  private trust(speaker: number): number {
    const mem = this.b.mem;
    if (mem.certain(speaker)) return 0.05;
    if (mem.cleared.has(speaker)) return 1.25;
    return Math.max(0.2, Math.min(1.05, 0.8 - mem.score(speaker) * 0.18));
  }

  /** Did I see `id` somewhere far from `room` just before the meeting? */
  private contradiction(id: number, room: string): string | null {
    if (!this.b.skill.contradictions || room === 'hall') return null;
    const list = this.b.mem.sightings.get(id);
    if (!list) return null;
    // only a sighting so fresh and so far away that walking cannot explain it counts
    const last = list[list.length - 1];
    if (last.t1 < this.startT - 4 || last.room === 'hall' || last.t1 - last.t0 < 1.2) return null;
    if (list.some((s) => s.room === room && s.t1 > this.startT - 30)) return null;
    const c = roomCenter(room);
    return Math.hypot(last.x - c.x, last.y - c.y) > 900 ? last.room : null;
  }

  private wasWithMe(id: number): boolean {
    const s = this.b.mem.lastSeen(id);
    return !!s && this.startT - s.t1 < 3 && s.withIds.has(this.b.id) && (this.b.mem.together.get(id) ?? 0) > 6;
  }

  hear(speaker: number, st: Stmt) {
    if (speaker === this.b.id) {
      if (st.k === 'voteCall') this.announced.set(speaker, st.target);
      return;
    }
    // public pressure is tracked by everybody
    const target = (st as { target?: number | null }).target ?? null;
    if (target !== null) {
      if (st.k === 'sawKill' || st.k === 'sawVent' || st.k === 'sawPowers' || st.k === 'knows') { this.bump(target, 3); this.note(this.accusedBy, target, speaker); }
      else if (st.k === 'accuse' || st.k === 'counter' || st.k === 'voteCall') { this.bump(target, 1); this.note(this.accusedBy, target, speaker); }
      else if (st.k === 'agree' || st.k === 'lastWith' || st.k === 'lie') { this.bump(target, 0.6); this.note(this.accusedBy, target, speaker); }
      else if (st.k === 'vouch' || st.k === 'clear') { this.bump(target, -1.2); this.note(this.defendedBy, target, speaker); }
      else if (st.k === 'doubt') { this.bump(target, -0.4); this.note(this.defendedBy, target, speaker); }
    }
    if (st.k === 'voteCall') this.announced.set(speaker, st.target);
    if (st.k === 'found') this.bodyRoom = st.room;
    if (!this.me.alive) return;
    if (this.b.hostile) this.hearAsImpostor(speaker, st);
    else this.hearAsCrew(speaker, st);
  }

  private answer(speaker: number, st: Stmt): boolean {
    const talk = this.b.trait.talk;
    if (st.k === 'askWhere') {
      if (st.target === this.b.id) { this.said.delete('where:'); this.sayWhere(8, 1, 2.8); }
      else if (st.target === null && this.chance(talk + 0.1)) this.sayWhere(6, 1.2, 6);
      return true;
    }
    if (st.k === 'askWho') {
      const top = this.b.hostile ? this.leadingCrew() : this.topSuspect();
      if (top && top.score > 0.9 && this.chance(talk)) this.accuse(top.id, 6, 1.5, 4);
      else if (this.chance(talk * 0.5)) this.queueLine({ k: 'noInfo' }, 3, 1.5, 5);
      return true;
    }
    if (st.k === 'askWhy') {
      const t = st.target ?? this.lastAccused;
      if (t !== null && this.lastAccused === t) {
        const ev = this.b.mem.strongest(t);
        this.said.delete(`why:${t}`);
        this.queueLine({ k: 'why', target: t, why: this.b.hostile ? this.rng.pick(['gut', 'heard', 'near_scene'] as const) : !ev ? 'gut' : ev.why === 'rumor' ? 'heard' : ev.why, room: ev?.room ?? this.bodyRoom ?? 'hall' }, 8, 1.2, 3);
      }
      return true;
    }
    if (st.k === 'askNear') {
      if (this.claimRoom() === st.room) { this.said.delete('where:'); this.sayWhere(6, 1.2, 4); }
      else if (!this.b.hostile) {
        const seen = this.others().find((p) => p.id !== speaker && this.b.mem.sightings.get(p.id)?.some((s) => s.room === st.room && this.startT - s.t1 < 20));
        if (seen && this.chance(talk * 0.6)) this.queueLine({ k: 'sawAt', target: seen.id, room: st.room }, 5, 1.5, 5);
      }
      return true;
    }
    if (st.k === 'askQuiet') {
      if (st.target === this.b.id) {
        this.said.delete('where:');
        if (this.chance(0.5)) this.sayWhere(7, 1.2, 3);
        else this.queueLine({ k: 'noInfo' }, 7, 1.2, 3);
      }
      return true;
    }
    if (st.k === 'greet') {
      if (this.chance(0.1)) this.queueLine({ k: 'greet' }, 2, 1, 3);
      return true;
    }
    return false;
  }

  private defend(accuser: number, serious: boolean) {
    const p = this.me.personality;
    this.said.delete('deny:');
    this.queueLine({ k: 'deny' }, 8, 0.9, 2.6);
    this.said.delete('where:');
    if (serious || this.chance(0.7)) this.sayWhere(7, 2.4, 5);
    const counter = serious ? 0.8 : p === 'aggressive' || p === 'manipulator' ? 0.6 : p === 'nervous' ? 0.15 : 0.3;
    if (this.chance(counter) && this.alive(accuser)) {
      this.lastAccused = accuser;
      this.queueLine({ k: 'counter', target: accuser }, 7, 3, 6);
    }
  }

  private hearAsCrew(speaker: number, st: Stmt) {
    const b = this.b, mem = b.mem, now = this.g.time, m = this.g.stats.meetings, talk = b.trait.talk;
    if (this.answer(speaker, st)) return;
    const cred = this.trust(speaker);
    switch (st.k) {
      case 'claim': {
        if (st.role !== 'mechanic' || !this.g.settings.roles.mechanic) break;
        this.mechanics.add(speaker);
        // more claims than the lobby has mechanics means somebody is lying
        if (this.mechanics.size <= this.g.settings.roles.mechanic[0]) mem.excuseVent(speaker);
        break;
      }
      case 'clue':
        this.weighClue(st.light, st.hat, cred);
        break;
      case 'sawKill':
      case 'sawVent':
      case 'sawPowers':
      case 'knows': {
        const w = st.k === 'sawKill' ? 3.8 : st.k === 'sawVent' ? (this.g.settings.roles.mechanic ? 1.6 : 3.2) : 3.3;
        if (st.k === 'sawVent' && st.target === b.id && this.me.perk === 'mechanic') {
          this.said.delete('claim:');
          this.queueLine({ k: 'claim', role: 'mechanic' }, 9, 0.9, 2.4);
          break;
        }
        if (st.target === b.id) {
          mem.add(speaker, 'false_claim', 9, now, m);
          this.defend(speaker, true);
        } else if (mem.certain(speaker)) {
          this.queueLine({ k: 'doubt', target: st.target }, 5, 1.5, 4);
        } else if (mem.cleared.has(st.target) || (st.k === 'sawKill' && this.wasWithMe(st.target))) {
          mem.add(speaker, 'false_claim', 3.2, now, m);
          this.queueLine({ k: 'vouch', target: st.target, room: mem.myRoom(this.startT) }, 7, 1.2, 3.5);
        } else {
          mem.add(st.target, 'heard', w * cred, now, m, st.k === 'knows' ? undefined : st.room);
          if (!mem.certain(st.target) && this.chance(talk * 0.5)) {
            this.queueLine(this.chance(0.25) ? { k: 'askWhere', target: st.target } : { k: 'agree', target: st.target }, 3, 2, 7);
          }
        }
        break;
      }
      case 'sawAt':
        if (st.target === b.id) {
          if (st.room !== this.claimRoom()) { mem.add(speaker, 'false_claim', 2, now, m); this.defend(speaker, false); }
        } else if (st.room === this.bodyRoom) mem.add(st.target, 'heard', 1.1 * cred, now, m, st.room);
        break;
      case 'lastWith':
        if (st.target === b.id) this.defend(speaker, false);
        else mem.add(st.target, 'heard', 1.1 * cred, now, m, st.room);
        break;
      case 'accuse':
      case 'counter':
      case 'voteCall': {
        const t = st.target;
        if (t === b.id) {
          mem.add(speaker, 'gut', 0.35, now, m);
          if (st.k !== 'voteCall' || this.chance(0.5)) this.defend(speaker, false);
          break;
        }
        if (!this.alive(t)) break;
        mem.add(t, 'rumor', (st.k === 'counter' ? 0.2 : 0.5) * cred, now, m);
        const mine = mem.score(t);
        if ((mem.cleared.has(t) || this.wasWithMe(t)) && this.chance(talk)) {
          this.queueLine({ k: 'vouch', target: t, room: mem.myRoom(this.startT) }, 6, 1.5, 4.5);
        } else if (mine > b.trait.threshold && this.chance(talk * 0.6)) {
          this.queueLine({ k: 'agree', target: t }, 3, 2, 7);
        } else if (mine < 0.3 && this.chance(talk * 0.22)) {
          this.queueLine(this.chance(0.6) ? { k: 'askWhy', target: t } : { k: 'doubt', target: t }, 3, 2, 6);
        }
        break;
      }
      case 'agree':
        if (st.target !== b.id) mem.add(st.target, 'rumor', 0.25 * cred, now, m);
        break;
      case 'vouch':
        mem.add(st.target, 'heard', -1.1 * cred, now, m);
        break;
      case 'clear':
        mem.add(st.target, 'heard', -3 * cred, now, m);
        break;
      case 'doubt':
        mem.add(st.target, 'heard', -0.2 * cred, now, m);
        break;
      case 'why':
        if (st.why === 'kill' || st.why === 'vent') break;
        mem.add(st.target, 'rumor', 0.35 * cred, now, m, st.room);
        break;
      case 'lie':
        if (st.target === b.id) { mem.add(speaker, 'false_claim', 1.5, now, m); this.defend(speaker, true); }
        else mem.add(st.target, 'heard', 1.4 * cred, now, m);
        break;
      case 'where': {
        this.claims.set(speaker, st.room);
        const actual = this.contradiction(speaker, st.room);
        if (actual) {
          mem.add(speaker, 'lied', 2.4, now, m, actual);
          this.lastAccused = speaker;
          this.queueLine({ k: 'lie', target: speaker, room: actual }, 8, 1.2, 3.5);
        } else {
          const s = mem.lastSeen(speaker);
          if (s && s.room === st.room && this.startT - s.t1 < 8) mem.add(speaker, 'heard', -0.35, now, m);
          if (st.room === this.bodyRoom) mem.add(speaker, 'near_scene', 0.25, now, m, st.room);
          if (s && s.room === st.room && st.room !== 'hall' && this.startT - s.t1 < 14 && st.withId !== b.id && this.chance(talk * 0.22)) {
            this.queueLine({ k: 'confirm', target: speaker, room: st.room }, 4, 1.2, 3.5);
          }
        }
        if (st.withId === b.id) {
          if (this.wasWithMe(speaker)) { if (this.chance(talk)) this.queueLine({ k: 'vouch', target: speaker, room: st.room }, 5, 1, 3); }
          else if (!s2(mem, speaker, this.startT)) { mem.add(speaker, 'lied', 1.8, now, m); this.queueLine({ k: 'doubt', target: speaker }, 6, 1, 3); }
        }
        break;
      }
      case 'confirm':
        mem.add(st.target, 'heard', -0.5 * cred, now, m);
        break;
      case 'skip':
        break;
    }
  }

  private leadingCrew(): { id: number; score: number } | null {
    const partners = this.b.partners();
    let best: { id: number; score: number } | null = null;
    for (const p of this.others()) {
      if (partners.includes(p.id)) continue;
      const score = this.heat.get(p.id) ?? 0;
      if (score > 0 && (!best || score > best.score)) best = { id: p.id, score };
    }
    return best;
  }

  private hearAsImpostor(speaker: number, st: Stmt) {
    const b = this.b, talk = b.trait.talk, partners = b.partners(), p = this.me.personality;
    if (this.answer(speaker, st)) return;
    const target = (st as { target?: number | null }).target ?? null;
    if (st.k === 'where') { this.claims.set(speaker, st.room); return; }
    if (target === null) return;
    const attack = st.k === 'sawKill' || st.k === 'sawVent' || st.k === 'sawPowers' || st.k === 'knows' || st.k === 'accuse' || st.k === 'voteCall' || st.k === 'lie' || st.k === 'lastWith' || st.k === 'sawAt' || st.k === 'counter';
    if (!attack) return;
    const hard = st.k === 'sawKill' || st.k === 'sawVent' || st.k === 'sawPowers' || st.k === 'knows';
    if (target === b.id) {
      this.defend(speaker, hard);
      return;
    }
    if (partners.includes(target)) {
      // protect a partner a little, or cut them loose when it is hopeless
      if (hard && this.chance(0.45)) this.queueLine({ k: 'agree', target }, 3, 2, 6);
      else if (!hard && this.chance(0.3 * talk)) this.queueLine({ k: 'doubt', target }, 3, 2, 6);
      return;
    }
    if (partners.includes(speaker)) {
      if (this.chance(0.3)) this.queueLine({ k: 'agree', target }, 3, 3, 8);
      return;
    }
    const eager = p === 'manipulator' ? 0.7 : p === 'aggressive' ? 0.55 : 0.3;
    if (this.chance(eager * talk)) {
      this.lastAccused = target;
      this.queueLine({ k: 'agree', target }, 3, 2, 7);
    } else if (this.chance(0.1)) this.queueLine({ k: 'askWhy', target }, 3, 2, 5);
  }

  // ---------------------------------------------------------------- voting

  /** Called during the voting phase. Returns a target once the bot has decided. */
  decideVote(): number | null {
    const g = this.g, meeting = g.meeting!;
    if (!this.me.alive || this.b.id in meeting.votes) return null;
    if (this.voteAt === null) {
      const p = this.me.personality;
      const max = Math.max(6, Math.min(30, g.settings.votingTime * 0.55));
      const t = p === 'aggressive' ? this.rng.range(1.5, max * 0.45) : p === 'quiet' || p === 'logical' ? this.rng.range(max * 0.45, max) : this.rng.range(3, max * 0.75);
      this.voteAt = g.time + t;
    }
    // wait while I still have something urgent to say
    if (g.time < this.voteAt || (this.queue.some((l) => l.prio >= 7) && g.phaseTime > 8)) return null;
    const perk = this.me.perk, mark = this.me.mark;
    if (perk === 'hangman' && mark !== null && this.alive(mark)) return mark;
    if (perk === 'jester') return this.chance(0.5) ? -1 : this.rng.pick(this.others()).id;
    const vote = this.b.hostile ? this.impostorVote() : this.crewVote();
    return vote === this.me.love ? -1 : vote;
  }

  private crewVote(): number {
    const g = this.g, b = this.b, mem = b.mem;
    let best = -1, bestScore = -Infinity;
    for (const p of this.others()) {
      if (p.id === this.me.love) continue;
      let s = mem.score(p.id);
      for (const [voter, t] of this.announced) if (t === p.id && voter !== b.id) s += 0.35 * this.trust(voter);
      s += this.rng.range(-b.skill.noise, b.skill.noise);
      if (s > bestScore) { bestScore = s; best = p.id; }
    }
    let threshold = b.trait.threshold;
    if (g.living().length <= 2 * g.living().filter((p) => p.role === 'imp').length + 2) threshold *= 0.6;   // a skip can lose the game now
    if (best >= 0 && bestScore >= threshold) return best;
    return -1;
  }

  private impostorVote(): number {
    const b = this.b, partners = b.partners();
    const partnerHeat = partners.filter((id) => this.alive(id)).map((id) => ({ id, h: this.heat.get(id) ?? 0 })).sort((a, c) => c.h - a.h)[0];
    if (partnerHeat && partnerHeat.h >= 4 && this.chance(0.55)) return partnerHeat.id;
    const lead = this.leadingCrew();
    if (lead && (lead.score >= 1.5 || this.g.living().length <= 5)) return lead.id;
    const enemy = [...(this.accusedBy.get(b.id) ?? [])].find((id) => this.alive(id) && !partners.includes(id));
    if (enemy !== undefined && this.chance(0.75)) return enemy;
    if (lead && this.chance(0.45)) return lead.id;
    return -1;
  }

  // ---------------------------------------------------------------- after

  afterEject(ejected: number | null, role: Role | null) {
    const g = this.g, mem = this.b.mem, now = g.time, m = g.stats.meetings;
    const votes = g.meeting?.votes ?? {};
    mem.decay();
    this.queue = [];
    this.seenThings = this.seenThings.filter((s) => s.who !== ejected);
    if (ejected === null || role === null || !this.me.alive) return;
    const backers = new Set<number>([...(this.accusedBy.get(ejected) ?? [])]);
    for (const [voter, t] of Object.entries(votes)) if (t === ejected) backers.add(Number(voter));
    for (const id of backers) {
      if (id === this.b.id || !this.alive(id)) continue;
      if (role === 'crew') mem.add(id, 'pushed', this.accusedBy.get(ejected)?.has(id) ? 0.9 : 0.35, now, m);
      else mem.add(id, 'pushed', -1.1, now, m);
    }
    if (role === 'imp') {
      for (const id of this.defendedBy.get(ejected) ?? []) if (id !== this.b.id && this.alive(id)) mem.add(id, 'pushed', 1.4, now, m);
    }
  }
}

function s2(mem: Brain['mem'], id: number, start: number): boolean {
  const s = mem.lastSeen(id);
  return !!s && start - s.t1 < 12;
}
