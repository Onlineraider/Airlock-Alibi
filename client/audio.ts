// All music and sound effects are synthesised with WebAudio: nothing to download,
// works offline, no licensing questions.
import { prefs } from './prefs';
import { CREW_PIECES, PIECES, PLACES, midi, type GuitarOpts, type NoiseOpts, type Synth, type ToneOpts, type TrackId } from './music';
import type { RoleId } from '../shared/roles';

/** 'game' stands for whichever of the crew pieces is currently on. */
export type Track = 'none' | 'game' | TrackId;

/** A crew piece plays for this long before the next one takes over. */
const PIECE_SECONDS = 95;

export class AudioEngine implements Synth {
  private ctx: BaseAudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private sfxBus!: GainNode;
  private reverb!: ConvolverNode;
  private noiseBuf!: AudioBuffer;
  private track: Track = 'none';
  private trackGain: GainNode | null = null;
  private nextNote = 0;
  private step = 0;
  private playing: TrackId | null = null;
  private piece = Math.floor(Math.random() * CREW_PIECES.length);
  private pieceSince = 0;
  private ambBus!: GainNode;
  private room: string | null = null;
  private bed: { gain: GainNode; sources: AudioScheduledSourceNode[]; next: number } | null = null;
  private jingle = 0;
  private live = false;
  private alarmTimer = 0;
  // the chase: how near the seeker is, and whether it is the last stretch
  private dread = 1;
  private frantic = false;
  private strings = new Map<number, AudioBuffer>();
  private amps = new WeakMap<AudioNode, AudioNode>();

  /** Must run inside a user gesture. */
  unlock() {
    if (this.ctx) {
      if (this.live && this.ctx.state === 'suspended') void (this.ctx as AudioContext).resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.live = true;
    this.build(ctx);
    window.setInterval(() => this.schedule(), 60);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void ctx.suspend();
      else void ctx.resume();
    });
    const want = this.track, room = this.room;
    this.track = 'none';
    this.room = null;
    this.setTrack(want);
    this.setRoom(room);
  }

  private build(ctx: BaseAudioContext) {
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 5;
    comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(comp);
    this.musicBus = ctx.createGain();
    this.sfxBus = ctx.createGain();
    this.ambBus = ctx.createGain();
    this.musicBus.connect(this.master);
    this.sfxBus.connect(this.master);
    this.ambBus.connect(this.master);
    this.reverb = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 2.2);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    this.reverb.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    this.reverb.connect(wet);
    wet.connect(this.master);
    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const n = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
    this.applyVolume();
  }

  /** Renders a piece or a room to samples, for checking levels without speakers. */
  static async render(what: { track: TrackId; level?: number } | { room: string }, seconds: number): Promise<AudioBuffer> {
    const ctx = new OfflineAudioContext(2, Math.floor(44100 * seconds), 44100);
    const a = new AudioEngine();
    a.build(ctx);
    if ('track' in what) {
      a.dread = what.level ?? 1;   // the chase piece grows with danger
      a.setTrack(what.track);
      const p = PIECES[what.track], step = 60 / p.bpm / 4;
      for (let k = 0; k * step < seconds; k++) a.playStep(p, k, 0.05 + k * step, step);
    } else {
      a.setRoom(what.room);
      const place = PLACES[what.room];
      if (place.shot && place.every) for (let t = 0.6; t < seconds; t += (place.every[0] + place.every[1]) / 2) place.shot(a, t, a.bed!.gain);
    }
    return ctx.startRendering();
  }

  applyVolume() {
    if (!this.ctx) return;
    this.musicBus.gain.setTargetAtTime(prefs.music * prefs.music * 1.8, this.ctx.currentTime, 0.05);
    this.sfxBus.gain.setTargetAtTime(prefs.sfx * prefs.sfx * 1.1, this.ctx.currentTime, 0.05);
    this.ambBus.gain.setTargetAtTime(prefs.ambience * prefs.ambience * 1.3, this.ctx.currentTime, 0.05);
  }

  tone(o: ToneOpts) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = o.t ?? ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(o.f, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t + o.d);
    const g = ctx.createGain();
    const a = o.a ?? 0.005;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.g ?? 0.2, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + o.d);
    let node: AudioNode = osc;
    if (o.lp) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.lp;
      node.connect(f);
      node = f;
    }
    node.connect(g);
    this.route(g, o.bus, o.rev, o.pan);
    osc.start(t);
    osc.stop(t + a + o.d + 0.05);
  }

  noise(o: NoiseOpts) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = o.t ?? ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = o.type ?? 'bandpass';
    f.frequency.setValueAtTime(o.f ?? 1000, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + o.d);
    f.Q.value = o.q ?? 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.g ?? 0.2, t + (o.a ?? 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t + (o.a ?? 0.004) + o.d);
    src.connect(f);
    f.connect(g);
    this.route(g, o.bus, o.rev, o.pan);
    src.start(t, Math.random() * 0.5);
    src.stop(t + o.d + (o.a ?? 0.004) + 0.05);
  }

  private route(node: AudioNode, bus?: AudioNode, rev?: number, pan?: number) {
    const ctx = this.ctx!;
    let out: AudioNode = node;
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(p);
      out = p;
    }
    out.connect(bus ?? this.sfxBus);
    if (rev) {
      const s = ctx.createGain();
      // reverb bypasses the buses, so it has to follow the volume itself
      s.gain.value = rev * (!bus ? prefs.sfx : bus === this.bed?.gain ? prefs.ambience : prefs.music * 1.6);
      out.connect(s);
      s.connect(this.reverb);
    }
  }

  // ------------------------------------------------------------ guitar

  /** A plucked string, computed once per note (Karplus-Strong). */
  private pluck(n: number): AudioBuffer {
    let buf = this.strings.get(n);
    if (buf) return buf;
    const ctx = this.ctx!, rate = ctx.sampleRate;
    const period = Math.max(2, Math.round(rate / midi(n)));
    buf = ctx.createBuffer(1, Math.floor(rate * 1.6), rate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < period; i++) d[i] = Math.random() * 2 - 1;
    for (let i = period; i < d.length; i++) d[i] = (d[i - period] + d[i - period + 1]) * 0.4985;
    this.strings.set(n, buf);
    return buf;
  }

  /** Overdrive and speaker cabinet in front of a bus. Chords through one amp growl. */
  private amp(bus: AudioNode): AudioNode {
    let input = this.amps.get(bus);
    if (input) return input;
    const ctx = this.ctx!;
    const drive = ctx.createGain();
    drive.gain.value = 5;
    const clip = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(((i / (curve.length - 1)) * 2 - 1) * 3.2);
    clip.curve = curve;
    clip.oversample = '2x';
    const filter = (type: BiquadFilterType, f: number, q = 0.8, gain = 0) => {
      const node = ctx.createBiquadFilter();
      node.type = type; node.frequency.value = f; node.Q.value = q; node.gain.value = gain;
      return node;
    };
    const out = ctx.createGain();
    out.gain.value = 0.2;
    drive.connect(clip).connect(filter('highpass', 85)).connect(filter('peaking', 750, 0.9, 4)).connect(filter('lowpass', 3600)).connect(out);
    out.connect(bus);
    this.amps.set(bus, (input = drive));
    return input;
  }

  guitar(o: GuitarOpts) {
    const ctx = this.ctx;
    if (!ctx) return;
    const src = ctx.createBufferSource();
    src.buffer = this.pluck(o.n);
    if (o.bend) {
      src.playbackRate.setValueAtTime(Math.pow(2, -o.bend / 12), o.t);
      src.playbackRate.exponentialRampToValueAtTime(1, o.t + Math.min(0.22, o.d * 0.5));
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(o.g, o.t);
    g.gain.setTargetAtTime(0.0001, o.t + o.d, o.mute ? 0.015 : 0.09);
    const end = o.t + o.d + (o.mute ? 0.12 : 0.6);
    if (o.vibrato && src.detune) {
      const lfo = ctx.createOscillator(), depth = ctx.createGain();
      lfo.frequency.value = 5.5;
      depth.gain.value = o.vibrato;
      lfo.connect(depth).connect(src.detune);
      lfo.start(o.t + 0.2);
      lfo.stop(end);
    }
    src.connect(g);
    g.connect(this.amp(o.bus));
    src.start(o.t);
    src.stop(end);
  }

  // ------------------------------------------------------------ chase

  /** How loud the chase is at a given nearness. */
  private chaseGain(level: number) { return 0.24 + level * level * 0.82; }

  /** Nearness of the seeker, 0..1. The chase piece grows louder and fuller with it. */
  setDread(level: number, frantic: boolean) {
    this.frantic = frantic;
    const next = Math.max(0, Math.min(1, level));
    if (Math.abs(next - this.dread) < 0.01) return;
    this.dread = next;
    if (this.ctx && this.playing === 'chase') this.trackGain?.gain.setTargetAtTime(this.chaseGain(next), this.ctx.currentTime, 0.2);
  }

  // ------------------------------------------------------------ music

  setTrack(track: Track) {
    clearTimeout(this.jingle);
    if (track === this.track) return;
    // every return to the match brings the next crew piece
    if (track === 'game' && (this.track === 'vote' || this.track === 'meeting' || this.track === 'eject')) this.piece++;
    this.track = track;
    this.play(track === 'none' ? null : track === 'game' ? CREW_PIECES[this.piece % CREW_PIECES.length] : track);
  }

  private play(id: TrackId | null) {
    const ctx = this.ctx;
    if (!ctx) return;
    const old = this.trackGain;
    if (old) {
      old.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.35);
      window.setTimeout(() => old.disconnect(), 2000);
    }
    this.trackGain = null;
    this.playing = id;
    if (!id) return;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.setTargetAtTime(id === 'chase' ? this.chaseGain(this.dread) : PIECES[id].gain ?? 1, ctx.currentTime, id === 'chase' ? 0.12 : 0.4);
    g.connect(this.musicBus);
    this.trackGain = g;
    this.nextNote = ctx.currentTime + 0.1;
    this.pieceSince = ctx.currentTime;
    this.step = 0;
  }

  private schedule() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    this.scheduleRoom(ctx.currentTime);
    if (!this.trackGain || !this.playing) return;
    if (this.track === 'game' && ctx.currentTime - this.pieceSince > PIECE_SECONDS) this.play(CREW_PIECES[++this.piece % CREW_PIECES.length]);
    const piece = PIECES[this.playing!];
    const sixteenth = 60 / (piece.bpm * (this.playing === 'chase' && this.frantic ? 1.14 : 1)) / 4;
    if (this.nextNote < ctx.currentTime - 0.3) this.nextNote = ctx.currentTime + 0.05;
    while (this.nextNote < ctx.currentTime + 0.25) {
      this.playStep(piece, this.step, this.nextNote, sixteenth);
      this.nextNote += sixteenth;
      this.step++;
    }
  }

  private playStep(piece: (typeof PIECES)[TrackId], step: number, t: number, s: number) {
    piece.play({ synth: this, bus: this.trackGain!, step, i: step % 16, bar: Math.floor(step / 16), t, s, level: this.dread });
  }

  // ------------------------------------------------------------ rooms

  /** The continuous sound of where you are; null for silence. */
  setRoom(room: string | null) {
    if (room === this.room) return;
    this.room = room;
    const ctx = this.ctx;
    if (!ctx) return;
    const old = this.bed;
    if (old) {
      old.gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.3);
      for (const src of old.sources) src.stop(ctx.currentTime + 1.6);
      window.setTimeout(() => old.gain.disconnect(), 2000);
    }
    this.bed = null;
    const place = room === null ? undefined : PLACES[room];
    if (!place) return;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.setTargetAtTime(1, ctx.currentTime, 0.35);
    gain.connect(this.ambBus);
    const sources: AudioScheduledSourceNode[] = [];
    for (const layer of place.bed) {
      let src: AudioScheduledSourceNode;
      const filter = ctx.createBiquadFilter();
      if ('noise' in layer) {
        const n = ctx.createBufferSource();
        n.buffer = this.noiseBuf;
        n.loop = true;
        src = n;
        filter.type = layer.noise;
        filter.frequency.value = layer.f;
        filter.Q.value = layer.q ?? 0.7;
      } else {
        const o = ctx.createOscillator();
        o.type = layer.wave ?? 'sine';
        o.frequency.value = layer.hum;
        src = o;
        filter.type = 'lowpass';
        filter.frequency.value = layer.lp ?? 8000;
      }
      const level = ctx.createGain();
      level.gain.value = layer.g;
      src.connect(filter);
      filter.connect(level);
      level.connect(gain);
      src.start();
      sources.push(src);
      if (layer.wobble) {
        const lfo = ctx.createOscillator(), depth = ctx.createGain();
        lfo.frequency.value = layer.wobble[0];
        depth.gain.value = layer.g * layer.wobble[1];
        lfo.connect(depth);
        depth.connect(level.gain);
        lfo.start();
        sources.push(lfo);
      }
    }
    this.bed = { gain, sources, next: ctx.currentTime + 0.8 };
  }

  private scheduleRoom(now: number) {
    const bed = this.bed, place = this.room === null ? undefined : PLACES[this.room];
    if (!bed || !place?.shot || !place.every || now < bed.next - 0.1) return;
    place.shot(this, Math.max(now, bed.next), bed.gain);
    bed.next = Math.max(now, bed.next) + place.every[0] + Math.random() * (place.every[1] - place.every[0]);
  }

  // ------------------------------------------------------------ effects

  private now() { return this.ctx?.currentTime ?? 0; }

  click() { this.tone({ f: 620, to: 930, d: 0.06, g: 0.12, type: 'triangle' }); }
  hover() { this.tone({ f: 1250, d: 0.025, g: 0.035 }); }
  wrong() { const t = this.now(); this.tone({ f: 170, d: 0.14, g: 0.2, type: 'square', lp: 900, t }); this.tone({ f: 130, d: 0.2, g: 0.2, type: 'square', lp: 900, t: t + 0.13 }); }
  good() { const t = this.now(); this.tone({ f: midi(76), d: 0.09, g: 0.16, type: 'triangle', t }); this.tone({ f: midi(83), d: 0.18, g: 0.16, type: 'triangle', t: t + 0.08, rev: 0.4 }); }
  blip(n: number) { this.tone({ f: midi(64 + n * 3), d: 0.1, g: 0.14, type: 'square', lp: 2500, rev: 0.2 }); }
  zap() { this.tone({ f: 1800, to: 500, d: 0.1, g: 0.09, type: 'sawtooth', lp: 3500 }); this.noise({ d: 0.06, g: 0.08, f: 4000, type: 'highpass' }); }
  pop() { this.tone({ f: 300, to: 900, d: 0.07, g: 0.18 }); }
  splash(k = 1) { this.noise({ d: 0.09, g: 0.07 * k, f: 1400 + Math.random() * 900, q: 3 }); }
  laser() { this.tone({ f: 1500, to: 200, d: 0.14, g: 0.09, type: 'square', lp: 3000 }); }
  boom() { this.noise({ d: 0.35, g: 0.3, f: 700, to: 80, type: 'lowpass', rev: 0.4 }); }

  footstep(vol: number, pan: number, metal: boolean) {
    if (vol < 0.02) return;
    this.noise({ d: metal ? 0.05 : 0.04, g: 0.11 * vol, f: (metal ? 1500 : 650) * (0.85 + Math.random() * 0.3), q: metal ? 5 : 1.4, pan });
    this.tone({ f: 95 + Math.random() * 20, to: 60, d: 0.05, g: 0.08 * vol, pan });
  }

  taskDone() {
    const t = this.now();
    [72, 76, 79, 84].forEach((n, k) => this.tone({ f: midi(n), d: 0.22, g: 0.16, type: 'triangle', t: t + k * 0.075, rev: 0.6 }));
  }

  kill(pan = 0) {
    const t = this.now();
    this.noise({ d: 0.12, g: 0.4, f: 3500, type: 'highpass', t, pan });
    this.tone({ f: 2400, to: 90, d: 0.28, g: 0.25, type: 'sawtooth', t, pan });
    this.tone({ f: 130, to: 32, d: 0.5, g: 0.55, t: t + 0.08, pan, rev: 0.3 });
    this.noise({ d: 0.3, g: 0.18, f: 260, type: 'lowpass', t: t + 0.12, pan });
  }

  vent(pan = 0, vol = 1) {
    const t = this.now();
    for (let k = 0; k < 3; k++) this.tone({ f: 310 + k * 130 + Math.random() * 40, d: 0.09, g: 0.12 * vol, type: 'square', lp: 1800, t: t + k * 0.05, pan, rev: 0.5 });
    this.noise({ d: 0.3, g: 0.14 * vol, f: 900, to: 250, t: t + 0.05, pan });
  }

  door(vol = 1) {
    this.noise({ d: 0.22, g: 0.3 * vol, f: 500, to: 90, type: 'lowpass', rev: 0.4 });
    this.tone({ f: 90, to: 45, d: 0.25, g: 0.35 * vol });
  }

  report() {
    const t = this.now();
    for (let k = 0; k < 3; k++) {
      this.tone({ f: 520, to: 880, d: 0.2, g: 0.2, type: 'sawtooth', lp: 2600, t: t + k * 0.26, rev: 0.5 });
      this.tone({ f: 261, to: 440, d: 0.2, g: 0.2, type: 'square', lp: 1400, t: t + k * 0.26 });
    }
    this.tone({ f: 80, to: 35, d: 0.9, g: 0.5, t });
  }

  button() {
    const t = this.now();
    this.noise({ d: 0.08, g: 0.3, f: 900, t });
    for (let k = 0; k < 4; k++) this.tone({ f: k % 2 ? 392 : 587, d: 0.16, g: 0.2, type: 'square', lp: 2200, t: t + 0.08 + k * 0.17, rev: 0.6 });
  }

  alarmPulse(dt: number, critical: boolean) {
    this.alarmTimer -= dt;
    if (this.alarmTimer > 0) return;
    this.alarmTimer = critical ? 1.05 : 2.6;
    const t = this.now();
    this.tone({ f: 660, to: 440, d: 0.42, g: critical ? 0.13 : 0.07, type: 'sawtooth', lp: 1500, t, rev: 0.5 });
  }

  sabotage() {
    const t = this.now();
    this.tone({ f: 420, to: 40, d: 0.8, g: 0.3, type: 'sawtooth', lp: 1500, t, rev: 0.4 });
    this.noise({ d: 0.5, g: 0.16, f: 2500, to: 100, t });
  }

  fixed() {
    const t = this.now();
    [60, 67, 72, 76].forEach((n, k) => this.tone({ f: midi(n), d: 0.45, g: 0.1, type: 'triangle', t: t + k * 0.06, rev: 0.7 }));
  }

  /** Two soft thumps; level 1 (far) to 3 (right behind you). */
  heartbeat(level: number) {
    const t = this.now();
    for (const [at, g] of [[0, 0.3], [0.17, 0.2]]) this.tone({ f: 82, to: 44, d: 0.13, g: g * (0.5 + level * 0.3), t: t + at });
  }

  // special roles

  /** Somebody used a role's button; `near` fades it with distance. */
  ability(role: RoleId, near = 1) {
    const t = this.now(), g = near;
    if (role === 'shifter') for (let k = 0; k < 5; k++) this.tone({ f: midi(62 + k * 4), to: midi(58 + k * 5), d: 0.12, g: 0.09 * g, type: 'square', lp: 2200, t: t + k * 0.05, rev: 0.6 });
    else if (role === 'phantom') this.noise({ d: 0.8, a: 0.3, g: 0.14 * g, f: 2600, to: 300, q: 3, t, rev: 0.9 });
    else if (role === 'cleaner') for (let k = 0; k < 6; k++) this.tone({ f: midi(84 + ((k * 5) % 12)), d: 0.08, g: 0.06 * g, t: t + k * 0.05, rev: 0.7 });
    else if (role === 'camo') { this.noise({ d: 0.9, a: 0.1, g: 0.16 * g, f: 1200, q: 0.6, t }); this.tone({ f: 500, to: 90, d: 0.7, g: 0.12 * g, type: 'sawtooth', lp: 900, t }); }
    else if (role === 'bomber') for (let k = 0; k < 3; k++) this.tone({ f: 1480, d: 0.07, g: 0.12 * g, type: 'square', lp: 3000, t: t + k * 0.14 });
    else if (role === 'vampire') { this.tone({ f: 220, to: 70, d: 0.4, g: 0.2 * g, type: 'sawtooth', lp: 700, t }); this.noise({ d: 0.12, g: 0.12 * g, f: 2800, t }); }
    else if (role === 'sheriff') { this.kill(); }
    else if (role === 'sprinter') this.noise({ d: 0.4, a: 0.08, g: 0.16 * g, f: 400, to: 3200, q: 2, t });
    else if (role === 'medic' || role === 'angel' || role === 'survivor') [72, 79, 84].forEach((n, k) => this.tone({ f: midi(n), d: 0.5, g: 0.09 * g, type: 'triangle', t: t + k * 0.07, rev: 0.8 }));
    else [67, 74].forEach((n, k) => this.tone({ f: midi(n), d: 0.14, g: 0.1 * g, type: 'triangle', t: t + k * 0.08, rev: 0.4 }));
  }

  /** The sounds of the hide and seek roles. */
  trick(kind: 'crate' | 'burst' | 'decoy' | 'flash' | 'noise' | 'saved' | 'haunt' | 'trap' | 'snap' | 'sonarWarn' | 'sonar' | 'stalk' | 'appear' | 'sniff' | 'fooled', near = 1) {
    const t = this.now(), g = near;
    switch (kind) {
      case 'crate': this.noise({ d: 0.12, g: 0.22 * g, f: 420, q: 2, t }); this.tone({ f: 170, to: 90, d: 0.12, g: 0.2 * g, type: 'square', lp: 700, t: t + 0.05 }); break;
      case 'burst': this.noise({ d: 0.28, g: 0.3 * g, f: 1100, to: 200, t, rev: 0.4 }); break;
      case 'decoy': [79, 74, 83].forEach((n, k) => this.tone({ f: midi(n), d: 0.12, g: 0.08 * g, type: 'triangle', t: t + k * 0.04, rev: 0.7 })); break;
      case 'flash': this.noise({ d: 0.5, g: 0.34 * g, f: 6000, to: 1500, type: 'highpass', t, rev: 0.6 }); this.tone({ f: 2600, to: 3400, d: 0.6, g: 0.07 * g, t, rev: 0.8 }); break;
      case 'noise': this.noise({ d: 0.09, g: 0.28 * g, f: 320, q: 2, t }); this.noise({ d: 0.09, g: 0.22 * g, f: 280, q: 2, t: t + 0.17, rev: 0.5 }); break;
      case 'saved': [67, 74, 81, 86].forEach((n, k) => this.tone({ f: midi(n), d: 0.2, g: 0.11 * g, type: 'square', lp: 2400, t: t + k * 0.05, rev: 0.5 })); break;
      case 'haunt': this.tone({ f: 330, to: 140, d: 1.1, a: 0.25, g: 0.13 * g, t, rev: 1 }); this.tone({ f: 341, to: 150, d: 1.1, a: 0.25, g: 0.11 * g, type: 'triangle', t, rev: 1 }); break;
      case 'trap': this.tone({ f: 900, to: 500, d: 0.06, g: 0.12 * g, type: 'square', lp: 2500, t }); break;
      case 'snap': this.noise({ d: 0.07, g: 0.4 * g, f: 2800, type: 'highpass', t }); this.tone({ f: 620, to: 210, d: 0.22, g: 0.24 * g, type: 'square', lp: 1800, t, rev: 0.4 }); break;
      case 'sonarWarn': this.tone({ f: 300, to: 1100, d: 1.4, a: 0.1, g: 0.09 * g, t, rev: 0.6 }); break;
      case 'sonar': for (let k = 0; k < 3; k++) this.tone({ f: 1320, d: 0.25, g: 0.14 * g / (k + 1), t: t + k * 0.22, rev: 0.9 }); break;
      case 'stalk': this.noise({ d: 0.9, a: 0.4, g: 0.12 * g, f: 1800, to: 200, q: 3, t, rev: 0.9 }); break;
      case 'appear': this.noise({ d: 0.35, a: 0.05, g: 0.2 * g, f: 300, to: 2200, q: 3, t, rev: 0.6 }); break;
      case 'sniff': for (let k = 0; k < 3; k++) this.noise({ d: 0.1, a: 0.04, g: 0.16 * g, f: 1700, to: 2600, q: 2, t: t + k * 0.16 }); break;
      case 'fooled': this.tone({ f: 260, to: 120, d: 0.45, g: 0.18 * g, type: 'sawtooth', lp: 900, t }); break;
    }
  }

  intel() { const t = this.now(); [81, 88, 93].forEach((n, k) => this.tone({ f: midi(n), d: 0.3, g: 0.08, t: t + k * 0.09, rev: 0.8 })); }

  shield() { const t = this.now(); this.tone({ f: 900, to: 1900, d: 0.3, g: 0.14, type: 'triangle', t, rev: 0.7 }); this.noise({ d: 0.25, g: 0.14, f: 5000, type: 'highpass', t }); }

  heartbreak() { const t = this.now(); [76, 72, 69].forEach((n, k) => this.tone({ f: midi(n), d: 0.5, g: 0.1, type: 'triangle', t: t + k * 0.18, rev: 0.9 })); }

  bomb(near = 1) {
    const t = this.now();
    this.noise({ d: 1.1, g: 0.6 * near, f: 900, to: 60, type: 'lowpass', t, rev: 0.6 });
    this.tone({ f: 120, to: 28, d: 0.9, g: 0.6 * near, t });
    this.noise({ d: 0.12, g: 0.3 * near, f: 3000, type: 'highpass', t });
  }

  siren() { const t = this.now(); for (let k = 0; k < 3; k++) this.tone({ f: 500, to: 950, d: 0.45, g: 0.13, type: 'sawtooth', lp: 2200, t: t + k * 0.5, rev: 0.6 }); }

  /** The clock jumps forward. */
  timeCut() { const t = this.now(); this.tone({ f: midi(91), d: 0.08, g: 0.07, type: 'triangle', t }); this.tone({ f: midi(86), d: 0.14, g: 0.07, type: 'triangle', t: t + 0.07, rev: 0.4 }); }

  voteCast() { this.tone({ f: 240, to: 160, d: 0.09, g: 0.22, type: 'triangle' }); this.noise({ d: 0.04, g: 0.1, f: 2200 }); }
  tick(high = false) { this.tone({ f: high ? 1400 : 950, d: 0.035, g: 0.11, type: 'square', lp: 3000 }); }

  /** A short gibberish "voice", pitched per speaker. */
  babble(colorIndex: number, text: string) {
    if (!prefs.voices || !this.ctx) return;
    const base = 52 + ((colorIndex * 5) % 17);
    const n = Math.min(7, 2 + Math.floor(text.length / 9));
    const t = this.now();
    for (let k = 0; k < n; k++) {
      const note = base + [0, 3, 5, 7, 10][(text.charCodeAt(k % text.length) + k) % 5];
      this.tone({ f: midi(note), to: midi(note + (k % 2 ? 2 : -2)), d: 0.05, a: 0.012, g: 0.07, type: colorIndex % 3 === 0 ? 'square' : colorIndex % 3 === 1 ? 'sawtooth' : 'triangle', lp: 1400 + colorIndex * 90, t: t + k * 0.072 });
    }
  }

  airlock() {
    const t = this.now();
    this.tone({ f: 70, to: 40, d: 0.5, g: 0.45, t });
    this.noise({ d: 2.2, a: 0.25, g: 0.28, f: 2400, to: 160, q: 0.7, t: t + 0.15, rev: 0.5 });
    this.tone({ f: 400, to: 90, d: 2.4, a: 0.3, g: 0.07, type: 'triangle', t: t + 0.4, rev: 1 });
  }

  reveal(imp: boolean) {
    const t = this.now();
    const notes = imp ? [38, 44, 50, 56] : [50, 57, 62, 66];
    notes.forEach((n, k) => this.tone({ f: midi(n), d: 1.8 - k * 0.15, a: 0.08, g: 0.13, type: 'sawtooth', lp: imp ? 800 : 2200, t: t + k * 0.16, rev: 0.8 }));
    this.tone({ f: imp ? 55 : 73, d: 2, g: 0.4, t });
  }

  stinger(win: boolean) {
    this.setTrack('none');
    this.setRoom(null);
    // the closing theme follows once the fanfare has had its say
    this.jingle = window.setTimeout(() => this.setTrack(win ? 'victory' : 'defeat'), 3600);
    const t = this.now() + 0.1;
    const seq: [number, number, number][] = win
      ? [[62, 0, 0.18], [66, 0.16, 0.18], [69, 0.32, 0.18], [74, 0.5, 0.5], [73, 1.0, 0.18], [74, 1.16, 1.4]]
      : [[62, 0, 0.45], [58, 0.45, 0.45], [55, 0.9, 0.45], [49, 1.35, 1.6]];
    for (const [n, at, d] of seq) {
      this.tone({ f: midi(n), d, g: 0.17, type: 'sawtooth', lp: win ? 2600 : 900, t: t + at, rev: 0.7 });
      this.tone({ f: midi(n - 12), d, g: 0.14, type: 'triangle', t: t + at });
    }
    for (const n of win ? [50, 57, 62, 66] : [37, 44, 49]) this.tone({ f: midi(n), d: 2.2, a: 0.2, g: 0.07, type: 'sawtooth', lp: 1200, t: t + (win ? 1.16 : 1.35), rev: 0.6 });
  }
}

export const audio = new AudioEngine();
