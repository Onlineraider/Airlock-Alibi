// World renderer: space backdrop, cached station art, animated details,
// characters, particles and line-of-sight lighting.
import { CONE_HALF, CONE_NEAR } from '../../shared/sight';
import type { View } from '../../shared/types';
import { BOMB_RADIUS, COLORS } from '../../shared/constants';
import { BUTTON, CORRIDORS, DOORS, FIX_STATIONS, ROOMS, STATIONS, TILE, VENTS, WORLD_H, WORLD_W, roomName, vent } from '../../shared/map';
import { baseGrid, WALL } from '../../shared/nav';
import { GRID_H, GRID_W } from '../../shared/map';
import { prefs } from '../prefs';
import { drawBody, drawChar, drawGhost, type Mood } from './chars';
import { hatInfo } from './outfits';
import { unpackLook } from '../../shared/looks';
import { paintStatic } from './mapart';
import { drawAmbient, drawRunway, paintSpace } from './ambient';

const CHUNK = 560;

export interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string; kind: 'dot' | 'ring' | 'spark' | 'bubble' | 'arc' | 'mote'; x2?: number; y2?: number; }

export interface Actor { x: number; y: number; walk: number; step: number; facing: 1 | -1; seen: number; vis: number; }

export interface Marker { x: number; y: number; kind: 'task' | 'fix'; }

export interface Frame {
  view: View;
  selfX: number;
  selfY: number;
  selfMoving: boolean;
  selfFacing: 1 | -1;
  time: number;
  dt: number;
  markers: Marker[];
  highlight: { x: number; y: number; r: number; color: string } | null;
  /** By flashlight: the direction the cone points. Null or absent: all around. */
  aim?: number | null;
  targetId: number | null;
  /** Places that show through walls: pings, alarms, a tagged player. */
  beacons?: { x: number; y: number; color: string }[];
  focus?: { x: number; y: number; zoom: number } | null;  // attract mode camera
  onStep?: (x: number, y: number, self: boolean) => void;
  cinematic?: boolean;                                    // no darkness, no names
}

/** What the viewer knows about somebody, shown next to their name. */
export const TAGS: Record<NonNullable<View['players'][number]['tag']>, [icon: string, color: string]> = {
  love: ['❤', '#ff8fd0'], target: ['◎', '#ff5a6a'], shield: ['✚', '#7df3ff'], snitch: ['✎', '#ffb000'], mark: ['⌖', '#ffd45e'], gag: ['⊘', '#c3cbe0'],
};

export class Renderer {
  readonly ctx: CanvasRenderingContext2D;
  w = 0; h = 0; dpr = 1;
  cam = { x: WORLD_W / 2, y: WORLD_H / 2 };
  zoom = 1;
  actors = new Map<number, Actor>();
  private chunks = new Map<string, HTMLCanvasElement>();
  private chunkScale = 1;
  private dark = document.createElement('canvas');
  private space: HTMLCanvasElement | null = null;
  private stars: { x: number; y: number; z: number; s: number; tw: number }[] = [];
  particles: Particle[] = [];
  vision = 330;
  shakeAmp = 0;
  flashA = 0;
  flashColor = '#fff';
  private doorAnim = new Map<string, number>();
  ventPop = new Map<string, number>();

  constructor(readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    for (let i = 0; i < 260; i++) this.stars.push({ x: Math.random(), y: Math.random(), z: 0.1 + Math.random() * 0.5, s: Math.random() < 0.92 ? 1 + Math.random() : 2.4, tw: Math.random() * 7 });
    this.resize();
  }

  invalidate() { this.chunks.clear(); }

  resize() {
    const max = prefs.quality === 'low' ? 1 : prefs.quality === 'medium' ? 1.5 : 2;
    this.dpr = Math.min(max, window.devicePixelRatio || 1);
    this.w = this.canvas.clientWidth || window.innerWidth;
    this.h = this.canvas.clientHeight || window.innerHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.space = null;
    this.dark.width = Math.ceil(this.w / 2);
    this.dark.height = Math.ceil(this.h / 2);
    this.zoom = Math.max(0.5, Math.min(1.45, Math.min(this.w / 1150, this.h / 640)));
    const want = Math.min(2, this.zoom * this.dpr);
    if (Math.abs(want - this.chunkScale) > 0.08) { this.chunkScale = want; this.chunks.clear(); }
  }

  private chunk(i: number, j: number): HTMLCanvasElement {
    const key = `${i},${j}`;
    let cv = this.chunks.get(key);
    if (cv) { this.chunks.delete(key); this.chunks.set(key, cv); return cv; }
    cv = document.createElement('canvas');
    cv.width = cv.height = Math.ceil(CHUNK * this.chunkScale);
    const c = cv.getContext('2d')!;
    c.scale(this.chunkScale, this.chunkScale);
    c.translate(-i * CHUNK, -j * CHUNK);
    paintStatic(c, i * CHUNK, j * CHUNK, CHUNK, CHUNK, (r) => roomName(r.id, prefs.lang), prefs.lang);
    this.chunks.set(key, cv);
    // keep memory bounded on phones
    if (this.chunks.size > (prefs.quality === 'high' ? 30 : 18)) this.chunks.delete(this.chunks.keys().next().value!);
    return cv;
  }

  // ------------------------------------------------------------ effects API

  shake(a: number) { if (prefs.shake) this.shakeAmp = Math.max(this.shakeAmp, a); }
  flash(color: string, a = 0.5) { if (prefs.shake) { this.flashColor = color; this.flashA = Math.max(this.flashA, a); } }

  private add(p: Partial<Particle> & { x: number; y: number }) {
    if (this.particles.length > (prefs.quality === 'low' ? 60 : 320)) return;
    this.particles.push({ vx: 0, vy: 0, life: 1, max: 1, size: 3, color: '#fff', kind: 'dot', ...p, });
    const q = this.particles[this.particles.length - 1];
    q.max = q.life;
  }

  burst(x: number, y: number, color: string, n = 14, speed = 120, kind: Particle['kind'] = 'dot') {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random() * 0.7);
      this.add({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, life: 0.4 + Math.random() * 0.5, color, size: 2 + Math.random() * 3, kind });
    }
  }
  ring(x: number, y: number, color: string, size = 60) { this.add({ x, y, color, size, life: 0.5, kind: 'ring' }); }
  zap(x: number, y: number, x2: number, y2: number) {
    this.add({ x, y, x2, y2, color: '#bdf3ff', life: 0.32, size: 3, kind: 'arc' });
    this.burst(x2, y2 - 30, '#ffe07a', 24, 220, 'spark');
    this.ring(x2, y2 - 20, '#bdf3ff', 90);
  }
  ventEffect(id: string) {
    const v = vent(id);
    this.ventPop.set(id, 0.6);
    this.burst(v.x, v.y - 6, 'rgba(190,200,220,.8)', 16, 80);
  }

  // ------------------------------------------------------------ frame

  /** How far a door has slid shut, 0 to 1. */
  doorProgress(id: string, closed: boolean, dt: number) {
    let a = this.doorAnim.get(id) ?? 0;
    a += ((closed ? 1 : 0) - a) * (1 - Math.pow(0.00005, dt));
    this.doorAnim.set(id, a);
    return a;
  }

  private actor(id: number, x: number, y: number): Actor {
    let a = this.actors.get(id);
    if (!a) this.actors.set(id, (a = { x, y, walk: 0, step: 0, facing: 1, seen: 0, vis: 0 }));
    return a;
  }

  /** Glides everyone towards their latest position, counts steps and returns who is visible. */
  updateActors(f: Frame, dt: number) {
    const v = f.view, me = v.you;
    const out: { p: View['players'][number]; a: Actor; self: boolean; dead: boolean; moving: boolean }[] = [];
    for (const p of v.players) {
      const self = p.id === me.id;
      if (p.left) continue;
      const a = this.actor(p.id, p.x, p.y);
      if (!self && !p.visible) { a.vis = 0; continue; }
      const tx = self ? f.selfX : p.x, ty = self ? f.selfY : p.y;
      if (a.vis === 0 || Math.hypot(tx - a.x, ty - a.y) > 180) { a.x = tx; a.y = ty; }
      const lerp = self ? 1 : 1 - Math.pow(0.000002, dt);
      const ox = a.x;
      a.x += (tx - a.x) * lerp;
      a.y += (ty - a.y) * lerp;
      a.vis = Math.min(1, a.vis + dt * 7);
      const moving = self ? f.selfMoving : p.moving;
      a.facing = self ? f.selfFacing : Math.abs(a.x - ox) > 0.4 ? (a.x > ox ? 1 : -1) : p.facing;
      const dead = self ? !me.alive : !p.alive;
      if (moving && !dead) {
        a.walk += dt * 13;
        const st = Math.floor(a.walk / Math.PI);
        if (st !== a.step) {
          a.step = st;
          f.onStep?.(a.x, a.y, self);
          if (prefs.quality === 'high') this.add({ x: a.x - a.facing * 8, y: a.y + 15, vx: -a.facing * 14, vy: -8, life: 0.35, size: 3, color: 'rgba(200,210,235,.35)' });
        }
      } else a.walk = 0;
      out.push({ p, a, self, dead, moving });
    }
    return out;
  }

  moodOf(v: View, id: number, x: number, y: number): Mood {
    if (v.phase === 'over' && v.over) return v.over.winners.includes(id) ? 'happy' : 'shock';
    if (v.bodies.some((b) => Math.hypot(b.x - x, b.y - y) < 130)) return 'shock';
    return v.sabotage?.kind === 'reactor' || v.sabotage?.kind === 'oxygen' ? 'shock' : 'idle';
  }

  worldToScreen(x: number, y: number) {
    return { x: (x - this.cam.x) * this.zoom + this.w / 2, y: (y - this.cam.y) * this.zoom + this.h / 2 };
  }

  render(f: Frame) {
    const c = this.ctx, v = f.view, me = v.you;
    const dt = Math.min(0.05, f.dt);
    // camera
    const tx = f.focus ? f.focus.x : f.selfX, ty = f.focus ? f.focus.y : f.selfY - 12;
    const zoom = f.focus ? f.focus.zoom * this.zoom : this.zoom;
    const far = Math.hypot(tx - this.cam.x, ty - this.cam.y) > 500;
    const k = far && !f.focus ? 1 : 1 - Math.pow(f.focus ? 0.25 : 0.0008, dt);
    this.cam.x += (tx - this.cam.x) * k;
    this.cam.y += (ty - this.cam.y) * k;
    this.shakeAmp *= Math.pow(0.002, dt);
    const sx = this.shakeAmp > 0.2 ? (Math.random() - 0.5) * this.shakeAmp : 0;
    const sy = this.shakeAmp > 0.2 ? (Math.random() - 0.5) * this.shakeAmp : 0;

    // backdrop: stars with parallax
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.fillStyle = '#070b18';
    c.fillRect(0, 0, this.w, this.h);
    if (prefs.quality !== 'low') {
      // nebula and planet drift very slowly against the station
      this.space ??= paintSpace(this.w * 1.2, this.h * 1.2);
      c.drawImage(this.space, -this.w * 0.2 * (this.cam.x / WORLD_W), -this.h * 0.2 * (this.cam.y / WORLD_H));
    }
    for (const s of this.stars) {
      const px = ((((s.x * 1600 - this.cam.x * s.z * 0.25) % 1600) + 1600) % 1600) * (this.w / 1600);
      const py = ((((s.y * 900 - this.cam.y * s.z * 0.25) % 900) + 900) % 900) * (this.h / 900);
      c.globalAlpha = 0.35 + 0.45 * Math.abs(Math.sin(f.time * 0.7 + s.tw)) * (s.z + 0.3);
      c.fillStyle = s.s > 2 ? '#bcd4ff' : '#fff';
      c.fillRect(px, py, s.s, s.s);
    }
    c.globalAlpha = 1;

    c.save();
    c.translate(this.w / 2 + sx, this.h / 2 + sy);
    c.scale(zoom, zoom);
    c.translate(-this.cam.x, -this.cam.y);
    const vx0 = this.cam.x - this.w / 2 / zoom - 40, vy0 = this.cam.y - this.h / 2 / zoom - 40;
    const vx1 = this.cam.x + this.w / 2 / zoom + 40, vy1 = this.cam.y + this.h / 2 / zoom + 40;
    const onScreen = (x: number, y: number, pad = 80) => x > vx0 - pad && x < vx1 + pad && y > vy0 - pad && y < vy1 + pad;

    for (let j = Math.max(0, Math.floor(vy0 / CHUNK)); j <= Math.min(Math.floor((WORLD_H - 1) / CHUNK), Math.floor(vy1 / CHUNK)); j++) {
      for (let i = Math.max(0, Math.floor(vx0 / CHUNK)); i <= Math.min(Math.floor((WORLD_W - 1) / CHUNK), Math.floor(vx1 / CHUNK)); i++) {
        c.drawImage(this.chunk(i, j), i * CHUNK, j * CHUNK, CHUNK + 0.5, CHUNK + 0.5);
      }
    }

    const ambience = {
      t: f.time, onScreen, rich: prefs.quality !== 'low',
      lightsOut: v.sabotage?.kind === 'lights', alarm: v.sabotage?.kind === 'reactor' || v.sabotage?.kind === 'oxygen',
    };
    if (prefs.quality !== 'low') { drawRunway(c, CORRIDORS, ambience); drawAmbient(c, ambience); }
    this.drawMachines(f, onScreen);
    this.drawDoors(f, dt);
    this.drawMarkers(f, onScreen);

    for (const b of v.bodies) {
      if (!onScreen(b.x, b.y)) continue;
      c.save(); c.translate(b.x, b.y); drawBody(c, b.color, f.time, b.look); c.restore();
    }

    this.drawBombs(f, onScreen);
    this.drawTricks(f, onScreen);

    // characters, drawn back to front
    const list: { id: number; y: number; draw: () => void }[] = [];
    for (const { p, a, self, dead, moving } of this.updateActors(f, dt)) {
      if (self && (me.vent || v.hide?.crates.some((q) => q.own))) continue;
      if (!onScreen(a.x, a.y)) continue;
      list.push({ id: p.id, y: a.y, draw: () => this.drawPlayer(f, p.id, a, dead, moving) });
    }
    for (const q of v.hide?.crates ?? []) if (onScreen(q.x, q.y)) list.push({ id: -1, y: q.y, draw: () => drawCrate(c, q.x, q.y, q.own, f.time) });
    list.sort((a, b) => a.y - b.y);
    for (const e of list) e.draw();

    this.drawParticles(dt);
    if (prefs.quality !== 'low') this.drawGlows(f, onScreen);
    c.restore();

    // darkness outside the line of sight
    const lightsOut = v.sabotage?.kind === 'lights';
    this.vision += (me.vision - this.vision) * (1 - Math.pow(0.05, dt));
    if (!f.cinematic && !f.focus && me.alive) this.drawDarkness(f, zoom, sx, sy, lightsOut);

    // colour wash for critical sabotage
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (!f.focus && (v.sabotage?.kind === 'reactor' || v.sabotage?.kind === 'oxygen')) {
      const pulse = 0.5 + 0.5 * Math.sin(f.time * 4);
      const g = c.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.3, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.65);
      g.addColorStop(0, 'rgba(255,40,70,0)');
      g.addColorStop(1, `rgba(255,40,70,${prefs.shake ? 0.14 + pulse * 0.2 : 0.2})`);
      c.fillStyle = g;
      c.fillRect(0, 0, this.w, this.h);
    }

    if (!f.focus && !f.cinematic) this.drawNames(f, zoom, sx, sy);

    if (this.flashA > 0.01) {
      c.globalAlpha = this.flashA;
      c.fillStyle = this.flashColor;
      c.fillRect(0, 0, this.w, this.h);
      c.globalAlpha = 1;
      this.flashA *= Math.pow(0.001, dt);
    }
  }

  private drawPlayer(f: Frame, id: number, a: Actor, dead: boolean, moving: boolean) {
    const c = this.ctx, v = f.view;
    const p = v.players.find((q) => q.id === id)!;
    c.save();
    c.translate(a.x, a.y + 15);
    // a vanished phantom is faint to those who may know
    c.globalAlpha = a.vis * (p.faded ? 0.34 : 1);
    if (dead) drawGhost(c, p.color, f.time, a.facing, p.look);
    else {
      const mood = this.moodOf(v, id, a.x, a.y);
      if (f.targetId === id) {
        c.strokeStyle = '#ff4d5e'; c.lineWidth = 3; c.setLineDash([9, 7]); c.lineDashOffset = -f.time * 30;
        c.beginPath(); c.ellipse(0, 0, 26, 11, 0, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
      }
      if (v.hide && id === v.hide.seeker) {
        const pulse = 0.5 + 0.5 * Math.sin(f.time * (v.hide.final ? 11 : 5));
        c.fillStyle = `rgba(255,60,80,${0.22 + pulse * 0.2})`;
        c.beginPath(); c.ellipse(0, 0, 32 + pulse * 6, 14 + pulse * 2, 0, 0, Math.PI * 2); c.fill();
      }
      // a snare round the ankles, or a poltergeist dragging at them
      if (id === v.you.id && v.hide && (v.hide.stuck > 0 || v.hide.slowed)) {
        c.strokeStyle = v.hide.slowed ? '#b794ff' : '#ff7a59'; c.lineWidth = 4; c.setLineDash([6, 5]); c.lineDashOffset = f.time * 20;
        c.beginPath(); c.ellipse(0, -2, 30, 12, 0, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
      }
      if (id === v.you.id) {
        c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 2;
        c.beginPath(); c.ellipse(0, 1, 22, 8.5, 0, 0, Math.PI * 2); c.stroke();
      }
      drawChar(c, { color: p.color, outfit: p.look, t: f.time, walk: a.walk, moving, facing: a.facing, mood });
      if (p.scanning) {
        const y = -((f.time * 70) % 80);
        c.strokeStyle = '#6fe3d0'; c.lineWidth = 3;
        for (let k = 0; k < 3; k++) {
          c.globalAlpha = 0.8 - k * 0.22;
          c.beginPath(); c.ellipse(0, y + k * 9, 30, 9, 0, 0, Math.PI * 2); c.stroke();
        }
        c.globalAlpha = 0.18;
        c.fillStyle = '#6fe3d0';
        c.fillRect(-28, -86, 56, 88);
      }
    }
    c.restore();
  }

  private drawNames(f: Frame, zoom: number, sx: number, sy: number) {
    const c = this.ctx, v = f.view;
    c.font = `700 ${Math.max(11, 13 * zoom)}px "Atkinson Hyperlegible", system-ui, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const p of v.players) {
      const a = this.actors.get(p.id);
      const self = p.id === v.you.id;
      // jammed suits carry no names
      if (!a || p.left || v.camo || (!self && !p.visible) || (self && (v.you.vent || v.hide?.crates.some((q) => q.own)))) continue;
      const x = (a.x - this.cam.x) * zoom + this.w / 2 + sx;
      // tall hats push the name up
      const hat = unpackLook(p.look).hat;
      const rise = hat ? Math.max(0, -hatInfo(hat).top - 74) : 0;
      const y = (a.y - 68 - rise - this.cam.y) * zoom + this.h / 2 + sy;
      if (x < -60 || x > this.w + 60 || y < -20 || y > this.h + 20) continue;
      const imp = p.imp && !(self && v.over);
      c.globalAlpha = a.vis * ((self ? !v.you.alive : !p.alive) ? 0.6 : p.faded ? 0.45 : 1);
      c.lineWidth = 3.5;
      c.strokeStyle = 'rgba(5,8,18,.85)';
      c.strokeText(p.name, x, y);
      c.fillStyle = imp ? '#ff7a88' : self ? '#ffd45e' : '#fff';
      c.fillText(p.name, x, y);
      if (p.tag) {
        const [mark, color] = TAGS[p.tag];
        const tx = x - c.measureText(p.name).width / 2 - 10;
        c.strokeText(mark, tx, y);
        c.fillStyle = color;
        c.fillText(mark, tx, y);
      }
      if (p.isBot) {
        // small chip so humans and bots are never confused
        const w = c.measureText(p.name).width;
        c.fillStyle = 'rgba(5,8,18,.85)';
        c.beginPath(); c.arc(x + w / 2 + 8, y, 5.5, 0, 7); c.fill();
        c.fillStyle = '#8fb4ff';
        c.fillRect(x + w / 2 + 5, y - 2, 6, 4.5);
        c.fillRect(x + w / 2 + 7.4, y - 4.5, 1.2, 2.5);
      }
    }
    c.globalAlpha = 1;
  }

  private drawBombs(f: Frame, onScreen: (x: number, y: number, pad?: number) => boolean) {
    const c = this.ctx;
    for (const b of f.view.bombs) {
      if (!onScreen(b.x, b.y, BOMB_RADIUS)) continue;
      // the faster it blinks, the less time is left
      const on = Math.sin(f.time * (6 + Math.max(0, 6 - b.left) * 4)) > 0;
      c.save();
      c.translate(b.x, b.y);
      c.fillStyle = 'rgba(255,70,60,.1)'; c.strokeStyle = `rgba(255,90,70,${on ? 0.9 : 0.45})`;
      c.lineWidth = 3; c.setLineDash([14, 10]); c.lineDashOffset = -f.time * 24;
      c.beginPath(); c.arc(0, 0, BOMB_RADIUS, 0, Math.PI * 2); c.fill(); c.stroke(); c.setLineDash([]);
      c.fillStyle = '#171a26'; c.strokeStyle = '#05070f'; c.lineWidth = 3;
      c.beginPath(); c.arc(0, 0, 14, 0, Math.PI * 2); c.fill(); c.stroke();
      c.fillStyle = on ? '#ff4d3d' : '#5a1f22';
      c.beginPath(); c.arc(0, -4, 5, 0, Math.PI * 2); c.fill();
      c.font = '800 16px "Oxanium", system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineWidth = 4; c.strokeStyle = '#05070f'; c.strokeText(String(Math.ceil(b.left)), 0, -30);
      c.fillStyle = '#fff'; c.fillText(String(Math.ceil(b.left)), 0, -30);
      c.restore();
    }
  }

  /** Footprints and snares lie on the floor, under everybody. */
  private drawTricks(f: Frame, onScreen: (x: number, y: number, pad?: number) => boolean) {
    const c = this.ctx, hd = f.view.hide;
    if (!hd) return;
    hd.tracks.forEach((q, i) => {
      if (!onScreen(q.x, q.y)) return;
      c.globalAlpha = 0.9 * (1 - q.age * 0.75);
      c.fillStyle = '#ff9a3d';
      // two soles side by side, never exactly in line
      for (const side of [-1, 1]) { c.beginPath(); c.ellipse(q.x + side * 6, q.y + 14 + side * ((i % 2) * 3), 4, 6, side * 0.2, 0, Math.PI * 2); c.fill(); }
    });
    c.globalAlpha = 1;
    for (const trap of hd.traps) {
      if (!onScreen(trap.x, trap.y)) continue;
      c.save();
      c.translate(trap.x, trap.y + 14);
      c.fillStyle = 'rgba(20,14,18,.75)';
      c.beginPath(); c.ellipse(0, 0, 22, 10, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#c9ced8'; c.lineWidth = 3;
      c.beginPath(); c.ellipse(0, 0, 18, 8, 0, 0, Math.PI * 2); c.stroke();
      c.fillStyle = '#e8ecf5';
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2, x = Math.cos(a) * 17, y = Math.sin(a) * 7.5;
        c.beginPath(); c.moveTo(x - 3, y); c.lineTo(x + 3, y); c.lineTo(x * 0.62, y * 0.4 - 5); c.closePath(); c.fill();
      }
      c.fillStyle = Math.sin(f.time * 5) > 0 ? '#ff4d3d' : '#7a2a2a';
      c.beginPath(); c.arc(0, 0, 3, 0, Math.PI * 2); c.fill();
      c.restore();
    }
  }

  private drawMachines(f: Frame, onScreen: (x: number, y: number, pad?: number) => boolean) {
    const c = this.ctx, t = f.time, v = f.view;
    // turbine rotors
    for (const [x, y, r] of [[13.55 * TILE, 8.3 * TILE, 22], [13.55 * TILE, 12.8 * TILE, 20]]) {
      if (!onScreen(x, y)) continue;
      c.save(); c.translate(x, y); c.rotate(t * 3);
      c.fillStyle = '#ff9e5e';
      for (let i = 0; i < 4; i++) { c.rotate(Math.PI / 2); c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, r - 4, -0.25, 0.55); c.fill(); }
      c.restore();
    }
    // reactor core
    if (onScreen(7.5 * TILE, 28 * TILE, 200)) {
      const hot = v.sabotage?.kind === 'reactor';
      const pulse = 0.5 + 0.5 * Math.sin(t * (hot ? 9 : 2.2));
      c.fillStyle = hot ? `rgba(255,70,80,${0.4 + pulse * 0.55})` : `rgba(95,208,255,${0.3 + pulse * 0.35})`;
      c.beginPath(); c.roundRect(6 * TILE + 26, 26 * TILE + 30, 3 * TILE - 52, 4 * TILE - 60, 18); c.fill();
      for (let i = 0; i < 6; i++) {
        const y = 26 * TILE + 140 - ((t * (hot ? 90 : 34) + i * 24) % 118);
        c.fillStyle = 'rgba(220,250,255,.75)';
        c.beginPath(); c.arc(6 * TILE + 46 + ((i * 37) % 30) + Math.sin(t * 2 + i) * 4, y, 2.4, 0, 7); c.fill();
      }
    }
    // life support fan
    if (onScreen(58 * TILE, 30 * TILE)) {
      c.save(); c.translate(58 * TILE, 30 * TILE - 4); c.rotate(v.sabotage?.kind === 'oxygen' ? t * 0.6 : t * 5);
      c.fillStyle = '#9be7ff';
      for (let i = 0; i < 3; i++) { c.rotate((Math.PI * 2) / 3); c.beginPath(); c.ellipse(13, 0, 14, 6, 0.4, 0, 7); c.fill(); }
      c.restore();
    }
    // emergency button lamp
    if (onScreen(BUTTON.x, BUTTON.y)) {
      const a = 0.25 + 0.25 * Math.sin(t * 3);
      c.strokeStyle = `rgba(255,77,94,${a + 0.2})`; c.lineWidth = 3;
      c.beginPath(); c.arc(BUTTON.x, BUTTON.y - 4, 30 + Math.sin(t * 3) * 3, 0, 7); c.stroke();
    }
    // vent lids popping
    for (const [id, left] of this.ventPop) {
      const q = vent(id), k = Math.sin((left / 0.6) * Math.PI);
      c.fillStyle = '#7685b5';
      c.save(); c.translate(q.x - 25, q.y - 19); c.rotate(-k * 1.1); c.fillRect(0, 0, 50, 7); c.restore();
      if (left - f.dt <= 0) this.ventPop.delete(id);
      else this.ventPop.set(id, left - f.dt);
    }
    // your own vent network while inside
    if (v.you.vent) {
      const cur = vent(v.you.vent);
      for (const q of VENTS.filter((o) => o.net === cur.net)) {
        c.strokeStyle = q.id === cur.id ? '#ffd45e' : '#ff7a88'; c.lineWidth = 3;
        c.beginPath(); c.arc(q.x, q.y, 32 + Math.sin(t * 5) * 2, 0, 7); c.stroke();
      }
    }
  }

  private drawDoors(f: Frame, dt: number) {
    const c = this.ctx;
    for (const d of DOORS) {
      const a = this.doorProgress(d.id, f.view.closedDoors.includes(d.room), dt);
      if (a < 0.02) continue;
      const [tx, ty] = d.tiles[0];
      const x = tx * TILE, y = ty * TILE, len = d.tiles.length * TILE, half = (len / 2) * a;
      for (const [start, size] of [[0, half], [len - half, half]]) {
        const r = d.vertical ? [x + 8, y + start, TILE - 16, size] : [x + start, y + 4, size, TILE - 8];
        c.fillStyle = '#8b96ba'; c.fillRect(r[0], r[1], r[2], r[3]);
        c.strokeStyle = '#0b1020'; c.lineWidth = 2.5; c.strokeRect(r[0], r[1], r[2], r[3]);
        c.fillStyle = '#ffb000';
        if (d.vertical) c.fillRect(r[0], start ? r[1] : r[1] + r[3] - 6, r[2], Math.min(6, r[3]));
        else c.fillRect(start ? r[0] : r[0] + r[2] - 6, r[1], Math.min(6, r[2]), r[3]);
      }
    }
  }

  private drawMarkers(f: Frame, onScreen: (x: number, y: number) => boolean) {
    const c = this.ctx, t = f.time;
    for (const m of f.markers) {
      if (!onScreen(m.x, m.y)) continue;
      const col = m.kind === 'task' ? '#ffd45e' : '#ff4d5e';
      const bob = Math.sin(t * 4) * 3;
      c.strokeStyle = col; c.lineWidth = 2.5;
      c.globalAlpha = 0.45 + 0.35 * Math.sin(t * 4);
      c.beginPath(); c.ellipse(m.x, m.y - 2, 30, 14, 0, 0, 7); c.stroke();
      c.globalAlpha = 1;
      c.fillStyle = col; c.strokeStyle = '#0b1020'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(m.x, m.y - 36 + bob); c.lineTo(m.x - 8, m.y - 50 + bob); c.lineTo(m.x + 8, m.y - 50 + bob); c.closePath(); c.fill(); c.stroke();
    }
    const h = f.highlight;
    if (h) {
      c.strokeStyle = h.color; c.lineWidth = 3.5;
      c.setLineDash([12, 8]); c.lineDashOffset = -t * 40;
      c.beginPath(); c.arc(h.x, h.y - 10, h.r, 0, 7); c.stroke();
      c.setLineDash([]);
    }
  }

  private drawParticles(dt: number) {
    const c = this.ctx;
    this.particles = this.particles.filter((p) => (p.life -= dt) > 0);
    for (const p of this.particles) {
      const k = p.life / p.max;
      p.x += p.vx * dt; p.y += p.vy * dt;
      c.globalAlpha = Math.min(1, k * 1.6);
      if (p.kind === 'ring') {
        c.strokeStyle = p.color; c.lineWidth = 4 * k;
        c.beginPath(); c.arc(p.x, p.y, p.size * (1 - k) + 6, 0, 7); c.stroke();
      } else if (p.kind === 'arc') {
        c.strokeStyle = p.color; c.lineWidth = 3.5 * k + 1;
        for (let n = 0; n < 2; n++) {
          c.beginPath(); c.moveTo(p.x, p.y - 30);
          for (let i = 1; i < 7; i++) c.lineTo(p.x + ((p.x2! - p.x) * i) / 7 + (Math.random() - 0.5) * 18, p.y - 30 + ((p.y2! - p.y) * i) / 7 + (Math.random() - 0.5) * 18);
          c.lineTo(p.x2!, p.y2! - 30); c.stroke();
        }
      } else if (p.kind === 'spark') {
        p.vy += 420 * dt;
        c.strokeStyle = p.color; c.lineWidth = 2;
        c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04); c.stroke();
      } else {
        p.vx *= 0.96; p.vy *= 0.96;
        c.fillStyle = p.color;
        c.beginPath(); c.arc(p.x, p.y, p.size * (0.4 + k * 0.6), 0, 7); c.fill();
      }
    }
    c.globalAlpha = 1;
  }

  private drawGlows(f: Frame, onScreen: (x: number, y: number, pad?: number) => boolean) {
    const c = this.ctx;
    const off = f.view.sabotage?.kind === 'lights';
    const red = f.view.sabotage?.kind === 'reactor' || f.view.sabotage?.kind === 'oxygen';
    c.save();
    c.globalCompositeOperation = 'lighter';
    const glow = (x: number, y: number, r: number, color: string, a: number) => {
      if (!onScreen(x, y, r)) return;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.globalAlpha = a; c.fillStyle = g;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    };
    if (!off) {
      for (const r of ROOMS) {
        const x = (r.x + r.w / 2) * TILE, y = (r.y + r.h * 0.35) * TILE;
        glow(x, y, Math.max(r.w, r.h) * TILE * 0.55, red ? '#ff3048' : r.accent, red ? 0.09 + 0.06 * Math.sin(f.time * 4) : 0.085 + 0.012 * Math.sin(f.time * 1.3 + r.x));
      }
    }
    for (const s of STATIONS) if (s.type !== 'scan') glow(s.x, s.y - 18, 34, '#3fa9ff', 0.2);
    for (const s of FIX_STATIONS) if (f.view.sabotage?.kind === s.kind) glow(s.x, s.y - 18, 90, '#ff5060', 0.35 + 0.25 * Math.sin(f.time * 6));
    glow(7.5 * TILE, 28 * TILE, 190, red ? '#ff4050' : '#38b8ff', 0.3);
    glow(BUTTON.x, BUTTON.y, 70, '#ff5565', 0.22);
    c.restore();
  }

  private drawDarkness(f: Frame, zoom: number, sx: number, sy: number, lightsOut: boolean) {
    const d = this.dark.getContext('2d')!;
    const W = this.dark.width, H = this.dark.height;
    const cone = f.aim ?? null;
    d.globalCompositeOperation = 'source-over';
    d.clearRect(0, 0, W, H);
    d.fillStyle = lightsOut ? 'rgba(2,3,10,.96)' : cone === null ? 'rgba(4,7,18,.83)' : 'rgba(3,5,14,.91)';
    d.fillRect(0, 0, W, H);
    const ox = f.selfX, oy = f.selfY;
    const R = this.vision;
    const toX = (x: number) => ((x - this.cam.x) * zoom + this.w / 2 + sx) / 2;
    const toY = (y: number) => ((y - this.cam.y) * zoom + this.h / 2 + sy) / 2;
    const rays = prefs.quality === 'low' ? 140 : 280;
    const closed = new Set<number>();
    for (const door of DOORS) if (f.view.closedDoors.includes(door.room)) for (const [x, y] of door.tiles) closed.add(y * GRID_W + x);

    // one patch of light: the walls decide how far each ray reaches
    const patch = (reach: number, from: number, sweep: number, strength: number) => {
      const grad = d.createRadialGradient(toX(ox), toY(oy), 0, toX(ox), toY(oy), (reach * zoom) / 2);
      grad.addColorStop(0, `rgba(0,0,0,${strength})`);
      grad.addColorStop(0.7, `rgba(0,0,0,${strength * 0.97})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      d.fillStyle = grad;
      d.beginPath();
      const full = sweep >= Math.PI * 2;
      const n = Math.max(24, Math.round((rays * sweep) / (Math.PI * 2)));
      if (!full) d.moveTo(toX(ox), toY(oy));
      for (let i = 0; i <= n; i++) {
        const a = from + (i / n) * sweep;
        const dist = castRay(ox, oy, Math.cos(a), Math.sin(a), reach, closed);
        const px = toX(ox + Math.cos(a) * dist), py = toY(oy + Math.sin(a) * dist);
        if (i === 0 && full) d.moveTo(px, py); else d.lineTo(px, py);
      }
      d.fill();
    };

    d.globalCompositeOperation = 'destination-out';
    if (cone === null) patch(R, 0, Math.PI * 2, 1);
    else {
      // a soft edge out of three cones, plus a little light around your own feet
      for (const [extra, strength] of [[0.1, 0.4], [0.02, 0.6], [-0.07, 1]]) patch(R, cone - CONE_HALF - extra, (CONE_HALF + extra) * 2, strength);
      patch(CONE_NEAR * 1.5, 0, Math.PI * 2, 0.92);
    }
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.drawImage(this.dark, 0, 0, this.w, this.h);
  }

  colorHex(i: number) { return COLORS[i].hex; }
}

/** Distance along a ray until the first wall, extended a little so wall faces are lit. */
function castRay(x: number, y: number, dx: number, dy: number, max: number, closed: Set<number>): number {
  let tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
  const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1;
  const invX = Math.abs(dx) < 1e-6 ? Infinity : TILE / Math.abs(dx);
  const invY = Math.abs(dy) < 1e-6 ? Infinity : TILE / Math.abs(dy);
  let nextX = invX === Infinity ? Infinity : ((dx > 0 ? (tx + 1) * TILE - x : x - tx * TILE) / TILE) * invX;
  let nextY = invY === Infinity ? Infinity : ((dy > 0 ? (ty + 1) * TILE - y : y - ty * TILE) / TILE) * invY;
  for (let i = 0; i < 60; i++) {
    let dist: number;
    if (nextX < nextY) { tx += stepX; dist = nextX; nextX += invX; }
    else { ty += stepY; dist = nextY; nextY += invY; }
    if (dist >= max) return max;
    if (tx < 0 || ty < 0 || tx >= GRID_W || ty >= GRID_H) return dist;
    const idx = ty * GRID_W + tx;
    if (baseGrid[idx] === WALL || closed.has(idx)) {
      // light climbs the wall front we are looking at
      const climb = dy < -0.3 ? Math.min(110, (ty > 0 && baseGrid[idx - GRID_W] === WALL ? 66 : 38) / -dy) : 20;
      return Math.min(max, dist + climb);
    }
  }
  return max;
}

/** A piece of cargo that may or may not be holding its breath. */
function drawCrate(c: CanvasRenderingContext2D, x: number, y: number, own: boolean, t: number) {
  c.save();
  c.translate(x, y + 15);
  c.fillStyle = 'rgba(0,0,0,.35)';
  c.beginPath(); c.ellipse(0, 2, 30, 10, 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = '#05070f'; c.lineWidth = 3; c.lineJoin = 'round';
  c.fillStyle = '#b77f3f'; c.beginPath(); c.roundRect(-25, -40, 50, 42, 4); c.fill(); c.stroke();
  c.fillStyle = '#d9a45b'; c.beginPath(); c.moveTo(-25, -40); c.lineTo(-18, -51); c.lineTo(32, -51); c.lineTo(25, -40); c.closePath(); c.fill(); c.stroke();
  c.fillStyle = '#8f5f2c'; c.beginPath(); c.moveTo(25, -40); c.lineTo(32, -51); c.lineTo(32, -9); c.lineTo(25, 2); c.closePath(); c.fill(); c.stroke();
  c.strokeStyle = '#6e451d'; c.lineWidth = 5;
  c.beginPath(); c.moveTo(-19, -34); c.lineTo(19, -4); c.stroke();
  c.strokeRect(-20, -35, 40, 32);
  // your own crate has somebody peeking out of it
  if (own) {
    c.fillStyle = '#0b1020'; c.beginPath(); c.roundRect(-13, -28, 26, 10, 5); c.fill();
    const blink = t % 3 < 0.14 ? 0.6 : 3;
    c.fillStyle = '#fff';
    for (const dx of [-5, 5]) { c.beginPath(); c.ellipse(dx, -23, 3, blink, 0, 0, Math.PI * 2); c.fill(); }
  }
  c.restore();
}
