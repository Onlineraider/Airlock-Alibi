// The station's furniture as solid models. Each piece is built around the middle
// of its footprint, standing on the floor, with its front towards +z; it is then
// turned so that the front looks away from the nearest wall.
import { BufferGeometry, CatmullRomCurve3, LatheGeometry, Mesh, TubeGeometry, Vector2, Vector3, type Object3D } from 'three';
import { PROPS, TILE, type Prop } from '../../../shared/map';
import { hash, isWall } from '../decor';
import { Batch, type Materials } from './kit';

export type Tick = (time: number) => void;

/** Height of the round table in the atrium; the emergency button sits on it. */
export const TABLE_TOP = 29;

const INK = '#1a2038';
const STEEL = '#8d99bd';
const DARK = '#39436a';
const SCREENS = ['#63f7c0', '#63c7ff', '#ffd166', '#c59bff'];

/** Which way the front of a piece looks, as a turn about the upright axis. */
function facing(p: Prop): number {
  const share = (tiles: [number, number][]) => tiles.filter(([x, y]) => isWall(x, y)).length / tiles.length;
  const along = (n: number, f: (i: number) => [number, number]) => share(Array.from({ length: n }, (_, i) => f(i)));
  // [share of wall behind that side, turn that puts the front opposite]
  const sides: [number, number][] = [
    [along(p.w, (i) => [p.x + i, p.y - 1]), 0],                 // wall to the north: look south
    [along(p.h, (i) => [p.x - 1, p.y + i]), Math.PI / 2],       // wall to the west: look east
    [along(p.h, (i) => [p.x + p.w, p.y + i]), -Math.PI / 2],    // wall to the east: look west
    [along(p.w, (i) => [p.x + i, p.y + p.h]), Math.PI],         // wall to the south: look north
  ];
  let best = sides[0];
  for (const s of sides) if (s[0] > best[0]) best = s;
  return best[0] > 0.4 ? best[1] : 0;
}

function turnOf(p: Prop): number {
  const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
  switch (p.kind) {
    case 'bed': return Math.PI / 2;            // head against the west wall
    case 'lathe': return Math.PI / 2;
    case 'captain': return Math.PI / 2;        // looks at the helm
    case 'helm': return -Math.PI / 2;          // screens look at the captain
    case 'chair': {
      let near: Prop | null = null, best = Infinity;
      for (const q of PROPS) {
        if (q.kind !== 'desk' && q.kind !== 'console') continue;
        const d = Math.hypot(q.x + q.w / 2 - cx, q.y + q.h / 2 - cy);
        if (d < best) { best = d; near = q; }
      }
      if (!near) return 0;
      const dx = near.x + near.w / 2 - cx, dy = near.y + near.h / 2 - cy;
      return Math.abs(dy) > Math.abs(dx) ? (dy < 0 ? Math.PI : 0) : (dx < 0 ? -Math.PI / 2 : Math.PI / 2);
    }
    default: return facing(p);
  }
}

/** A monitor on a short foot, its picture facing +z. */
function monitor(b: Batch, x: number, y: number, z: number, w: number, h: number, color: string, seed: number) {
  b.cyl(2, 3.5, 5, x, y + 2.5, z, DARK, 'metal');
  b.box(w, h, 3.5, x, y + 5 + h / 2, z, '#2b3252', 'gloss', 1.5, { rx: -0.08 });
  b.box(w - 4, h - 4, 0.6, x, y + 5 + h / 2, z + 1.9, '#0c2036', 'glow', 0, { rx: -0.08 });
  for (let i = 0; i < 4; i++) {
    const lw = (w - 9) * (0.35 + hash(seed + i, i * 3) * 0.65);
    b.box(lw, 1.3, 0.4, x - (w - 9) / 2 + lw / 2, y + 5 + h - 4 - i * ((h - 8) / 4), z + 2.45 - i * 0.02, color, 'glow', 0, { rx: -0.08 });
  }
}

/** A keyboard with a few lit keys. */
function keyboard(b: Batch, x: number, y: number, z: number, w: number) {
  b.box(w, 1.6, 9, x, y + 0.8, z, '#242b47', 'matte', 0.8);
  for (let i = 0; i < Math.floor((w - 4) / 3.6); i++) for (let j = 0; j < 2; j++) b.box(2.4, 0.7, 2.6, x - w / 2 + 3 + i * 3.6, y + 1.8, z - 2 + j * 3.6, (i * 7 + j * 3) % 11 === 0 ? '#63f7c0' : '#8f9ac2', 'matte', 0);
}

/** A leafy clump with now and then a flower or fruit. */
function plant(b: Batch, x: number, y: number, z: number, size: number, seed: number) {
  const v = hash(seed, seed * 5 + 1);
  b.cyl(0.8, 1.2, size * 0.7, x, y + size * 0.35, z, '#3d7a3f');
  const greens = ['#4fae5a', '#79d06a', '#37854a', '#8be06a'];
  for (let k = 0; k < 7; k++) {
    const a = k * 2.4 + v * 6, r = size * (k < 4 ? 0.5 : 0.25), h = y + size * (k < 4 ? 0.45 : 0.85);
    b.add(leaf(size), greens[(k + Math.floor(v * 4)) % 4], 'matte', x + Math.cos(a) * r, h + (k % 3), z + Math.sin(a) * r, { ry: -a, rz: k < 4 ? 0.35 : 0.8 });
  }
  if (v > 0.55) b.ball(size * 0.19, x + Math.cos(v * 9) * size * 0.3, y + size * 1.02, z + Math.sin(v * 9) * size * 0.3, v > 0.8 ? '#ff6b8a' : '#ffd166', 'gloss');
}

const leaves = new Map<number, BufferGeometry>();
function leaf(size: number) {
  let g = leaves.get(size);
  if (!g) {
    g = new TubeGeometry(new CatmullRomCurve3([new Vector3(-size * 0.55, -size * 0.12, 0), new Vector3(0, size * 0.1, 0), new Vector3(size * 0.55, -size * 0.06, 0)]), 6, size * 0.2, 5, false).toNonIndexed();
    // squeeze the ends to a point
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const t = Math.min(1, Math.abs(pos.getX(i)) / (size * 0.55));
      const k = Math.sqrt(Math.max(0.04, 1 - t * t));
      pos.setY(i, pos.getY(i) * k * 0.55);
      pos.setZ(i, pos.getZ(i) * k * 1.3);
    }
    g.computeVertexNormals();
    g.deleteAttribute('uv');
    leaves.set(size, g);
  }
  return g;
}

/** The round meeting table: the button is mounted in its middle. */
function roundTable(b: Batch, r: number) {
  b.cyl(r * 0.56, r * 0.7, 6, 0, 3, 0, '#2a3352', 'metal', undefined, 40);
  b.cyl(r * 0.3, r * 0.42, 17, 0, 14.5, 0, '#46527c', 'metal', undefined, 32);
  b.ring(r * 0.36, 1.6, 0, 12, 0, '#7fb2ff', 'glow');
  b.cyl(r - 4, r - 12, 5, 0, 24, 0, '#7482ad', 'metal', undefined, 56);
  b.cyl(r - 2, r - 4, 2.6, 0, 27.4, 0, '#c9d4ea', 'gloss', undefined, 56);
  b.ring(r - 3, 2.2, 0, 27.6, 0, '#56648f', 'metal');
  b.cyl(r - 20, r - 20, 0.6, 0, 28.9, 0, '#98a9d0', 'gloss', undefined, 48);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    b.box(7, 0.8, 7, Math.cos(a) * (r - 11), 29, Math.sin(a) * (r - 11), i % 2 ? '#63c7ff' : '#dbe7ff', 'glow', 0, { ry: -a });
  }
  // hazard ring around the button
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    b.box(6.2, 0.9, 8.6, Math.cos(a) * 24, 29.5, Math.sin(a) * 24, i % 2 ? '#ffb000' : INK, 'matte', 0, { ry: -a + Math.PI / 2 });
  }
}

function piece(b: Batch, p: Prop, w: number, d: number, seed: number, live: { spin: (x: number, y: number, z: number, speed: number, make: (s: Batch) => void) => void }) {
  switch (p.kind) {
    case 'table':
      roundTable(b, Math.min(w, d) / 2 - 2);
      break;
    case 'smalltable': {
      const r = Math.min(w, d) / 2 - 8;
      b.cyl(r * 0.45, r * 0.55, 3, 0, 1.5, 0, DARK, 'metal');
      b.cyl(3.5, 4.5, 20, 0, 12, 0, STEEL, 'metal');
      b.cyl(r, r - 3, 3, 0, 23.5, 0, '#aebbd9', 'gloss', undefined, 32);
      for (const [x, z, col] of [[-11, -5, '#ff8a5c'], [9, 8, '#63c7ff']] as const) {
        b.cyl(3.2, 2.7, 6, x, 28, z, col, 'gloss');
        b.ring(2.2, 0.6, x + 3.4, 28, z, col, 'gloss', { rx: -Math.PI / 2 });
      }
      b.cyl(7, 6, 1, 6, 25.6, -9, '#eef2fb', 'gloss');
      b.ball(2.6, 5, 27.6, -9, '#e5484d', 'gloss');
      b.ball(2.4, 9, 27.4, -7, '#ffd166', 'gloss');
      break;
    }
    case 'planter': case 'bed_plants': {
      const col = p.kind === 'planter' ? '#7a5d46' : '#5b6784';
      b.box(w - 4, 15, d - 4, 0, 7.5, 0, col, p.kind === 'planter' ? 'matte' : 'metal', 4);
      b.box(w - 1, 3.5, d - 1, 0, 16, 0, p.kind === 'planter' ? '#9a7a5c' : '#8d99bd', 'metal', 1.5);
      b.box(w - 10, 2, d - 10, 0, 17, 0, '#2e2119', 'matte', 0);
      const nx = Math.max(1, Math.floor((w - 16) / 24)), nz = Math.max(1, Math.floor((d - 16) / 24));
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
        const x = -w / 2 + ((i + 0.5) * w) / nx, z = -d / 2 + ((j + 0.5) * d) / nz, v = hash(seed + i, j + 3);
        plant(b, x + (v - 0.5) * 6, 17, z + (hash(j, seed + i) - 0.5) * 6, 12 + v * 9, seed + i * 7 + j);
      }
      if (p.kind === 'bed_plants') {
        // grow lamps on a frame above the bed
        for (const z of [-d / 2 + 5, d / 2 - 5]) for (const x of [-w / 2 + 4, w / 2 - 4]) b.cyl(1.4, 1.4, 52, x, 40, z, STEEL, 'metal');
        b.box(w - 4, 4, d - 6, 0, 68, 0, '#3a4468', 'metal', 1.5);
        for (const x of [-w * 0.2, w * 0.2]) b.box(Math.max(5, w * 0.1), 1.2, d - 18, x, 65.6, 0, '#b866f0', 'glow', 0);
      }
      break;
    }
    case 'bed': {
      for (const x of [-w / 2 + 6, w / 2 - 6]) for (const z of [-d / 2 + 6, d / 2 - 6]) b.cyl(2.4, 2.4, 9, x, 4.5, z, STEEL, 'metal');
      b.box(w - 6, 6, d - 6, 0, 11, 0, '#8796ba', 'metal', 2);
      b.box(w - 10, 7, d - 10, 0, 17, 0, '#eef3ff', 'matte', 3);
      b.box(w - 22, 5.5, 20, 0, 22.5, -d / 2 + 19, '#ffffff', 'matte', 2.6);
      b.box(w - 8, 4, d * 0.55, 0, 21, d * 0.17, '#4fb6b0', 'matte', 2);
      b.box(w - 8, 4.4, 9, 0, 21.4, d * 0.17 - d * 0.275 + 4, '#d9f2f0', 'matte', 2);
      b.box(w - 4, 28, 5, 0, 20, -d / 2 + 4, '#8796ba', 'metal', 2.4);
      b.box(w - 4, 15, 4, 0, 13, d / 2 - 3, '#8796ba', 'metal', 2);
      // a patient monitor on a pole at the head
      b.cyl(1.3, 1.3, 46, -w / 2 + 3, 23, -d / 2 + 7, STEEL, 'metal');
      b.box(16, 12, 3, -w / 2 + 6, 50, -d / 2 + 7, '#2b3252', 'gloss', 1.2);
      b.box(12.5, 8.5, 0.5, -w / 2 + 6, 50, -d / 2 + 8.8, '#062016', 'glow', 0);
      for (const [x, y, len, rz] of [[-4, 0, 4, 0], [-1.4, 1.2, 3.4, 1.2], [1, -0.4, 4.4, -1.1], [4, 0, 3, 0]]) b.box(len, 0.9, 0.3, -w / 2 + 6 + x, 50 + y, -d / 2 + 9.3, '#7dffb2', 'glow', 0, { rz });
      break;
    }
    case 'scanner': {
      const r = Math.min(w, d) / 2 - 3;
      b.cyl(r, r + 3, 2, 0, 1, 0, '#22384a', 'metal', undefined, 40);
      b.ring(r - 3, 1.4, 0, 2.2, 0, '#6fe3d0', 'glow');
      b.ring(r * 0.55, 0.9, 0, 2.2, 0, '#6fe3d0', 'glow');
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + (i * Math.PI) / 2;
        b.cyl(2.6, 3.4, 9, Math.cos(a) * r, 4.5, Math.sin(a) * r, '#46647a', 'metal');
        b.ball(2.2, Math.cos(a) * r, 10, Math.sin(a) * r, '#6fe3d0', 'glow');
      }
      break;
    }
    case 'cabinet': {
      b.box(w - 4, 68, d - 6, 0, 34, -1, '#c2cbe0', 'matte', 3);
      const n = Math.max(1, Math.round((w - 4) / 38)), dw = (w - 8) / n;
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + 4 + (i + 0.5) * dw;
        b.box(dw - 2, 36, 2, x, 46, d / 2 - 4, '#dbe3f3', 'matte', 1);
        b.box(dw - 8, 28, 1, x, 47, d / 2 - 2.6, '#9fc7e8', 'gloss', 0);
        for (let k = 0; k < 3; k++) b.cyl(3, 3, 7, x - 8 + k * 8, 40.5 + (k % 2), d / 2 - 2, ['#ff7a88', '#7dffb2', '#ffd166'][(k + i) % 3], 'gloss');
        b.box(dw - 2, 22, 2, x, 14, d / 2 - 4, '#aab6d4', 'matte', 1);
        b.box(2, 8, 2, x + (i % 2 ? -dw / 2 + 5 : dw / 2 - 5), 20, d / 2 - 2.4, DARK, 'metal', 0.8);
      }
      b.box(12, 3.6, 0.8, 0, 66.5, d / 2 - 3.6, '#ff4d5e', 'glow', 0);
      b.box(3.6, 9, 0.8, 0, 65, d / 2 - 3.6, '#ff4d5e', 'glow', 0);
      break;
    }
    case 'locker': {
      const n = Math.max(1, Math.round(w / TILE)), dw = (w - 4) / n;
      b.box(w - 2, 3, d - 4, 0, 1.5, 0, INK, 'matte', 0);
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + 2 + (i + 0.5) * dw;
        b.box(dw - 1.5, 71, d - 8, x, 38.5, -2, '#59668f', 'metal', 2);
        b.box(dw - 6, 63, 2, x, 38, d / 2 - 6, '#6f7ea9', 'metal', 1.2);
        for (let k = 0; k < 4; k++) b.box(dw - 16, 1.6, 1, x, 62 - k * 4, d / 2 - 4.8, INK, 'matte', 0);
        b.box(2.4, 9, 2.4, x + dw / 2 - 9, 35, d / 2 - 4.2, '#d9e2f2', 'metal', 1);
        b.box(8, 4, 0.6, x, 46, d / 2 - 4.8, i % 2 ? '#ffd166' : '#ff6b6b', 'glow', 0);
      }
      break;
    }
    case 'turbine': {
      const r = Math.min(24, d / 2 - 8), y = r + 17;
      b.box(w - 4, 9, d - 6, 0, 4.5, 0, '#4a4152', 'metal', 3);
      for (const x of [-w * 0.3, w * 0.22]) b.box(16, 16, d - 22, x, 16, 0, '#6d5a63', 'metal', 3);
      const lie = { rz: Math.PI / 2 };
      b.cyl(r, r, w * 0.66, -w * 0.04, y, 0, '#8b7380', 'metal', lie, 32);
      for (let i = 0; i < 5; i++) b.add(ringAlongX(r + 1.5, 2.2), '#5c4750', 'metal', -w * 0.34 + i * w * 0.15, y, 0);
      b.cyl(r * 0.62, r + 2, 18, w * 0.34, y, 0, '#a2909b', 'metal', { rz: -Math.PI / 2 }, 32);
      b.cyl(r * 0.5, r * 0.5, 2, w * 0.405, y, 0, '#14101a', 'matte', lie, 32);
      b.add(ringAlongX(r * 0.6, 1.8), '#ff9e5e', 'glow', w * 0.405, y, 0);
      b.cyl(r * 0.5, r + 1, 14, -w * 0.43, y, 0, '#5c4750', 'metal', lie, 32);
      b.cyl(r * 0.34, r * 0.34, 3, -w * 0.475, y, 0, '#ff8a3c', 'glow', lie, 24);
      for (const s of [-1, 1]) b.rod([-w * 0.25, y + r - 2, s * r * 0.4], [w * 0.1, y + r + 6, s * r * 0.4], 2.4, '#c46a3f');
      break;
    }
    case 'pipes': {
      // the long side runs along x, against the wall behind
      for (const [y, z, r, col] of [[17, 3, 7.5, '#c46a3f'], [38, 0, 6, '#8b97ad'], [53, -6, 4.5, '#5f8a75']] as const) {
        b.cyl(r, r, w - 2, 0, y, z, col, 'metal', { rz: Math.PI / 2 }, 16);
        for (let x = -w / 2 + 16; x < w / 2 - 6; x += 40) b.cyl(r + 1.8, r + 1.8, 5, x, y, z, '#5d6680', 'metal', { rz: Math.PI / 2 });
      }
      for (const x of [-w / 2 + 8, 0, w / 2 - 8]) {
        b.box(5, 58, 5, x, 29, -10, '#3f476a', 'metal', 1);
        b.box(12, 3, 16, x, 1.5, -6, '#3f476a', 'metal', 1);
      }
      b.ring(7, 1.6, w * 0.18, 38, 9, '#d9534f', 'gloss', { rx: -Math.PI / 2 });
      for (let k = 0; k < 3; k++) b.box(13, 1.6, 1.6, w * 0.18, 38, 9, '#d9534f', 'gloss', 0, { rz: (k * Math.PI) / 3 });
      break;
    }
    case 'core': {
      const sz = d / w;
      const oval = { sz };
      const r = w / 2 - 6;
      b.cyl(r, r + 4, 14, 0, 7, 0, '#262c45', 'metal', oval, 40);
      b.cyl(r - 6, r - 6, 3, 0, 15.5, 0, '#14506e', 'gloss', oval, 40);
      b.ring(r - 12, 1.6, 0, 17.4, 0, '#5fd0ff', 'glow', { sy: sz });
      b.ring(r * 0.46, 1.4, 0, 17.4, 0, '#5fd0ff', 'glow', { sy: sz });
      b.cyl(r * 0.3, r * 0.3, 60, 0, 47, 0, '#7fdcff', 'glow', oval, 24);
      for (let y = 22; y < 76; y += 9) b.ring(r * 0.31, 0.9, 0, y, 0, '#e9fdff', 'glow', { sy: sz });
      b.cyl(r * 0.66, r * 0.66, 60, 0, 47, 0, '#5fd0ff', 'glass', oval, 40);
      for (const y of [27, 46, 65]) {
        b.ring(r * 0.72, 3, 0, y, 0, '#3a466b', 'metal', { sy: sz });
        b.ring(r * 0.72, 1, 0, y + 3.4, 0, '#9af0ff', 'glow', { sy: sz });
      }
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.5;
        b.rod([Math.cos(a) * (r - 7), 14, Math.sin(a) * (r - 7) * sz], [Math.cos(a) * (r - 7), 80, Math.sin(a) * (r - 7) * sz], 3, '#59678f');
      }
      b.cyl(r - 2, r - 2, 9, 0, 81, 0, '#2e3756', 'metal', oval, 40);
      b.cyl(r * 0.4, r * 0.6, 8, 0, 89, 0, '#46527c', 'metal', oval, 32);
      break;
    }
    case 'coil': {
      const r = Math.min(w, d) / 2 - 7;
      b.cyl(r, r + 4, 7, 0, 3.5, 0, '#2a3152', 'metal', undefined, 32);
      b.cyl(7, 9, 52, 0, 33, 0, '#4a5478', 'metal');
      for (let i = 0; i < 6; i++) b.ring(r - 7 - i * 1.6, 3.2, 0, 13 + i * 8.6, 0, '#e08a3c', 'metal');
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        b.rod([Math.cos(a) * (r - 3), 7, Math.sin(a) * (r - 3)], [Math.cos(a) * 12, 60, Math.sin(a) * 12], 1.6, STEEL);
      }
      b.ball(10, 0, 66, 0, '#9fb8dc', 'metal');
      b.ring(10.6, 1, 0, 66, 0, '#5fd0ff', 'glow');
      break;
    }
    case 'bench': {
      for (const x of [-w / 2 + 8, w / 2 - 8]) for (const z of [-d / 2 + 8, d / 2 - 8]) b.box(6, 26, 6, x, 13, z, '#4c5578', 'metal', 1);
      b.box(w - 10, 3, d - 14, 0, 9, 0, '#56628a', 'metal', 1);
      b.box(w, 5, d - 2, 0, 28.5, 0, '#8a6f45', 'matte', 1.5);
      // tools lying about
      b.box(22, 4, 7, -w * 0.28, 33, 6, '#d9534f', 'gloss', 1.5);
      b.rod([-w * 0.12, 32.4, -8], [w * 0.05, 32.4, 4], 1.4, '#c7cfdd');
      b.box(8, 3, 6, w * 0.05, 32.6, 5, STEEL, 'metal', 1, { ry: -0.7 });
      for (let k = 0; k < 3; k++) b.cyl(3.4, 3.4, 2, -w * 0.03 + k * 9, 32, -16 + k * 3, STEEL, 'metal');
      b.box(14, 9, 12, w * 0.34, 35.5, -2, '#3f5a86', 'metal', 2);
      b.box(5, 8, 16, w * 0.34 + 10, 36, -2, STEEL, 'metal', 1.5);
      b.rod([w * 0.34 + 13, 37, -2], [w * 0.34 + 22, 37, -2], 1.3, '#c7cfdd');
      b.box(18, 12, 12, w * 0.16, 16.5, 0, '#ffb000', 'matte', 2);
      break;
    }
    case 'crate': {
      const col = hash(p.x, p.y) > 0.5 ? '#b7824a' : '#5d7fa8';
      const edge = hash(p.x, p.y) > 0.5 ? '#7a5128' : '#33496a';
      const wooden = (cx: number, cz: number, y0: number, sw: number, h: number, sd: number, ry: number, c: string, e: string) => {
        b.place(cx, y0, cz, ry, () => {
          b.box(sw - 3, h - 3, sd - 3, 0, h / 2, 0, c, 'matte', 1.5);
          for (const x of [-sw / 2 + 2.5, sw / 2 - 2.5]) for (const z of [-sd / 2 + 2.5, sd / 2 - 2.5]) b.box(5, h, 5, x, h / 2, z, e, 'matte', 1);
          for (const y of [2.5, h - 2.5]) {
            for (const z of [-sd / 2 + 2.5, sd / 2 - 2.5]) b.box(sw, 5, 5, 0, y, z, e, 'matte', 1);
            for (const x of [-sw / 2 + 2.5, sw / 2 - 2.5]) b.box(5, 5, sd, x, y, 0, e, 'matte', 1);
          }
          const tilt = Math.atan2(h - 8, sw - 8);
          for (const z of [-sd / 2 + 1.2, sd / 2 - 1.2]) b.box(Math.hypot(sw - 8, h - 8), 5, 1.6, 0, h / 2, z, e, 'matte', 0, { rz: tilt });
          const tiltD = Math.atan2(h - 8, sd - 8);
          for (const x of [-sw / 2 + 1.2, sw / 2 - 1.2]) b.box(1.6, 5, Math.hypot(sd - 8, h - 8), x, h / 2, 0, e, 'matte', 0, { rx: tiltD });
        });
      };
      const tall = p.w >= 3 ? 46 : 36;
      wooden(0, 0, 0, w - 8, tall, d - 8, 0, col, edge);
      if (p.w >= 3) wooden(-w * 0.1, d * 0.06, tall, w * 0.46, 30, d * 0.46, 0.35, '#8a6a42', '#5c4526');
      else if (hash(p.y, p.x) > 0.5) wooden(2, -3, tall, w * 0.48, 22, d * 0.48, -0.3, '#9aa7c4', '#59678f');
      break;
    }
    case 'barrel': {
      for (const [dx, dz, col] of [[-19, -17, '#c2562f'], [19, -9, '#3f74b8'], [-6, 17, '#c2562f']] as const) {
        b.add(barrelShape(), col, 'metal', dx, 0, dz);
        for (const y of [6, 17, 28]) b.ring(y === 17 ? 17.6 : 16.6, 1.3, dx, y, dz, '#43302c', 'metal');
        b.cyl(14, 14, 1.5, dx, 34.4, dz, '#2a3352', 'metal', undefined, 24);
        b.cyl(3, 3, 2, dx + 6, 35.6, dz + 4, STEEL, 'metal');
      }
      break;
    }
    case 'lathe': {
      b.box(w - 12, 22, d - 22, 0, 11, 0, '#46587a', 'metal', 3);
      b.box(w - 8, 7, d - 14, 0, 25.5, 0, '#56708a', 'metal', 2);
      b.box(24, 24, d - 34, -w / 2 + 18, 40, -4, '#4d6a94', 'metal', 5);
      // controls on the outer end of the headstock
      b.box(1.2, 10, 16, -w / 2 + 5.4, 42, -4, '#10223a', 'gloss', 0);
      for (let k = 0; k < 3; k++) b.box(0.8, 1.2, 10 - k * 2, -w / 2 + 4.6, 45 - k * 3, -4, '#63f7c0', 'glow', 0);
      b.cyl(2.4, 2.4, 2.4, -w / 2 + 5, 32.5, -10, '#e5484d', 'gloss', { rz: Math.PI / 2 });
      b.cyl(2.4, 2.4, 2.4, -w / 2 + 5, 32.5, 2, '#7dffb2', 'gloss', { rz: Math.PI / 2 });
      b.box(10, 3, 10, -w / 2 + 18, 53.5, -4, '#ffd166', 'glow', 1);
      const lie = { rz: Math.PI / 2 };
      b.cyl(10, 10, 8, -w / 2 + 37, 43, -2, '#c7cfdd', 'metal', lie);
      b.cyl(4.5, 4.5, w - 62, 3, 43, -2, '#e2e8f4', 'metal', lie);
      b.box(14, 18, 18, w / 2 - 18, 38, -2, '#4d6a94', 'metal', 3);
      b.cyl(3, 3, 9, w / 2 - 29, 43, -2, STEEL, 'metal', lie);
      for (const z of [-8, 12]) b.cyl(1.8, 1.8, w - 34, 0, 30.5, z, '#d9e2f2', 'metal', lie);
      b.box(12, 6, 24, 6, 33, 4, '#ffd166', 'metal', 1.5);
      b.ring(8, 1.6, -w / 2 + 20, 24, d / 2 - 9, '#ffd166', 'metal', { rx: -Math.PI / 2 });
      b.ring(8, 1.6, w / 2 - 22, 24, d / 2 - 9, INK, 'metal', { rx: -Math.PI / 2 });
      break;
    }
    case 'desk': case 'console': {
      b.box(w - 2, 4, d - 2, 0, 27, 0, '#56628a', 'metal', 1.5);
      b.box(w - 8, 25, d * 0.5, 0, 12.5, -d * 0.2, '#3f4a6e', 'metal', 2);
      for (const x of [-w / 2 + 3, w / 2 - 3]) b.box(4, 25, d - 6, x, 12.5, 0, '#3f4a6e', 'metal', 1.5);
      b.box(w - 14, 2, 1, 0, 19, d * 0.06, p.kind === 'console' ? '#63c7ff' : '#63f7c0', 'glow', 0);
      const n = Math.max(1, Math.floor(w / 46)), step = w / n;
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + (i + 0.5) * step, v = hash(i + p.x, p.y);
        monitor(b, x, 29, -d / 2 + 9, Math.min(36, step - 6), 22, SCREENS[Math.floor(v * 2)], i * 13 + p.x);
        keyboard(b, x - 3, 29, Math.min(d / 2 - 8, -d / 2 + 24), 24);
        if (v > 0.6) b.cyl(2.8, 2.4, 6, x + step * 0.34, 32, d / 2 - 9, '#ff8a5c', 'gloss');
      }
      break;
    }
    case 'chair': case 'captain': {
      const cap = p.kind === 'captain';
      const cloth = cap ? '#9b3d52' : '#4a5578', back = cap ? '#c14d66' : '#66739c';
      const sw = cap ? 30 : 24;
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        b.rod([0, 4, 0], [Math.cos(a) * 14, 2, Math.sin(a) * 14], 1.8, DARK);
        b.ball(2.2, Math.cos(a) * 14, 2.2, Math.sin(a) * 14, INK, 'gloss');
      }
      b.cyl(cap ? 6 : 3, cap ? 8 : 3.4, 12, 0, 9, 0, STEEL, 'metal');
      b.box(sw, 6, sw - 2, 0, 18, 1, cloth, 'matte', 3);
      b.box(sw - 2, cap ? 34 : 24, 6, 0, cap ? 37 : 32, -sw / 2 + 2, back, 'matte', 3, { rx: -0.1 });
      for (const s of [-1, 1]) {
        b.box(4, 3, sw - 8, s * (sw / 2 + 1), 26, 0, cap ? '#3a4468' : DARK, 'metal', 1.4);
        b.rod([s * (sw / 2 + 1), 18, -4], [s * (sw / 2 + 1), 26, -4], 1.3, STEEL);
      }
      if (cap) {
        b.box(12, 3, 1.2, 0, 50, -sw / 2 + 4.4, '#ffd45e', 'glow', 0, { rx: -0.1 });
        b.box(5, 1.4, 9, sw / 2 + 1, 28.4, 3, '#63c7ff', 'glow', 0);
      }
      break;
    }
    case 'generator': {
      b.box(w - 2, 6, d - 2, 0, 3, 0, '#3a3a52', 'metal', 2);
      b.box(w - 10, 32, d - 14, 0, 22, 0, '#78718f', 'metal', 6);
      for (let i = 0; i < 3; i++) {
        const x = (i - 1) * (w - 30) / 3;
        b.cyl(13, 14, 8, x, 41, -4, '#2a2b3f', 'metal', undefined, 24);
        b.ring(10, 2, x, 45.4, -4, '#ffe45e', 'glow');
        b.ball(4.5, x, 45, -4, '#fff6c0', 'glow');
      }
      for (let k = 0; k < 5; k++) b.box(w * 0.34, 2, 1.4, -w * 0.22, 13 + k * 4.4, d / 2 - 6.4, INK, 'matte', 0);
      b.box(w * 0.26, 14, 2, w * 0.24, 22, d / 2 - 6.6, '#22243a', 'gloss', 1);
      for (let k = 0; k < 3; k++) b.ball(2, w * 0.17 + k * 8, 25, d / 2 - 5, ['#7dffb2', '#7dffb2', '#ffb000'][k], 'glow');
      b.box(w - 24, 3, 1, 0, 9.5, d / 2 - 6.6, '#ffc21a', 'glow', 0);
      b.rod([-w / 2 + 8, 30, 0], [-w / 2 + 8, 52, -d / 2 + 4], 3, '#c46a3f');
      break;
    }
    case 'cables': {
      for (const [k, col] of ['#a8434d', '#a8873c', '#3b7aa8'].entries()) {
        const curve = new CatmullRomCurve3([
          new Vector3(-w / 2, 2.4, -d / 2 + 14 + k * 22), new Vector3(-w * 0.18, 2.4, -d * 0.4 + k * 30),
          new Vector3(w * 0.16, 2.4 + k, d * 0.42 - k * 24), new Vector3(w / 2, 2.4, -d / 2 + 20 + k * 18),
        ]);
        const g = new TubeGeometry(curve, 28, 1.7, 6, false).toNonIndexed();
        g.deleteAttribute('uv');
        b.add(g, col, 'gloss', 0, 0, 0);
        g.dispose();
      }
      break;
    }
    case 'labbench': {
      b.box(w - 6, 26, d - 12, 0, 13, 0, '#8f9ac0', 'metal', 2);
      for (let i = 0; i < 3; i++) {
        const x = (i - 1) * (w - 10) / 3;
        b.box((w - 16) / 3, 20, 1.4, x, 13, d / 2 - 5.4, '#c9d0e6', 'matte', 0.6);
        b.box(8, 2, 1.6, x, 20, d / 2 - 4.4, DARK, 'metal', 0.6);
      }
      b.box(w, 4, d - 4, 0, 28, 0, '#e8ecf8', 'gloss', 1.5);
      for (const [x, z, col] of [[-w * 0.32, -6, '#c59bff'], [-w * 0.16, 10, '#6fe3d0'], [w * 0.02, -14, '#ff7a88']] as const) {
        b.cyl(2, 8, 12, x, 36, z, '#dff2ff', 'glass');
        b.cyl(3.6, 7.2, 6, x, 33.4, z, col, 'glow');
        b.cyl(2, 2, 6, x, 45, z, '#dff2ff', 'glass');
      }
      // microscope
      b.box(16, 3, 12, w * 0.3, 31.5, -2, DARK, 'metal', 1);
      b.box(4, 18, 4, w * 0.3 - 5, 41, -4, STEEL, 'metal', 1.4);
      b.cyl(2.6, 3.2, 14, w * 0.3 + 1, 46, -2, '#d9e2f2', 'metal', { rz: -0.6 });
      b.box(10, 2, 9, w * 0.3 + 3, 36, -2, INK, 'metal', 0.6);
      for (let k = 0; k < 5; k++) b.cyl(1.2, 1.2, 8, w * 0.1 + k * 3.6, 34, d / 2 - 14, ['#7dffb2', '#ffd166', '#63c7ff', '#ff7a88', '#c59bff'][k], 'gloss');
      break;
    }
    case 'tank': {
      const r = Math.min(w, d) / 2 - 8;
      b.cyl(r, r + 3, 10, 0, 5, 0, '#2a4a50', 'metal', undefined, 32);
      b.cyl(r - 4, r - 4, 2, 0, 11, 0, '#8ff5e4', 'glow', undefined, 32);
      b.cyl(r - 5, r - 5, 42, 0, 32, 0, '#54e0c8', 'glass', undefined, 32);
      for (const [x, y, z, s] of [[0, 30, 0, 8], [-6, 40, 4, 4], [7, 21, -4, 5], [3, 45, 5, 2.4]]) b.ball(s, x, y, z, '#8a6fd1', 'glow', { sy: 1.25 });
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + (i * Math.PI) / 2;
        b.rod([Math.cos(a) * (r - 3), 10, Math.sin(a) * (r - 3)], [Math.cos(a) * (r - 3), 55, Math.sin(a) * (r - 3)], 1.8, '#3f9c94');
      }
      b.cyl(r - 1, r - 1, 7, 0, 57, 0, '#2a4a50', 'metal', undefined, 32);
      b.dome(r * 0.5, 0, 60.5, 0, '#3f9c94', 'metal', { sy: 0.6 });
      b.rod([0, 62, 0], [r * 0.8, 70, -r * 0.6], 2.2, STEEL);
      break;
    }
    case 'o2tank': {
      for (const [x, z, r] of [[-15, -6, 17], [18, 6, 15]]) {
        b.cyl(r, r, 46, x, 27, z, '#6fb7d8', 'metal', undefined, 28);
        b.dome(r, x, 50, z, '#6fb7d8', 'metal', { sy: 0.55 });
        b.cyl(r + 1.5, r + 2, 4, x, 2, z, '#2f5a75', 'metal', undefined, 28);
        for (const y of [13, 42]) b.ring(r + 0.4, 1.6, x, y, z, '#2f5a75', 'metal');
        b.cyl(r + 0.3, r + 0.3, 9, x, 29, z, '#eef8ff', 'matte', undefined, 28);
        b.cyl(2.4, 2.4, 7, x, 62, z, STEEL, 'metal');
        b.ring(5, 1.3, x, 65.6, z, '#d9534f', 'gloss');
      }
      b.rod([-15, 63, -6], [18, 61, 6], 1.8, STEEL);
      break;
    }
    case 'fan': {
      const r = Math.min(w, d) / 2 - 9;
      b.box(w - 4, 9, d - 4, 0, 4.5, 0, '#54708a', 'metal', 3);
      b.cyl(r + 3, r + 3, 1.6, 0, 9.6, 0, '#0e1a2c', 'matte', undefined, 36);
      b.ring(r + 3, 2.2, 0, 11.6, 0, '#8fa6bf', 'metal');
      live.spin(0, 11.4, 0, 3.4, (s) => {
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          s.box(r - 5, 0.9, 11, Math.cos(a) * (r / 2), 0, Math.sin(a) * (r / 2), '#9fb4cc', 'metal', 0, { ry: -a, rx: 0.16 });
        }
        s.cyl(5, 5, 3, 0, 0.8, 0, '#d9e2f2', 'metal');
      });
      for (let i = -1; i <= 1; i++) b.box(r * 2.1, 1, 1.6, 0, 14, i * r * 0.55, '#8fa6bf', 'metal', 0);
      break;
    }
    case 'telescope': {
      b.cyl(34, 40, 6, 0, 3, 0, '#3a3f66', 'metal', undefined, 32);
      b.ring(35, 1.2, 0, 6.6, 0, '#b7a4ff', 'glow');
      b.cyl(9, 14, 30, 0, 21, 0, '#4b4f86', 'metal');
      b.box(20, 14, 16, 0, 40, 0, '#4a4580', 'metal', 4);
      // the tube points up and towards the window
      const tilt = -0.95, along = (s: number): [number, number, number] => [0, 46 + Math.cos(tilt) * s, Math.sin(tilt) * s];
      b.cyl(12, 12, 64, ...along(8), '#b9b3e8', 'metal', { rx: tilt }, 28);
      b.cyl(15, 15, 14, ...along(42), '#7f77bd', 'metal', { rx: tilt }, 28);
      b.cyl(12.5, 12.5, 1, ...along(49.4), '#8fd4ff', 'glow', { rx: tilt }, 28);
      b.cyl(6, 6, 14, ...along(-30), '#4a4580', 'metal', { rx: tilt });
      for (const s of [-8, 22]) b.add(cylRing(), '#e9e4ff', 'metal', ...along(s), { rx: tilt });
      break;
    }
    case 'helm': {
      b.box(w - 4, 22, d - 14, 0, 11, -3, '#3c5a82', 'metal', 4);
      b.box(w - 2, 4, d - 4, 0, 25, 0, '#56719c', 'metal', 1.6);
      const n = Math.max(1, Math.floor(w / 56)), step = w / n;
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + (i + 0.5) * step;
        monitor(b, x, 27, -d / 2 + 14, step - 12, 26, '#63c7ff', i * 31 + 5);
        for (let k = 0; k < 5; k++) b.box(5, 2, 5, x - 16 + k * 8, 28, 9, SCREENS[(k + i) % 4], 'glow', 0);
        for (let k = 0; k < 3; k++) b.cyl(1.6, 1.6, 7, x - 10 + k * 10, 30, 20, k === 1 ? '#d9534f' : '#d9e2f2', 'metal', { rx: 0.4 });
      }
      b.ring(14, 2.4, 0, 36, d / 2 - 4, '#d9e2f2', 'metal', { rx: -Math.PI / 2 - 0.25 });
      for (let k = 0; k < 3; k++) b.box(27, 1.8, 1.8, 0, 36, d / 2 - 4, '#d9e2f2', 'metal', 0, { rz: (k * Math.PI) / 3 });
      b.rod([0, 25, d / 2 - 12], [0, 36, d / 2 - 4], 2.4, STEEL);
      break;
    }
    case 'bunk': {
      // long side along x, two beds on top of each other
      for (const x of [-w / 2 + 4, w / 2 - 4]) for (const z of [-d / 2 + 4, d / 2 - 4]) b.box(5, 74, 5, x, 37, z, '#7a5a46', 'matte', 1.2);
      for (const y of [12, 52]) {
        b.box(w - 6, 6, d - 6, 0, y, 0, '#8a5f50', 'matte', 2);
        b.box(w - 14, 6, d - 12, 0, y + 6, 0, '#f2e8da', 'matte', 2.6);
        b.box(20, 5, d - 22, -w / 2 + 19, y + 10.5, 0, '#ffffff', 'matte', 2.4);
        b.box(w * 0.58, 3.6, d - 9, w * 0.15, y + 9.6, 0, y > 30 ? '#4f86c6' : '#c75b4a', 'matte', 1.6);
        b.box(w - 8, 9, 3, 0, y + 7, -d / 2 + 3, '#7a5a46', 'matte', 1);
      }
      for (const y of [20, 30, 40, 50]) b.box(3, 2.4, 14, w / 2 - 1.5, y, d / 2 - 14, '#c9a27a', 'matte', 0.8);
      break;
    }
    case 'sofa': {
      b.box(w - 4, 12, d - 6, 0, 8, 1, '#8c4a40', 'matte', 4);
      const n = 3, cw = (w - 24) / n;
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + 12 + (i + 0.5) * cw;
        b.box(cw - 1, 8, d - 14, x, 17, 4, '#d0766a', 'matte', 3.4);
        b.box(cw - 1, 20, 9, x, 28, -d / 2 + 9, '#d0766a', 'matte', 4, { rx: -0.14 });
      }
      for (const s of [-1, 1]) b.box(11, 24, d - 4, s * (w / 2 - 7), 14, 0, '#a4574a', 'matte', 5);
      b.box(12, 12, 5, -w / 2 + 21, 27, -2, '#ffd166', 'matte', 2.4, { rz: 0.5 });
      break;
    }
    case 'antenna': {
      b.cyl(28, 34, 8, 0, 4, 0, '#33475c', 'metal', undefined, 24);
      b.ring(29, 1.2, 0, 8.6, 0, '#7dffb2', 'glow');
      b.cyl(4, 7, 34, 0, 25, 0, '#8fa6bf', 'metal');
      const tilt = 0.6;
      b.add(dishShape(), '#c7d6e8', 'metal', 0, 52, 2, { rx: tilt });
      b.rod([0, 52, 2], [0, 52 + Math.cos(tilt) * 20, 2 + Math.sin(tilt) * 20], 1.4, STEEL);
      b.ball(3.4, 0, 52 + Math.cos(tilt) * 21, 2 + Math.sin(tilt) * 21, '#7dffb2', 'glow');
      break;
    }
    case 'rack': {
      b.box(w - 4, 76, d - 8, 0, 38, -1, '#2c3450', 'metal', 2.5);
      const n = Math.max(1, Math.round(w / 40)), dw = (w - 8) / n;
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + 4 + (i + 0.5) * dw;
        for (let j = 0; j < 8; j++) {
          const y = 8 + j * 8.4;
          b.box(dw - 3, 7, 1.6, x, y, d / 2 - 4.4, '#141b30', 'gloss', 0.5);
          for (let k = 0; k < 3; k++) b.box(2.6, 1.8, 0.6, x - dw / 2 + 8 + k * 5, y, d / 2 - 3.3, hash(j + i * 9, k + p.x) > 0.45 ? '#7dffb2' : '#ffb000', 'glow', 0);
          b.box(dw * 0.3, 1.2, 0.6, x + dw * 0.18, y, d / 2 - 3.3, '#3c4a72', 'matte', 0);
        }
      }
      break;
    }
    default:
      b.box(w - 4, 30, d - 4, 0, 15, 0, '#666f88', 'matte', 3);
  }
}

// a few shapes that are not in the kit, made once
let barrel: BufferGeometry | undefined, dish: BufferGeometry | undefined, band: BufferGeometry | undefined;
const alongX = new Map<string, BufferGeometry>();
function barrelShape() {
  if (!barrel) barrel = lathe([[0, 0], [14.5, 0], [16, 5], [17, 17], [16, 29], [14.5, 34], [0, 34]], 24);
  return barrel;
}
function dishShape() {
  if (!dish) dish = lathe([[0, -1], [8, 0], [16, 3], [23, 8], [27, 13], [26, 14], [21, 9.5], [14, 5], [6, 2.4], [0, 2]], 32);
  return dish;
}
function cylRing() {
  if (!band) band = lathe([[12.2, -2], [13.4, -2], [13.4, 2], [12.2, 2]], 28);
  return band;
}
function ringAlongX(r: number, tube: number) {
  const key = `${r},${tube}`;
  let g = alongX.get(key);
  if (!g) {
    g = lathe(Array.from({ length: 9 }, (_, i) => { const a = -(i / 8) * Math.PI * 2; return [r + Math.cos(a) * tube, Math.sin(a) * tube] as [number, number]; }), 32);
    g.rotateZ(Math.PI / 2);
    alongX.set(key, g);
  }
  return g;
}
function lathe(profile: [number, number][], sides: number) {
  const g = new LatheGeometry(profile.map(([x, y]) => new Vector2(x, y)), sides).toNonIndexed();
  g.deleteAttribute('uv');
  return g;
}

/** Build one piece of furniture into `b` (and anything that moves into `into`). */
export function buildProp(b: Batch, p: Prop, into: Object3D, mats: Materials, ticks: Tick[]) {
  const x = (p.x + p.w / 2) * TILE, z = (p.y + p.h / 2) * TILE;
  const turn = turnOf(p);
  const across = Math.abs(Math.sin(turn)) > 0.5;
  const w = (across ? p.h : p.w) * TILE, d = (across ? p.w : p.h) * TILE;
  const spin = (sx: number, sy: number, sz: number, speed: number, make: (s: Batch) => void) => {
    const s = new Batch();
    make(s);
    const meshes: Mesh[] = s.build(into, mats, false);
    for (const mesh of meshes) {
      mesh.position.set(x + sx * Math.cos(turn) + sz * Math.sin(turn), sy, z - sx * Math.sin(turn) + sz * Math.cos(turn));
      ticks.push((t) => { mesh.rotation.y = t * speed; });
    }
  };
  b.place(x, 0, z, turn, () => piece(b, p, w, d, p.x * 31 + p.y, { spin }));
}
