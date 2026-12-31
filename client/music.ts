// The score of Meridian Station and the sound of each of its rooms. Everything is
// written as small step sequencers on top of the synth in audio.ts.

export interface ToneOpts {
  f: number; d: number; type?: OscillatorType; g?: number; a?: number; to?: number; t?: number;
  lp?: number; bus?: AudioNode; rev?: number; pan?: number;
}
export interface NoiseOpts {
  d: number; g?: number; f?: number; to?: number; q?: number; type?: BiquadFilterType;
  t?: number; a?: number; bus?: AudioNode; rev?: number; pan?: number;
}
/** One note of the electric guitar, through its distorted amp. */
export interface GuitarOpts {
  n: number; t: number; d: number; g: number; bus: AudioNode;
  mute?: boolean;      // palm muted: short and dull
  bend?: number;       // start this many semitones low and pull up
  vibrato?: number;    // cents
}
export interface Synth { tone(o: ToneOpts): void; noise(o: NoiseOpts): void; guitar(o: GuitarOpts): void; }

export type TrackId =
  | 'menu' | 'lobby' | 'crew1' | 'crew2' | 'crew3' | 'saboteur' | 'ghost' | 'meeting' | 'vote' | 'eject'
  | 'reactor' | 'oxygen' | 'lights' | 'victory' | 'defeat' | 'hide' | 'chase';

/** The crew pieces take turns; a new one starts after every meeting. */
export const CREW_PIECES: TrackId[] = ['crew1', 'crew2', 'crew3'];

export const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

/** One sixteenth of a piece: i is the position in the bar, s the step length in seconds. */
interface Beat { synth: Synth; bus: AudioNode; step: number; i: number; bar: number; t: number; s: number; level?: number; }

export interface Piece { bpm: number; title: [en: string, de: string]; where: [en: string, de: string]; gain?: number; play(b: Beat): void; }

// ------------------------------------------------------------ instruments

function pad(b: Beat, notes: number[], len: number, g: number, lp: number) {
  for (const n of notes) {
    b.synth.tone({ f: midi(n) * 1.003, d: len * 0.7, a: len * 0.35, g, type: 'sawtooth', lp, t: b.t, bus: b.bus, rev: 0.35, pan: -0.25 });
    b.synth.tone({ f: midi(n) * 0.997, d: len * 0.7, a: len * 0.35, g, type: 'sawtooth', lp, t: b.t, bus: b.bus, pan: 0.25 });
  }
}
const bass = (b: Beat, n: number, len: number, g = 0.2, lp = 700) => b.synth.tone({ f: midi(n), d: len, g, type: 'triangle', lp, t: b.t, bus: b.bus });
const bell = (b: Beat, n: number, g: number, len = 1.1, pan = 0, delay = 0) => {
  b.synth.tone({ f: midi(n), d: len, g, t: b.t + delay, bus: b.bus, rev: 0.9, pan });
  b.synth.tone({ f: midi(n) * 2.76, d: len * 0.35, g: g * 0.18, t: b.t + delay, bus: b.bus, rev: 0.9, pan });
};
/** A soft electric piano: fundamental plus a quickly fading octave. */
const keys = (b: Beat, n: number, g: number, len = 0.45, pan = 0) => {
  b.synth.tone({ f: midi(n), d: len, g, type: 'triangle', lp: 2400, t: b.t, bus: b.bus, rev: 0.45, pan });
  b.synth.tone({ f: midi(n + 12) * 1.002, d: len * 0.35, g: g * 0.35, t: b.t, bus: b.bus, pan });
};
const lead = (b: Beat, n: number, len: number, g: number, type: OscillatorType = 'sine') => b.synth.tone({ f: midi(n), d: len, a: 0.03, g, type, lp: 2600, t: b.t, bus: b.bus, rev: 0.8 });
const kick = (b: Beat, g: number) => b.synth.tone({ f: 130, to: 42, d: 0.18, g, t: b.t, bus: b.bus });
const hat = (b: Beat, g: number, d = 0.035) => b.synth.noise({ d, g, f: 8000, type: 'highpass', t: b.t, bus: b.bus });
const snare = (b: Beat, g: number, f = 1800) => b.synth.noise({ d: 0.12, g, f, t: b.t, bus: b.bus, rev: 0.4 });

// ------------------------------------------------------------ the pieces

export const PIECES: Record<TrackId, Piece> = {
  // Dm9 Bbmaj7 Gm9 A7sus, then a brighter middle part with a tune
  menu: {
    bpm: 92, title: ['Meridian Station', 'Station Meridian'], where: ['Title screen', 'Titelbild'],
    play(b) {
      const { i, bar } = b;
      const section = Math.floor(bar / 8) % 4;       // intro, groove, bridge, groove
      const chords = section === 2
        ? [[53, 57, 60, 64, 67], [52, 55, 60, 64, 67], [50, 57, 60, 65, 69], [43, 55, 58, 62, 65]]
        : [[50, 57, 60, 64, 65], [46, 53, 57, 62, 65], [43, 50, 58, 62, 65], [45, 52, 57, 62, 64]];
      const c = chords[bar % 4];
      if (i === 0) pad(b, c.slice(1), b.s * 16, 0.02, 1100);
      if (i === 0 || i === 7 || i === 10) bass(b, c[0] - 12, b.s * 3, 0.22);
      const arp = [1, 3, 2, 4, 1, 4, 3, 2];
      if (i % 2 === 0) keys(b, c[arp[(i / 2 + bar) % 8]] + 12, 0.045, 0.28, i % 4 ? 0.4 : -0.4);
      if (section > 0) {
        if (i === 0 || i === 8 || (i === 11 && bar % 2 === 1)) kick(b, 0.3);
        if (i === 4 || i === 12) snare(b, 0.07);
        if (i % 2 === 1) hat(b, 0.022);
        if (i === 14 && bar % 4 === 3) hat(b, 0.03, 0.14);
      }
      const tunes: Record<number, number>[] = [{ 0: 74, 6: 77, 8: 76, 14: 72 }, { 2: 74, 6: 72, 10: 70 }, { 0: 70, 6: 69, 8: 67, 12: 65 }, { 0: 69, 4: 72, 8: 76, 12: 73 }];
      const bridge: Record<number, number>[] = [{ 0: 81, 6: 79, 12: 76 }, { 0: 79, 8: 72, 12: 74 }, { 0: 77, 6: 76, 10: 74 }, { 0: 74, 8: 70 }];
      const tune = section === 2 ? bridge[bar % 4] : section % 2 === 1 ? tunes[bar % 4] : undefined;
      if (tune?.[i] !== undefined) lead(b, tune[i], b.s * 4, 0.06);
    },
  },

  // easy swing while people trickle into the lobby
  lobby: {
    bpm: 98, title: ['Waiting room', 'Warteraum'], where: ['Lobby', 'Lobby'],
    play(b) {
      const { i, bar } = b;
      const c = [[48, 64, 67, 71], [45, 60, 64, 67], [50, 60, 65, 69], [43, 59, 65, 69]][bar % 4];
      const swung = { ...b, t: b.t + (i % 4 === 2 ? b.s * 0.6 : 0) };
      const walk = [0, 4, 7, 9];
      if (i % 4 === 0) bass(b, c[0] - 12 + walk[i / 4] - (bar % 4 === 3 && i === 12 ? 2 : 0), b.s * 2.6, 0.2, 500);
      if (i === 2 || i === 10 || (i === 14 && bar % 2)) for (const n of c.slice(1)) keys(swung, n, 0.032, 0.22);
      if (i % 2 === 0) b.synth.noise({ d: 0.04, g: i % 4 === 2 ? 0.035 : 0.018, f: 6500, type: 'highpass', t: swung.t, bus: b.bus });
      if (i === 4 || i === 12) b.synth.tone({ f: 1700, d: 0.025, g: 0.045, type: 'square', lp: 3000, t: b.t, bus: b.bus });
      if (i === 0) kick(b, 0.22);
      const tune: Record<number, number>[] = [{ 0: 76, 3: 79, 6: 83 }, { 0: 81, 8: 76 }, { 2: 77, 6: 81, 10: 84 }, { 0: 83, 4: 81, 8: 79 }];
      if (Math.floor(bar / 4) % 2 === 1 && tune[bar % 4][i] !== undefined) lead(swung, tune[bar % 4][i], b.s * 2.5, 0.05, 'triangle');
    },
  },

  // the in-match pieces are very quiet: they must never cover footsteps or vents
  crew1: {
    bpm: 72, title: ['Night shift', 'Nachtschicht'], where: ['In a match, takes turns', 'Im Spiel, im Wechsel'], gain: 2,
    play(b) {
      const { i, bar } = b;
      const root = [38, 38, 34, 36][Math.floor(bar / 2) % 4];
      if (i === 0 && bar % 2 === 0) pad(b, [root, root + 7], b.s * 32, 0.016, 420);
      const scale = [62, 65, 67, 69, 72, 74, 77];
      if (i % 4 === 2 && Math.random() < 0.18) bell(b, scale[Math.floor(Math.random() * scale.length)], 0.026, 1.1, Math.random() * 1.4 - 0.7);
      if (i === 0 && bar % 4 === 3) b.synth.noise({ d: 2.2, a: 1.2, g: 0.012, f: 300, to: 900, q: 2, t: b.t, bus: b.bus, rev: 0.6 });
    },
  },
  crew2: {
    bpm: 66, title: ['Orbit', 'Umlaufbahn'], where: ['In a match, takes turns', 'Im Spiel, im Wechsel'], gain: 2,
    play(b) {
      const { i, bar } = b;
      const c = [[40, 55, 59, 62, 66], [36, 55, 59, 64, 67], [45, 57, 60, 64, 67], [47, 57, 62, 66, 69]][Math.floor(bar / 2) % 4];
      if (i === 0 && bar % 2 === 0) pad(b, [c[0], c[1]], b.s * 32, 0.012, 600);
      // a slow figure that rises over one bar and rests over the next
      if (bar % 2 === 0 && i % 4 === 0) keys(b, c[1 + i / 4] + 12, 0.022, 1.2, (i - 6) / 12);
      if (bar % 4 === 3 && (i === 4 || i === 10)) bell(b, c[i === 4 ? 4 : 2] + 12, 0.018, 1.8, i === 4 ? 0.5 : -0.5);
    },
  },
  crew3: {
    bpm: 80, title: ['Service tunnel', 'Wartungsgang'], where: ['In a match, takes turns', 'Im Spiel, im Wechsel'],
    play(b) {
      const { i, bar } = b;
      const root = [33, 33, 36, 31][Math.floor(bar / 4) % 4];
      if (i % 4 === 0) b.synth.tone({ f: midi(root + (i === 12 ? 7 : 0)), d: b.s * 2.4, a: 0.04, g: 0.07, type: 'sawtooth', lp: 240 + (bar % 8) * 18, t: b.t, bus: b.bus });
      if (i === 0 && bar % 4 === 0) pad(b, [root + 24, root + 31], b.s * 64, 0.006, 900);
      const motif: Record<number, number> = { 6: 81, 10: 84, 13: 76 };
      if (bar % 4 === 2 && motif[i] !== undefined) bell(b, motif[i], 0.016, 0.7, i === 10 ? 0.6 : -0.3);
    },
  },

  // only the saboteur hears this one
  saboteur: {
    bpm: 70, title: ['Shadow play', 'Schattenspiel'], where: ['Playing as saboteur', 'Als Saboteur'],
    play(b) {
      const { i, bar } = b;
      if (i === 0 && bar % 2 === 0) pad(b, [38, 39 + (bar % 8 >= 4 ? 5 : 0), 45], b.s * 32, 0.01, 480);
      if (i === 0) kick(b, 0.15);
      if (i === 3) kick(b, 0.09);
      const motif: Record<number, number> = { 4: 62, 7: 63, 10: 62, 14: 57 };
      if (bar % 4 >= 2 && motif[i] !== undefined) keys(b, motif[i] + (bar % 8 >= 4 ? 5 : 0), 0.035, 0.5, i % 2 ? 0.3 : -0.3);
      if (bar % 8 === 7 && i === 8) b.synth.noise({ d: 1.6, a: 1, g: 0.02, f: 2500, to: 5000, q: 6, t: b.t, bus: b.bus, rev: 1 });
    },
  },

  // hide and seek: held breath, then a chase
  hide: {
    bpm: 84, title: ['Hold your breath', 'Luft anhalten'], where: ['Hide and seek', 'Versteckspiel'],
    play(b) {
      const { i, bar } = b;
      const r = [33, 33, 32, 31][Math.floor(bar / 4) % 4];
      if (i % 4 === 0) b.synth.tone({ f: midi(r), d: b.s * 1.6, g: i === 0 ? 0.11 : 0.06, type: 'triangle', lp: 300, t: b.t, bus: b.bus });
      if (i === 0 && bar % 4 === 0) pad(b, [r + 24, r + 25], b.s * 64, 0.005, 700);
      // a music-box figure that never quite resolves
      const box: Record<number, number>[] = [{ 0: 81, 6: 84, 10: 83 }, { 4: 80 }, { 0: 81, 6: 84, 10: 88 }, { 2: 87, 12: 80 }];
      if (bar % 8 >= 2 && box[bar % 4][i] !== undefined) bell(b, box[bar % 4][i], 0.018, 0.9, i % 4 ? 0.5 : -0.5);
      if (i % 8 === 6) hat(b, 0.012, 0.02);
    },
  },
  // the seeker is near: layer by layer a metal riff takes over, `level` says how near
  chase: {
    bpm: 150, title: ['Run', 'Lauf'], where: ['Hide and seek, the seeker is near', 'Versteckspiel, der Sucher ist nah'],
    play(b) {
      const { i, bar } = b;
      const L = b.level ?? 1;
      const root = 40 + [0, 0, 0, 0, 1, 1, -2, -2][bar % 8];       // E, up to F, down to D
      const g = (n: number, d: number, vol: number, o: Partial<GuitarOpts> = {}) => b.synth.guitar({ n, d, g: vol, t: b.t, bus: b.bus, ...o });
      // always there: a sour drone and a pounding pulse
      if (i === 0 && bar % 2 === 0) for (const f of [41.2, 41.7, 61.7]) b.synth.tone({ f, d: b.s * 28, a: b.s * 4, g: 0.05, type: 'sawtooth', lp: 180 + L * 420, t: b.t, bus: b.bus });
      if (i === 0 || i === 3) kick(b, i ? 0.2 : 0.34);
      if (L >= 0.18 && i % 2 === 0) b.synth.tone({ f: midi(root - 12), d: b.s * 1.6, g: 0.12, type: 'sawtooth', lp: 260 + L * 500, t: b.t, bus: b.bus });
      // the guitar: muted eighths, then a gallop
      if (L >= 0.32) {
        const turn: Record<number, number> = { 10: 1, 12: 6, 14: 5 };       // the flat second and the tritone
        const note = root + (bar % 2 ? turn[i] ?? 0 : 0);
        if (i % 2 === 0) g(note, b.s * 1.4, i % 8 === 0 ? 0.42 : 0.3, { mute: true });
        else if (L >= 0.6) g(root, b.s * 0.8, 0.2, { mute: true });
      }
      if (L >= 0.45) {
        if (i === 4 || i === 12) snare(b, 0.12, 1600);
        if (i === 8 || i === 10) kick(b, 0.24);
        if (i % 2 === 1) hat(b, 0.03);
      }
      // open power chords ring out
      if (L >= 0.7 && (i === 0 || (i === 10 && bar % 2 === 1))) for (const step of [0, 7, 12]) g(root + step + (i === 10 ? 1 : 0), b.s * (i ? 5 : 9), 0.3);
      // right behind you: the lead screams
      if (L >= 0.82) {
        const scream: Record<number, number>[] = [{ 0: 76, 8: 77 }, { 0: 82, 12: 81 }, { 0: 76, 6: 79, 10: 77 }, { 0: 88 }];
        const n = scream[bar % 4][i];
        if (n !== undefined) g(n, b.s * (bar % 4 === 3 ? 14 : 5), 0.26, { bend: 2, vibrato: 45 });
        if (i === 0 && bar % 4 === 0) b.synth.noise({ d: 1.4, g: 0.09, f: 5500, type: 'highpass', t: b.t, bus: b.bus, rev: 0.5 });
      }
      if (L >= 0.55 && bar % 4 === 3 && i === 8) b.synth.noise({ d: b.s * 7, a: b.s * 6, g: 0.06, f: 500, to: 5000, q: 3, t: b.t, bus: b.bus });
    },
  },

  ghost: {
    bpm: 60, title: ['Afterglow', 'Nachhall'], where: ['As a ghost', 'Als Geist'],
    play(b) {
      const { i, bar } = b;
      const c = [[53, 60, 64, 69, 71], [52, 59, 62, 67, 71], [50, 57, 60, 65, 69], [48, 55, 59, 64, 67]][Math.floor(bar / 2) % 4];
      if (i === 0 && bar % 2 === 0) pad(b, c.slice(1, 4), b.s * 32, 0.016, 1500);
      if (i === 0 && bar % 2 === 0) bass(b, c[0] - 12, 3, 0.07, 300);
      const scale = [76, 79, 81, 84, 86, 88];
      if (i % 4 === 0 && Math.random() < 0.3) bell(b, scale[Math.floor(Math.random() * scale.length)], 0.025, 2, Math.random() * 1.6 - 0.8);
    },
  },

  meeting: {
    bpm: 112, title: ['Cross examination', 'Verhör'], where: ['Discussion', 'Besprechung'],
    play(b) {
      const { i, bar } = b;
      const r = [38, 38, 41, 37][bar % 4];
      if (i % 2 === 0) b.synth.tone({ f: midi(r + (i === 6 || i === 14 ? 12 : 0)), d: b.s * 1.4, g: 0.14, type: 'sawtooth', lp: 480, t: b.t, bus: b.bus });
      if (i === 0) pad(b, [r + 12, r + 15, r + 19], b.s * 16, 0.012, 900);
      if (i % 4 === 0) hat(b, 0.03, 0.02);
      if (i === 8) snare(b, 0.05, 1200);
      if (bar % 8 >= 6 && (i === 3 || i === 11)) keys(b, r + 24 + (i === 11 ? 3 : 0), 0.04, 0.2);
    },
  },

  vote: {
    bpm: 112, title: ['The vote', 'Abstimmung'], where: ['Voting', 'Abstimmung'],
    play(b) {
      const { i, bar } = b;
      const r = 38 + Math.floor((bar % 16) / 4);       // creeps upwards
      if (i % 2 === 0) b.synth.tone({ f: i % 4 ? 1500 : 2000, d: 0.02, g: 0.035, type: 'square', lp: 4000, t: b.t, bus: b.bus, pan: i % 4 ? 0.2 : -0.2 });
      if (i === 0) kick(b, 0.34);
      if (i === 3) kick(b, 0.2);
      if (i % 4 === 2) bass(b, r - 12, b.s * 1.5, 0.15, 400);
      if (i === 0 && bar % 2 === 0) pad(b, [r + 12, r + 18, r + 19], b.s * 32, 0.012, 700 + (bar % 16) * 90);
    },
  },

  eject: {
    bpm: 60, title: ['Airlock', 'Schleuse'], where: ['Ejection', 'Rauswurf'],
    play(b) {
      const { i, bar } = b;
      if (i === 0) pad(b, [[50, 53, 57], [46, 50, 53], [43, 46, 50], [45, 49, 52]][bar % 4], b.s * 16, 0.022, 800);
      if (i % 4 === 0) bell(b, [74, 72, 69, 65, 62, 65, 69, 61][(b.step / 4) % 8], 0.035, 1.6);
    },
  },

  reactor: {
    bpm: 132, title: ['Meltdown', 'Kernschmelze'], where: ['Reactor alarm', 'Reaktor-Alarm'],
    play(b) {
      const { i, bar } = b;
      const r = [36, 36, 37, 37][bar % 4];
      if (i % 2 === 0) b.synth.tone({ f: midi(r), d: b.s * 1.5, g: 0.17, type: 'square', lp: 420, t: b.t, bus: b.bus });
      if (i % 4 === 0) kick(b, 0.34);
      if (i % 2 === 1) hat(b, 0.04);
      if (i === 0 || i === 6 || i === 12) b.synth.tone({ f: midi(r + 30), d: b.s * 2, g: 0.05, type: 'sawtooth', lp: 2000, t: b.t, bus: b.bus, rev: 0.3 });
      if (bar % 4 === 3 && i === 8) b.synth.noise({ d: b.s * 7, a: b.s * 6, g: 0.07, f: 600, to: 6000, q: 2, t: b.t, bus: b.bus });
    },
  },

  oxygen: {
    bpm: 120, title: ['Out of air', 'Atemnot'], where: ['Oxygen alarm', 'Sauerstoff-Alarm'],
    play(b) {
      const { i, bar } = b;
      // laboured breathing over a thin two-note pulse
      if (i === 0) b.synth.noise({ d: b.s * 6, a: b.s * 6, g: 0.09, f: 500, to: 1500, q: 1.5, t: b.t, bus: b.bus });
      if (i === 8) b.synth.noise({ d: b.s * 7, a: b.s * 2, g: 0.065, f: 1200, to: 350, q: 1.5, t: b.t, bus: b.bus });
      if (i % 4 === 0) lead(b, [81, 80, 81, 77][i / 4], b.s * 1.6, 0.035, 'triangle');
      if (i === 0 || i === 3) kick(b, 0.26);
      if (i % 2 === 0) bass(b, [33, 33, 32, 32][bar % 4], b.s * 1.2, 0.11, 300);
    },
  },

  lights: {
    bpm: 60, title: ['Blackout', 'Blackout'], where: ['Lights out', 'Licht aus'],
    play(b) {
      const { i, bar } = b;
      if (i === 0 && bar % 2 === 0) {
        for (const f of [55, 55.7, 82.9]) b.synth.tone({ f, d: b.s * 24, a: b.s * 10, g: 0.05, type: 'sawtooth', lp: 260, t: b.t, bus: b.bus });
      }
      if (i === 6 && Math.random() < 0.45) bell(b, 88 + Math.floor(Math.random() * 3) * 5, 0.012, 1.6, Math.random() * 1.8 - 0.9);
      if (i === 0 && bar % 4 === 2) b.synth.noise({ d: 2.6, a: 2.2, g: 0.025, f: 900, to: 200, q: 5, t: b.t, bus: b.bus, rev: 1 });
    },
  },

  victory: {
    bpm: 104, title: ['Flight home', 'Heimflug'], where: ['Victory', 'Sieg'],
    play(b) {
      const { i, bar } = b;
      const c = [[50, 66, 69, 74], [43, 67, 71, 74], [45, 64, 69, 73], [50, 66, 69, 74]][bar % 4];
      if (i === 0) pad(b, c.slice(1), b.s * 16, 0.016, 1800);
      if (i % 4 === 0) bass(b, c[0] - 12 + (i === 8 ? 7 : 0), b.s * 2.5, 0.18);
      if (i % 2 === 0) keys(b, c[1 + ((i / 2) % 3)] + 12, 0.035, 0.25, i % 4 ? 0.3 : -0.3);
      if (i === 0 || i === 8) kick(b, 0.24);
      if (i === 4 || i === 12) snare(b, 0.05);
      const tune: Record<number, number>[] = [{ 0: 78, 4: 81, 8: 86 }, { 0: 83, 6: 81, 8: 79 }, { 0: 81, 4: 76, 8: 81, 12: 85 }, { 0: 86 }];
      if (tune[bar % 4][i] !== undefined) lead(b, tune[bar % 4][i], b.s * 4, 0.055, 'triangle');
    },
  },

  defeat: {
    bpm: 66, title: ['Radio silence', 'Funkstille'], where: ['Defeat', 'Niederlage'],
    play(b) {
      const { i, bar } = b;
      const c = [[47, 59, 62, 66], [43, 59, 62, 67], [40, 59, 64, 67], [42, 58, 61, 66]][bar % 4];
      if (i === 0) pad(b, c.slice(1), b.s * 16, 0.014, 700);
      if (i === 0) bass(b, c[0] - 12, 2, 0.12, 300);
      if (i % 4 === 0) keys(b, c[[1, 2, 3, 2][i / 4]] + 12, 0.035, 1.2);
    },
  },
};

// ------------------------------------------------------------ rooms

/** A sound that runs for as long as you are in the room. */
export type Layer =
  | { noise: BiquadFilterType; f: number; q?: number; g: number; wobble?: [rate: number, depth: number] }
  | { hum: number; wave?: OscillatorType; lp?: number; g: number; wobble?: [rate: number, depth: number] };

export interface Place {
  title: [en: string, de: string];
  bed: Layer[];
  /** occasional detail: seconds between occurrences, and what happens */
  every?: [number, number];
  shot?(synth: Synth, t: number, bus: AudioNode): void;
}

const r = (a: number, b: number) => a + Math.random() * (b - a);

export const PLACES: Record<string, Place> = {
  hall: { title: ['Corridor', 'Flur'], bed: [{ noise: 'lowpass', f: 220, g: 0.09 }, { hum: 58, g: 0.012 }] },
  atrium: {
    title: ['Atrium', 'Atrium'], bed: [{ noise: 'lowpass', f: 600, g: 0.05 }], every: [14, 28],
    shot(s, t, bus) { [79, 74].forEach((n, k) => s.tone({ f: midi(n), d: 1.1, g: 0.03, t: t + k * 0.35, bus, rev: 1 })); },
  },
  medbay: {
    title: ['Medbay', 'Krankenstation'], bed: [{ hum: 118, g: 0.012 }, { noise: 'highpass', f: 5000, g: 0.006 }], every: [1.15, 1.15],
    shot(s, t, bus) { s.tone({ f: 988, d: 0.09, g: 0.03, t, bus, rev: 0.4, pan: 0.4 }); },
  },
  engine: {
    title: ['Engine bay', 'Maschinenraum'], bed: [{ noise: 'lowpass', f: 180, g: 0.3, wobble: [7.5, 0.35] }, { hum: 46, wave: 'sawtooth', lp: 190, g: 0.06 }], every: [5, 9],
    shot(s, t, bus) { s.noise({ d: 0.7, a: 0.08, g: 0.05, f: 4200, type: 'highpass', t, bus, rev: 0.4, pan: r(-0.6, 0.6) }); },
  },
  reactor: {
    title: ['Reactor', 'Reaktor'], bed: [{ hum: 55, g: 0.07, wobble: [0.7, 0.45] }, { hum: 82.7, g: 0.035, wobble: [1.1, 0.4] }, { noise: 'bandpass', f: 2300, q: 9, g: 0.02, wobble: [0.3, 0.6] }], every: [4, 8],
    shot(s, t, bus) { s.tone({ f: 220, to: 660, d: 1.4, a: 0.5, g: 0.02, type: 'triangle', t, bus, rev: 0.9 }); },
  },
  workshop: {
    title: ['Workshop', 'Werkstatt'], bed: [{ noise: 'lowpass', f: 800, g: 0.035 }], every: [3, 9],
    shot(s, t, bus) {
      const pan = r(-0.8, 0.8);
      if (Math.random() < 0.5) for (let k = 0; k < 2; k++) s.tone({ f: r(1900, 2300), d: 0.25, g: 0.025, type: 'square', lp: 5000, t: t + k * 0.28, bus, rev: 0.7, pan });
      else s.tone({ f: 240, to: 520, d: 0.5, a: 0.12, g: 0.022, type: 'sawtooth', lp: 1600, t, bus, rev: 0.3, pan });
    },
  },
  security: {
    title: ['Security', 'Sicherheit'], bed: [{ hum: 62, g: 0.02 }, { noise: 'highpass', f: 7000, g: 0.008 }], every: [4, 10],
    shot(s, t, bus) { for (let k = 0; k < 2; k++) s.tone({ f: 1320, d: 0.05, g: 0.022, type: 'square', lp: 3000, t: t + k * 0.11, bus, pan: r(-0.6, 0.6) }); },
  },
  power: {
    title: ['Power room', 'Stromzentrale'], bed: [{ hum: 100, wave: 'square', lp: 520, g: 0.022 }, { hum: 50, g: 0.05 }], every: [3, 7],
    shot(s, t, bus) { const pan = r(-0.7, 0.7); for (let k = 0; k < 4; k++) s.noise({ d: 0.015, g: r(0.02, 0.07), f: r(3000, 7000), type: 'highpass', t: t + k * r(0.02, 0.06), bus, pan }); },
  },
  cargo: {
    title: ['Cargo hold', 'Frachtraum'], bed: [{ noise: 'lowpass', f: 300, g: 0.12, wobble: [0.12, 0.3] }], every: [5, 12],
    shot(s, t, bus) {
      const pan = r(-0.8, 0.8);
      if (Math.random() < 0.6) s.tone({ f: r(190, 230), to: 140, d: 1.3, a: 0.4, g: 0.025, type: 'sawtooth', lp: 700, t, bus, rev: 0.9, pan });
      else for (let k = 0; k < 3; k++) s.tone({ f: r(2600, 3400), d: 0.09, g: 0.012, t: t + k * r(0.07, 0.13), bus, rev: 0.9, pan });
    },
  },
  lab: {
    title: ['Lab', 'Labor'], bed: [{ noise: 'bandpass', f: 900, q: 4, g: 0.02 }, { hum: 175, g: 0.006 }], every: [0.7, 2.6],
    shot(s, t, bus) { const pan = r(-0.6, 0.6); for (let k = 0; k < 3; k++) { const f = r(280, 520); s.tone({ f, to: f * 2.4, d: 0.05, g: 0.028, t: t + k * r(0.05, 0.12), bus, pan }); } },
  },
  garden: {
    title: ['Hydroponics', 'Gewächshaus'], bed: [{ noise: 'bandpass', f: 3600, q: 0.8, g: 0.022, wobble: [0.22, 0.6] }, { noise: 'lowpass', f: 400, g: 0.03 }], every: [1.2, 3.8],
    shot(s, t, bus) {
      const pan = r(-0.9, 0.9);
      if (Math.random() < 0.45) { const f = r(2600, 3800); for (let k = 0; k < 3; k++) s.tone({ f, to: f * r(1.15, 1.4), d: 0.06, g: 0.018, t: t + k * 0.1, bus, rev: 0.7, pan }); }
      else s.tone({ f: r(800, 1100), to: r(1500, 1900), d: 0.07, g: 0.03, t, bus, rev: 0.6, pan });
    },
  },
  oxygen: {
    title: ['Life support', 'Lebenserhaltung'], bed: [{ noise: 'bandpass', f: 620, q: 0.7, g: 0.11, wobble: [0.25, 0.55] }, { hum: 92, g: 0.02 }],
  },
  observatory: {
    title: ['Observatory', 'Observatorium'], bed: [{ hum: 660, g: 0.004, wobble: [0.13, 0.9] }, { hum: 991, g: 0.003, wobble: [0.09, 0.9] }, { noise: 'lowpass', f: 250, g: 0.04 }], every: [2.5, 7],
    shot(s, t, bus) { s.tone({ f: midi([88, 91, 95, 98][Math.floor(Math.random() * 4)]), d: 1.4, g: 0.012, t, bus, rev: 1, pan: r(-0.9, 0.9) }); },
  },
  bridge: {
    title: ['Bridge', 'Brücke'], bed: [{ hum: 72, g: 0.028 }, { noise: 'lowpass', f: 450, g: 0.04 }], every: [5.5, 6.5],
    shot(s, t, bus) { s.tone({ f: 1245, d: 1.3, g: 0.028, t, bus, rev: 1 }); },
  },
  quarters: {
    title: ['Quarters', 'Quartiere'], bed: [{ noise: 'lowpass', f: 380, g: 0.045 }], every: [1, 1],
    shot(s, t, bus) { s.tone({ f: 3100, d: 0.012, g: 0.012, type: 'square', lp: 6000, t, bus, pan: -0.5 }); },
  },
  comms: {
    title: ['Comms', 'Funkraum'], bed: [{ noise: 'bandpass', f: 1800, q: 2.5, g: 0.018, wobble: [3.1, 0.7] }, { hum: 130, g: 0.008 }], every: [2.5, 7],
    shot(s, t, bus) {
      const pan = r(-0.7, 0.7), f = r(850, 1500);
      let at = t;
      for (let k = 0; k < 6; k++) { const d = Math.random() < 0.4 ? 0.11 : 0.04; s.tone({ f, d, g: 0.016, type: 'square', lp: 2600, t: at, bus, pan }); at += d + 0.06; }
    },
  },
};
