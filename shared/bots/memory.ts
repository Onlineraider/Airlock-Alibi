// A bot's private memory: what it has seen itself, and how much it suspects
// each other player, always with the reason attached.
import type { Difficulty, Personality } from '../types';
import type { Why } from './dialogue';

export interface Skill {
  react: [number, number];
  noise: number;           // random error on suspicion at voting time
  memory: number;          // seconds that details stay sharp
  contradictions: boolean; // compares other people's claims with own sightings
  watchTasks: boolean;     // notices faked tasks
  care: number;            // impostor: tolerated witness risk before killing
  vent: number;            // impostor: chance to use vents
  plan: number;            // impostor: chance to use sabotage cleverly
  // nobody walks like a route planner
  pace: number;       // share of full speed
  sway: number;       // radians off the ideal line, at most
  halt: number;       // chance per stretch to stop and think for a moment
  slow: number;       // seconds a chaser is behind: where to run and when to strike
  blunder: number;    // chance to flee the second best way
}

export const SKILLS: Record<Difficulty, Skill> = {
  easy: { react: [0.9, 2.2], noise: 1.1, memory: 30, contradictions: false, watchTasks: false, care: 0.9, vent: 0.2, plan: 0.25, pace: 0.84, sway: 0.5, halt: 0.14, slow: 0.5, blunder: 0.35 },
  normal: { react: [0.5, 1.3], noise: 0.45, memory: 75, contradictions: true, watchTasks: true, care: 0.45, vent: 0.55, plan: 0.6, pace: 0.91, sway: 0.34, halt: 0.08, slow: 0.3, blunder: 0.2 },
  hard: { react: [0.25, 0.7], noise: 0.12, memory: 240, contradictions: true, watchTasks: true, care: 0.1, vent: 0.8, plan: 0.9, pace: 0.97, sway: 0.14, halt: 0.02, slow: 0.12, blunder: 0.05 },
};

export interface Trait {
  talk: number;       // chance to volunteer things
  delay: number;      // multiplier on typing time
  threshold: number;  // suspicion needed before voting someone
  button: number;     // willingness to call meetings
  casual: number;     // chance to type casually
}

export const TRAITS: Record<Personality, Trait> = {
  aggressive: { talk: 0.95, delay: 0.7, threshold: 1.35, button: 0.9, casual: 0.7 },
  quiet: { talk: 0.35, delay: 1.5, threshold: 2.1, button: 0.3, casual: 0.8 },
  logical: { talk: 0.8, delay: 1.1, threshold: 1.88, button: 0.5, casual: 0.1 },
  nervous: { talk: 0.7, delay: 1.2, threshold: 1.5, button: 0.6, casual: 0.8 },
  veteran: { talk: 0.85, delay: 0.9, threshold: 1.73, button: 0.6, casual: 0.5 },
  manipulator: { talk: 0.9, delay: 0.95, threshold: 1.65, button: 0.6, casual: 0.4 },
  friendly: { talk: 0.75, delay: 1.0, threshold: 2.03, button: 0.4, casual: 0.6 },
};

export interface Sighting {
  room: string;
  t0: number;
  t1: number;
  x: number;
  y: number;
  withIds: Set<number>;
}

export interface Evidence { why: Why; w: number; room?: string; t: number; meeting: number; }

const HARD: Why[] = ['kill', 'powers', 'sensed'];

export class Memory {
  sightings = new Map<number, Sighting[]>();
  own: { room: string; t0: number; t1: number }[] = [];
  evidence = new Map<number, Evidence[]>();
  cleared = new Set<number>();          // seen doing a visual task
  together = new Map<number, number>(); // seconds spent close by

  see(id: number, room: string, t: number, x: number, y: number, others: number[]) {
    let list = this.sightings.get(id);
    if (!list) this.sightings.set(id, (list = []));
    const last = list[list.length - 1];
    if (last && last.room === room && t - last.t1 < 1.6) {
      last.t1 = t; last.x = x; last.y = y;
      for (const o of others) last.withIds.add(o);
    } else {
      list.push({ room, t0: t, t1: t, x, y, withIds: new Set(others) });
      if (list.length > 30) list.shift();
    }
  }

  logSelf(room: string, t: number) {
    const last = this.own[this.own.length - 1];
    if (last && last.room === room && t - last.t1 < 1.6) last.t1 = t;
    else {
      this.own.push({ room, t0: t, t1: t });
      if (this.own.length > 40) this.own.shift();
    }
  }

  lastSeen(id: number): Sighting | undefined {
    const l = this.sightings.get(id);
    return l?.[l.length - 1];
  }

  /** The last room (not hallway) I spent a moment in: what I would truthfully claim. */
  myRoom(now: number): string {
    for (let i = this.own.length - 1; i >= 0; i--) {
      const s = this.own[i];
      if (s.room !== 'hall' && (s.t1 - s.t0 >= 0.6 || i === this.own.length - 1)) return s.room;
    }
    return 'atrium';
  }

  add(id: number, why: Why, w: number, t: number, meeting: number, room?: string) {
    let list = this.evidence.get(id);
    if (!list) this.evidence.set(id, (list = []));
    const same = list.find((e) => e.why === why && e.meeting === meeting);
    if (same) {
      // repeating the same kind of hint counts, but with diminishing returns
      if (HARD.includes(why)) same.w = Math.max(same.w, w);
      else if (w > 0) same.w = Math.min(same.w + w * 0.35, Math.max(same.w, w) * 1.7);
      else same.w = Math.max(same.w + w * 0.35, Math.min(same.w, w) * 1.7);
      if (room) same.room = room;
      return;
    }
    list.push({ why, w, t, meeting, room });
  }

  score(id: number): number {
    let s = 0, hearsay = 0, rumor = 0;
    for (const e of this.evidence.get(id) ?? []) {
      if (e.why === 'heard') hearsay += e.w;
      else if (e.why === 'rumor') rumor += e.w;
      else s += e.w;
    }
    // many people repeating an opinion is not the same as evidence
    s += Math.max(-3, Math.min(3.8, hearsay)) + Math.max(-1.2, Math.min(0.9, rumor));
    if (this.cleared.has(id)) s -= 6;
    return s - Math.min(1.2, (this.together.get(id) ?? 0) / 25);
  }

  certain(id: number): boolean {
    // a vent is proof only while it carries full weight (no mechanics about)
    return (this.evidence.get(id) ?? []).some((e) => HARD.includes(e.why) || (e.why === 'vent' && e.w >= 8));
  }

  /** A vent turned out to have an innocent explanation. */
  excuseVent(id: number) {
    for (const e of this.evidence.get(id) ?? []) if (e.why === 'vent') e.w = Math.min(e.w, 0.6);
  }

  strongest(id: number): Evidence | undefined {
    return [...(this.evidence.get(id) ?? [])].filter((e) => e.w > 0).sort((a, b) => b.w - a.w)[0];
  }

  /** Circumstantial evidence fades; things seen with own eyes do not. */
  decay() {
    for (const list of this.evidence.values()) {
      for (const e of list) if (!HARD.includes(e.why) && !(e.why === 'vent' && e.w >= 8)) e.w *= e.why === 'heard' || e.why === 'rumor' ? 0.4 : 0.75;
    }
  }
}
