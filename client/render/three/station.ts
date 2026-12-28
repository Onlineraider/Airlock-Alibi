// The station itself in 3D: floors, panelled walls, ceiling and lamps, the
// fittings on the walls, consoles, doors and vents. It is built from the same
// tile grid, furniture list and drawings as the view from above.
import {
  BackSide, BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry,
  RepeatWrapping, type CanvasTexture, type Material,
} from 'three';
import { BUTTON, DOORS, FIX_STATIONS, GRID_H, GRID_W, PROPS, ROOMS, STATIONS, TILE, VENTS, WORLD_H, WORLD_W, roomAt, roomName, type Door } from '../../../shared/map';
import type { Lang, View } from '../../../shared/types';
import { hash, isWall, paintDecor, wallDecor, type Decor } from '../decor';
import { paintConsole, paintStatic } from '../mapart';
import type { Renderer } from '../renderer';
import { Batch, painted, type Materials } from './kit';
import { TABLE_TOP, buildProp, type Tick } from './props';

export const WALL_H = 96;
const CHUNK = 640;
const INK = '#141a30';

export interface Lamp { x: number; z: number; color: string }
export interface Detail { floor: number; anisotropy: number }

const accentAt = (x: number, z: number) => ROOMS.find((r) => r.id === roomAt(x, z))?.accent ?? '#9fb4e8';

/** A flat picture, with the given corners running bottom left, bottom right, top right, top left. */
function quad(p: [number, number, number][], uv: [number, number, number, number]) {
  const g = new BufferGeometry();
  const [u0, v0, u1, v1] = uv;
  const at = [0, 1, 2, 0, 2, 3], t = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  g.setAttribute('position', new BufferAttribute(new Float32Array(at.flatMap((i) => p[i])), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(at.flatMap((i) => t[i])), 2));
  g.computeVertexNormals();
  return g;
}

/** One tile of wall plating. */
function paintPlating(c: CanvasRenderingContext2D) {
  const W = 160, H = 384;
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#7381ad'); g.addColorStop(0.62, '#8291bd'); g.addColorStop(0.63, '#59668f'); g.addColorStop(1, '#4b577d');
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  // recessed upper panel with a soft bevel
  c.fillStyle = 'rgba(0,0,0,.28)'; c.beginPath(); c.roundRect(12, 46, W - 24, 176, 14); c.fill();
  c.fillStyle = '#7685b2'; c.beginPath(); c.roundRect(16, 52, W - 32, 166, 11); c.fill();
  c.fillStyle = 'rgba(255,255,255,.14)'; c.fillRect(20, 214, W - 40, 3);
  c.fillStyle = 'rgba(0,0,0,.12)';
  for (let y = 70; y < 200; y += 26) c.fillRect(28, y, W - 56, 4);
  // rivets
  c.fillStyle = '#c4d0f0';
  for (const x of [8, W - 8]) for (const y of [36, 232, 272, 352]) { c.beginPath(); c.arc(x, y, 3.4, 0, 7); c.fill(); }
  // lower access hatch
  c.strokeStyle = 'rgba(0,0,0,.38)'; c.lineWidth = 3; c.strokeRect(24, 266, W - 48, 82);
  c.fillStyle = 'rgba(0,0,0,.3)';
  for (let x = 40; x < W - 36; x += 15) c.fillRect(x, 300, 7, 30);
  // seams between tiles
  c.fillStyle = 'rgba(0,0,0,.45)'; c.fillRect(0, 0, 2.5, H);
  c.fillStyle = 'rgba(255,255,255,.14)'; c.fillRect(2.5, 0, 2, H);
  // a little wear
  for (let i = 0; i < 220; i++) {
    c.fillStyle = hash(i, 7) > 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.07)';
    c.fillRect(hash(i, 1) * W, hash(i, 2) * H, 1 + hash(i, 3) * 3, 1 + hash(i, 4) * 6);
  }
}

function paintCeiling(c: CanvasRenderingContext2D) {
  c.fillStyle = '#1c2444'; c.fillRect(0, 0, 256, 256);
  for (const [x, y] of [[0, 0], [128, 0], [0, 128], [128, 128]]) {
    c.fillStyle = '#2b3560'; c.beginPath(); c.roundRect(x + 5, y + 5, 118, 118, 8); c.fill();
    c.fillStyle = 'rgba(255,255,255,.06)'; c.fillRect(x + 10, y + 10, 108, 4);
    c.fillStyle = 'rgba(0,0,0,.3)';
    for (let k = 0; k < 5; k++) c.fillRect(x + 30, y + 40 + k * 11, 68, 4);
  }
}

/** Which way something mounted here should look, and how far away its wall is. */
function againstWall(x: number, z: number): number {
  let best = Infinity, turn = 0;
  for (const [dx, dz, ry] of [[0, -1, 0], [-1, 0, Math.PI / 2], [1, 0, -Math.PI / 2], [0, 1, Math.PI]] as const) {
    for (let k = 0.2; k < 3; k += 0.2) {
      if (!isWall(Math.floor(x / TILE + dx * k), Math.floor(z / TILE + dz * k))) continue;
      if (k < best) { best = k; turn = ry; }
      break;
    }
  }
  return turn;
}

/** The map view animates what screens show; here it is painted once. */
function paintReadout(c: CanvasRenderingContext2D, d: Decor) {
  if (!['screen', 'ecg', 'wave', 'starmap', 'monitors'].includes(d.kind)) return;
  const rnd = (i: number) => hash(Math.floor(d.seed * 911) + i, i * 3 + 1);
  const panels = d.kind === 'monitors' ? [0, 1, 2].flatMap((i) => [0, 1].map((j) => [d.x + (i * d.w) / 3 + 3, d.y + (j * d.h) / 2 + 3, d.w / 3 - 10, d.h / 2 - 9])) : [[d.x + 5, d.y + 5, d.w - 10, d.h - 10]];
  panels.forEach(([x, y, w, h], n) => {
    const kind = d.kind === 'monitors' ? (n % 3 === 0 ? 'ecg' : n % 3 === 1 ? 'bars' : 'wave') : d.kind === 'screen' ? 'bars' : d.kind;
    c.strokeStyle = 'rgba(120,170,255,.22)';
    c.lineWidth = 0.7;
    for (let k = 1; k < 4; k++) { c.beginPath(); c.moveTo(x, y + (k * h) / 4); c.lineTo(x + w, y + (k * h) / 4); c.stroke(); }
    c.lineWidth = 1.6;
    c.lineJoin = 'round';
    if (kind === 'ecg' || kind === 'wave') {
      c.strokeStyle = kind === 'ecg' ? '#5dff9a' : '#63c7ff';
      c.beginPath();
      for (let i = 0; i <= w; i += 2) {
        const beat = (i + n * 17) % 34;
        const v = kind === 'ecg' ? (beat < 4 ? -0.34 * h : beat < 8 ? 0.22 * h : 0) : Math.sin(i * 0.19 + n) * Math.sin(i * 0.047 + 1) * h * 0.36;
        if (i) c.lineTo(x + i, y + h / 2 + v); else c.moveTo(x, y + h / 2 + v);
      }
      c.stroke();
    } else if (kind === 'bars') {
      const bars = Math.max(3, Math.floor(w / 11));
      for (let i = 0; i < bars; i++) {
        const bh = (0.2 + rnd(i + n * 13) * 0.7) * h * 0.8;
        c.fillStyle = rnd(i + 40 + n) > 0.8 ? '#ffd166' : '#63f7c0';
        c.fillRect(x + 2 + (i * (w - 4)) / bars, y + h - bh - 1, (w - 4) / bars - 2.4, bh);
      }
    }
  });
}

interface DoorModel { door: Door; halves: [Group, Group]; lamp: Mesh; len: number; x: number; z: number }
interface VentModel { id: string; lid: Group }
interface Floor { mesh: Mesh; tex: CanvasTexture; used: number }

export class StationModel {
  readonly group = new Group();
  readonly lamps: Lamp[] = [];
  private ticks: Tick[] = [];
  private owned: { dispose(): void }[] = [];
  private chunks = new Map<number, Group>();
  private floors = new Map<number, Floor>();
  private doors: DoorModel[] = [];
  private vents: VentModel[] = [];
  private fixes: { kind: string; lamp: MeshBasicMaterial }[] = [];
  private frame = 0;

  constructor(private mats: Materials, private detail: Detail, private lang: Lang) {
    this.buildStructure();
    this.buildFurniture();
    this.buildDecor();
    this.buildConsoles();
    this.buildButton();
    this.buildDoors();
    this.buildVents();
    this.group.updateMatrixWorld(true);
  }

  private own<T extends { dispose(): void }>(x: T): T { this.owned.push(x); return x; }

  private chunk(x: number, z: number): { key: number; group: Group } {
    const key = Math.floor(z / CHUNK) * 16 + Math.floor(x / CHUNK);
    let group = this.chunks.get(key);
    if (!group) {
      this.chunks.set(key, (group = new Group()));
      this.group.add(group);
    }
    return { key, group };
  }

  /** Walls with their trim, the ceiling and its lamps. */
  private buildStructure() {
    const plating = this.own(painted(160, 384, paintPlating, this.detail.anisotropy));
    const wallMat = this.own(new MeshStandardMaterial({ map: plating, vertexColors: true, roughness: 0.62, metalness: 0.28, shadowSide: DoubleSide }));
    const faces = new Map<number, { pos: number[]; uv: number[]; nor: number[]; col: number[] }>();
    const trim = new Map<number, Batch>(), over = new Map<number, Batch>();
    const batch = (map: Map<number, Batch>, key: number) => map.get(key) ?? map.set(key, new Batch()).get(key)!;
    const T = TILE;

    for (let ty = 0; ty < GRID_H; ty++) for (let tx = 0; tx < GRID_W; tx++) {
      if (!isWall(tx, ty)) continue;
      for (const [dx, dz, ry] of [[0, 1, 0], [0, -1, Math.PI], [1, 0, Math.PI / 2], [-1, 0, -Math.PI / 2]] as const) {
        if (isWall(tx + dx, ty + dz)) continue;
        const fx = (tx + 0.5 + dx * 0.5) * T, fz = (ty + 0.5 + dz * 0.5) * T;
        const { key } = this.chunk(fx + dx, fz + dz);
        let f = faces.get(key);
        if (!f) faces.set(key, (f = { pos: [], uv: [], nor: [], col: [] }));
        const rx = Math.cos(ry) * (T / 2), rz = -Math.sin(ry) * (T / 2);
        const accent = accentAt(fx + dx * 8, fz + dz * 8);
        const n = parseInt(accent.slice(1), 16);
        // the plating takes on a breath of the room's colour
        const tint = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => 0.82 + (v / 255) * 0.18);
        const corners = [[fx - rx, 0, fz - rz, 0, 0], [fx + rx, 0, fz + rz, 1, 0], [fx + rx, WALL_H, fz + rz, 1, 1], [fx - rx, WALL_H, fz - rz, 0, 1]];
        for (const i of [0, 1, 2, 0, 2, 3]) {
          const [x, y, z, u, v] = corners[i];
          f.pos.push(x, y, z); f.uv.push(u, v); f.nor.push(dx, 0, dz); f.col.push(tint[0], tint[1], tint[2]);
        }
        const b = batch(trim, key);
        b.place(fx, 0, fz, ry, () => {
          b.box(T, 9, 4, 0, 4.5, 2, '#333d62', 'metal', 0);
          b.box(T, 1.4, 4.4, 0, 9.4, 2.2, '#8d99bd', 'metal', 0);
          b.box(T, 3, 3, 0, 36, 1.5, '#8d99bd', 'metal', 0);
          b.box(T, 9, 6, 0, WALL_H - 4.5, 3, '#2c3457', 'metal', 0);
          b.box(T, 2.4, 1.6, 0, WALL_H - 10.4, 1.4, accent, 'glow', 0);
          if ((tx + ty) % 2 === 0) {
            b.box(7, WALL_H - 9, 5, -T / 2, (WALL_H - 9) / 2, 1.5, '#4a5680', 'metal', 0);
            b.box(2, 26, 1.2, -T / 2, 58, 4.4, accent, 'glow', 0);
          }
        });
      }
    }
    for (const [key, f] of faces) {
      const g = this.own(new BufferGeometry());
      g.setAttribute('position', new BufferAttribute(new Float32Array(f.pos), 3));
      g.setAttribute('uv', new BufferAttribute(new Float32Array(f.uv), 2));
      g.setAttribute('normal', new BufferAttribute(new Float32Array(f.nor), 3));
      g.setAttribute('color', new BufferAttribute(new Float32Array(f.col), 3));
      const mesh = new Mesh(g, wallMat);
      mesh.castShadow = mesh.receiveShadow = true;
      this.chunks.get(key)!.add(mesh);
    }

    // lamps on a regular grid and beams between them; neither throws a shadow
    for (let ty = 0; ty < GRID_H; ty++) for (let tx = 0; tx < GRID_W; tx++) {
      if (isWall(tx, ty)) continue;
      const x = (tx + 0.5) * T, z = (ty + 0.5) * T;
      if (tx % 4 === 0) batch(over, this.chunk(x, z).key).box(7, 7, T, x - T / 2, WALL_H - 3.5, z, '#232b4a', 'metal', 0);
      if (tx % 4 !== 2 || ty % 4 !== 2) continue;
      const b = batch(over, this.chunk(x, z).key);
      b.box(34, 4, 16, x, WALL_H - 2, z, '#39436a', 'metal', 0);
      b.box(28, 1.4, 10, x, WALL_H - 4.4, z, '#eaf4ff', 'glow', 0);
      this.lamps.push({ x, z, color: accentAt(x, z) });
    }
    for (const [key, b] of trim) this.weld(b, this.chunks.get(key)!, true);
    for (const [key, b] of over) this.weld(b, this.chunks.get(key)!, false);

    const roof = this.own(painted(256, 256, paintCeiling));
    roof.wrapS = roof.wrapT = RepeatWrapping;
    roof.repeat.set(WORLD_W / 160, WORLD_H / 160);
    const ceiling = new Mesh(this.own(new PlaneGeometry(WORLD_W, WORLD_H)), this.own(new MeshStandardMaterial({ map: roof, roughness: 0.8, metalness: 0.2, emissive: '#10162c' })));
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(WORLD_W / 2, WALL_H, WORLD_H / 2);
    this.group.add(ceiling);
  }

  private weld(b: Batch, into: Group, casts: boolean) {
    for (const mesh of b.build(into, this.mats, casts)) this.own(mesh.geometry);
  }

  private buildFurniture() {
    const batches = new Map<number, Batch>();
    const soft: { key: number; x: number; z: number; w: number; d: number }[] = [];
    for (const p of PROPS) {
      const x = (p.x + p.w / 2) * TILE, z = (p.y + p.h / 2) * TILE;
      const { key, group } = this.chunk(x, z);
      let b = batches.get(key);
      if (!b) batches.set(key, (b = new Batch()));
      const before = group.children.length;
      buildProp(b, p, group, this.mats, this.ticks);
      for (const child of group.children.slice(before)) this.own((child as Mesh).geometry);
      if (p.solid) soft.push({ key, x, z, w: p.w * TILE, d: p.h * TILE });
    }
    for (const [key, b] of batches) this.weld(b, this.chunks.get(key)!, true);

    // a soft contact shadow where furniture meets the floor
    const blur = this.own(painted(128, 128, (c) => {
      c.filter = 'blur(12px)';
      c.fillStyle = 'rgba(0,0,0,.62)';
      c.beginPath(); c.roundRect(22, 22, 84, 84, 18); c.fill();
    }));
    const mat = this.own(new MeshBasicMaterial({ map: blur, transparent: true, depthWrite: false }));
    const plane = this.own(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
    for (const s of soft) {
      const m = new Mesh(plane, mat);
      m.position.set(s.x, 0.5, s.z);
      m.scale.set(s.w * 1.45, 1, s.d * 1.45);
      this.chunks.get(s.key)!.add(m);
    }
  }

  /** Windows, screens, shelves and pipes where the map view paints them. */
  private buildDecor() {
    const list = wallDecor();
    const SIZE = 2048, scale = 2.4;
    const spots = new Map<Decor, [number, number, number, number]>();
    const atlas = this.own(painted(SIZE, SIZE, (c) => {
      let x = 0, y = 0, row = 0;
      for (const d of list) {
        const w = Math.ceil((d.w + 8) * scale), h = Math.ceil((d.h + 8) * scale);
        if (x + w > SIZE) { x = 0; y += row + 6; row = 0; }
        if (y + h > SIZE) break;
        c.save();
        c.translate(x, y);
        c.beginPath(); c.rect(0, 0, w, h); c.clip();
        c.scale(scale, scale);
        c.translate(4 - d.x, 4 - d.y);
        paintDecor(c, d, this.lang);
        paintReadout(c, d);
        c.restore();
        spots.set(d, [x / SIZE, 1 - (y + h) / SIZE, (x + w) / SIZE, 1 - y / SIZE]);
        x += w + 6;
        row = Math.max(row, h);
      }
    }, this.detail.anisotropy));
    const lit = this.own(new MeshStandardMaterial({ map: atlas, roughness: 0.6, metalness: 0.1, alphaTest: 0.5 }));
    const shining = this.own(new MeshBasicMaterial({ map: atlas, alphaTest: 0.5, color: '#dfe6ff' }));

    const batches = new Map<number, Batch>();
    for (const d of list) {
      const row = Math.round((d.y - 16) / TILE) + 1;
      const wall = (row + 1) * TILE, cx = d.x + d.w / 2, w = d.w;
      const { key, group } = this.chunk(cx, wall + 2);
      let b = batches.get(key);
      if (!b) batches.set(key, (b = new Batch()));
      if (this.solidDecor(b, d, cx, wall, w)) continue;
      const uv = spots.get(d);
      if (!uv) continue;
      const glows = ['window', 'screen', 'ecg', 'wave', 'starmap', 'monitors', 'sign'].includes(d.kind);
      const x0 = cx - w / 2 - 4, x1 = cx + w / 2 + 4, y0 = 20, y1 = 20 + d.h + 8, z = wall + 5.6;
      const mesh = new Mesh(this.own(quad([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], uv)), glows ? shining : lit);
      mesh.receiveShadow = !glows;
      group.add(mesh);
      // a deep frame around the picture
      const col = glows ? '#59668f' : '#46527c';
      b.box(w - 2, d.h - 2, 5, cx, (y0 + y1) / 2, wall + 2.5, col, 'metal', 0);
      if (d.kind === 'window') {
        for (const [bw, bh, x, y] of [[w + 4, 5, cx, y0 + 4], [w + 4, 5, cx, y1 - 4], [5, d.h + 4, cx - w / 2 - 1, (y0 + y1) / 2], [5, d.h + 4, cx + w / 2 + 1, (y0 + y1) / 2]]) b.box(bw, bh, 9, x, y, wall + 4.5, '#8a97bd', 'metal', 1.5);
        b.box(w + 8, 3, 13, cx, y0, wall + 6.5, '#a9b6da', 'metal', 1);
      }
    }
    for (const [key, b] of batches) this.weld(b, this.chunks.get(key)!, true);
  }

  /** The fittings that stand out from the wall as real shapes. Returns false for flat ones. */
  private solidDecor(b: Batch, d: Decor, cx: number, wall: number, w: number): boolean {
    const rnd = (i: number) => hash(Math.floor(d.seed * 997) + i, i * 13 + 5);
    const shelf = (y: number) => {
      b.box(w, 3, 14, cx, y, wall + 7, '#56628a', 'metal', 0.8);
      for (const x of [cx - w / 2 + 3, cx + w / 2 - 3]) b.box(2.4, 9, 11, x, y - 5, wall + 5.5, '#3f4a6e', 'metal', 0);
    };
    const cols = ['#ff7a88', '#ffd166', '#63c7ff', '#7dffb2', '#c59bff', '#e8edf7'];
    switch (d.kind) {
      case 'pipes':
        for (const [y, r, col] of [[66, 5.5, '#c46a3f'], [49, 4.4, '#8b97ad'], [34, 3.4, '#5f8a75']] as const) {
          b.cyl(r, r, w + 8, cx, y, wall + r + 5, col, 'metal', { rz: Math.PI / 2 }, 14);
          for (let x = cx - w / 2 + 8; x < cx + w / 2; x += 34) {
            b.cyl(r + 1.6, r + 1.6, 4, x, y, wall + r + 5, '#5d6680', 'metal', { rz: Math.PI / 2 }, 14);
            b.box(3, 3, r + 5, x + 8, y, wall + (r + 5) / 2, '#3f4a6e', 'metal', 0);
          }
        }
        b.ring(8, 1.8, cx - w * 0.2 + rnd(1) * w * 0.4, 66, wall + 17, '#d9534f', 'gloss', { rx: -Math.PI / 2 });
        return true;
      case 'shelf': case 'books': case 'flasks':
        for (const y of [30, 56]) {
          shelf(y);
          for (let x = cx - w / 2 + 6, i = y; x < cx + w / 2 - 6; i++) {
            const col = cols[Math.floor(rnd(i) * cols.length)];
            if (d.kind === 'books') {
              const bw = 2.6 + rnd(i + 3) * 2.4, bh = 11 + rnd(i + 7) * 7;
              b.box(bw, bh, 10, x, y + 1.5 + bh / 2, wall + 7, col, 'matte', 0.6, { rz: rnd(i + 9) > 0.88 ? -0.25 : 0 });
              x += bw + 0.8;
            } else if (d.kind === 'flasks') {
              b.cyl(1.4, 4.6, 8, x + 2, y + 5.5, wall + 8, '#dff2ff', 'glass');
              b.cyl(2.4, 4, 4, x + 2, y + 3.8, wall + 8, col, 'glow');
              b.cyl(1.4, 1.4, 5, x + 2, y + 11.5, wall + 8, '#dff2ff', 'glass');
              x += 12 + rnd(i + 2) * 4;
            } else {
              const bw = 7 + rnd(i + 1) * 9;
              if (rnd(i + 2) > 0.5) b.box(bw, 7 + rnd(i + 4) * 9, 10, x + bw / 2, y + 1.5 + (7 + rnd(i + 4) * 9) / 2, wall + 7, col, 'matte', 1.2);
              else b.cyl(4.2, 4.2, 10, x + 4.2, y + 6.5, wall + 7, col, 'gloss');
              x += bw + 3;
            }
          }
        }
        return true;
      case 'tools':
        b.box(w, 48, 3, cx, 48, wall + 1.5, '#8a6f45', 'matte', 1);
        for (let i = 0, x = cx - w / 2 + 10; x < cx + w / 2 - 8; i++, x += 14) {
          const y = 40 + rnd(i) * 20;
          b.rod([x, y - 9, wall + 5], [x, y + 7, wall + 5], 1.6, i % 2 ? '#d9e2f2' : '#d9534f');
          if (i % 3 === 0) b.box(11, 5, 5, x, y + 9, wall + 5.5, '#3f4a6e', 'metal', 1);
          else if (i % 3 === 1) b.ring(4, 1.4, x, y + 10, wall + 5, '#d9e2f2', 'metal', { rx: -Math.PI / 2 });
          else b.box(8, 9, 2, x, y - 11, wall + 4.5, '#ffd166', 'matte', 0.6);
        }
        return true;
      case 'medcab':
        b.box(w * 0.9, 40, 9, cx, 50, wall + 4.5, '#dbe3f3', 'matte', 2);
        for (const s of [-1, 1]) {
          b.box(w * 0.4, 34, 1, cx + s * w * 0.215, 50, wall + 9.6, '#9fc7e8', 'gloss', 0);
          b.box(2, 9, 2, cx + s * 3.5, 50, wall + 10.4, '#39436a', 'metal', 0.6);
        }
        b.box(13, 4, 0.8, cx, 66, wall + 9.9, '#ff4d5e', 'glow', 0);
        b.box(4, 11, 0.8, cx, 66, wall + 9.9, '#ff4d5e', 'glow', 0);
        return true;
      case 'o2':
        for (let x = cx - w / 2 + 14; x < cx + w / 2 - 6; x += 24) {
          b.cyl(8.5, 8.5, 40, x, 44, wall + 10, '#6fb7d8', 'metal');
          b.dome(8.5, x, 64, wall + 10, '#6fb7d8', 'metal', { sy: 0.7 });
          b.cyl(9.2, 9.2, 4, x, 33, wall + 10, '#2f5a75', 'metal');
          b.cyl(9.2, 9.2, 4, x, 55, wall + 10, '#2f5a75', 'metal');
          b.cyl(2, 2, 7, x, 73, wall + 10, '#8d99bd', 'metal');
        }
        b.box(w, 4, 4, cx, 76, wall + 4, '#8d99bd', 'metal', 0.8);
        return true;
      case 'grille':
        b.box(w, 38, 4, cx, 48, wall + 2, '#59668f', 'metal', 1.5);
        b.box(w - 7, 31, 1, cx, 48, wall + 4.3, '#0e1428', 'matte', 0);
        for (let y = 36; y <= 62; y += 6.4) b.box(w - 8, 2.2, 3, cx, y, wall + 5.4, '#8d99bd', 'metal', 0, { rx: 0.5 });
        return true;
      case 'lamp':
        b.box(16, 26, 4, cx, 56, wall + 2, '#46527c', 'metal', 1.5);
        b.box(9, 19, 4, cx, 56, wall + 5.5, '#e8f4ff', 'glow', 3);
        for (const y of [46, 66]) b.box(14, 3, 8, cx, y, wall + 6, '#8d99bd', 'metal', 1);
        return true;
      case 'growlamp':
        b.box(w, 6, 12, cx, 70, wall + 6, '#46527c', 'metal', 2);
        b.box(w - 8, 2, 8, cx, 66.4, wall + 7, '#e58bff', 'glow', 0);
        for (const x of [cx - w / 2 + 5, cx + w / 2 - 5]) b.rod([x, 72, wall + 8], [x, 82, wall + 2], 1.2, '#8d99bd');
        return true;
      default:
        return false;
    }
  }

  private buildConsoles() {
    const screens = new Map<string, Material>();
    const screen = (type: string) => {
      let m = screens.get(type);
      if (!m) {
        // the same little picture as on the map, cut out of the drawing
        const tex = this.own(painted(136, 84, (c) => { c.scale(4, 4); paintConsole(c, 17, 30, type); }, this.detail.anisotropy));
        screens.set(type, (m = this.own(new MeshBasicMaterial({ map: tex, toneMapped: false }))));
      }
      return m;
    };
    const batches = new Map<number, Batch>();
    const batch = (key: number) => batches.get(key) ?? batches.set(key, new Batch()).get(key)!;
    for (const s of STATIONS) {
      if (s.type === 'scan') continue;
      const turn = againstWall(s.x, s.y);
      const { key, group } = this.chunk(s.x, s.y);
      const b = batch(key);
      b.place(s.x, 0, s.y, turn, () => {
        b.box(22, 3, 18, 0, 1.5, -10, INK, 'metal', 1);
        b.box(11, 24, 9, 0, 14, -12, '#46527c', 'metal', 2);
        b.box(32, 5, 19, 0, 27, -8, '#6a78a6', 'metal', 2);
        b.box(24, 1.2, 7, 0, 30, -2, '#242b47', 'matte', 0.5);
        for (let i = 0; i < 5; i++) b.box(3, 0.8, 3, -9 + i * 4.5, 30.8, -2, i === 4 ? '#7dffb2' : '#9aa7c4', i === 4 ? 'glow' : 'matte', 0);
        b.box(34, 22, 4, 0, 40, -15, '#6a78a6', 'metal', 2, { rx: -0.26 });
        b.box(20, 1, 0.8, 0, 24.2, 1.8, '#63c7ff', 'glow', 0);
      });
      const face = new Mesh(this.own(new PlaneGeometry(29, 18)), screen(s.type));
      face.position.set(s.x - Math.sin(turn) * 12.7, 40, s.y - Math.cos(turn) * 12.7);
      face.rotation.set(-0.26, turn, 0, 'YXZ');
      group.add(face);
    }
    for (const f of FIX_STATIONS) {
      const turn = againstWall(f.x, f.y);
      const { key, group } = this.chunk(f.x, f.y);
      const b = batch(key);
      b.place(f.x, 0, f.y, turn, () => {
        b.box(7, 30, 7, 0, 15, -14, '#46527c', 'metal', 1);
        b.box(34, 28, 10, 0, 39, -14, '#8a3b4e', 'metal', 2.5);
        b.box(26, 18, 1, 0, 40, -8.6, '#2a0f19', 'gloss', 0);
        for (let i = 0; i < 3; i++) {
          b.box(3, 9, 2, -8 + i * 8, 41, -7.6, '#d9e2f2', 'metal', 0.8);
          b.ball(2, -8 + i * 8, 46 - i * 3, -6.6, '#ffb000', 'gloss');
        }
        for (let i = 0; i < 6; i++) b.box(4.4, 3.4, 0.6, -12.5 + i * 5, 27, -8.8, i % 2 ? '#ffb000' : INK, 'matte', 0);
        b.cyl(4.6, 4.6, 2.6, 0, 54.2, -14, '#39436a', 'metal');
      });
      const lamp = this.own(new MeshBasicMaterial({ color: '#ffb000', toneMapped: false }));
      const bulb = new Mesh(this.own(new CylinderGeometry(3.4, 3.8, 5, 14)), lamp);
      bulb.position.set(f.x - Math.sin(turn) * 14, 57.6, f.y - Math.cos(turn) * 14);
      group.add(bulb);
      this.fixes.push({ kind: f.kind, lamp });
    }
    for (const [key, b] of batches) this.weld(b, this.chunks.get(key)!, true);
  }

  private buildButton() {
    const { group } = this.chunk(BUTTON.x, BUTTON.y);
    const b = new Batch();
    const y = TABLE_TOP;
    b.cyl(14, 16, 4, BUTTON.x, y + 2, BUTTON.y, '#39436a', 'metal', undefined, 32);
    b.ring(12.6, 1, BUTTON.x, y + 4.4, BUTTON.y, '#ffd166', 'glow');
    b.cyl(10, 10, 3, BUTTON.x, y + 5, BUTTON.y, '#8d1f2e', 'gloss', undefined, 28);
    b.dome(9, BUTTON.x, y + 6.4, BUTTON.y, '#ff3b4c', 'gloss', { sy: 0.75 });
    b.dome(15, BUTTON.x, y + 4, BUTTON.y, '#bfe4ff', 'glass', { sy: 0.9 });
    this.weld(b, group, true);
  }

  private buildDoors() {
    for (const door of DOORS) {
      const [tx, ty] = door.tiles[0];
      const len = door.tiles.length * TILE;
      const x = door.vertical ? (tx + 0.5) * TILE : tx * TILE + len / 2;
      const z = door.vertical ? ty * TILE + len / 2 : (ty + 0.5) * TILE;
      const turn = door.vertical ? -Math.PI / 2 : 0;       // local x runs along the doorway
      const { group } = this.chunk(x, z);
      const frame = new Batch();
      frame.place(x, 0, z, turn, () => {
        for (const s of [-1, 1]) {
          frame.box(7, WALL_H, 20, s * (len / 2 - 3.5), WALL_H / 2, 0, '#56628a', 'metal', 2);
          frame.box(2.4, WALL_H - 22, 2, s * (len / 2 - 7.6), WALL_H / 2 - 6, 9, '#ffb000', 'glow', 0);
          frame.box(2.4, WALL_H - 22, 2, s * (len / 2 - 7.6), WALL_H / 2 - 6, -9, '#ffb000', 'glow', 0);
        }
        frame.box(len, 13, 20, 0, WALL_H - 6.5, 0, '#4a5680', 'metal', 2);
        for (let i = 0; i < Math.floor(len / 11); i++) for (const s of [-1, 1]) frame.box(5.5, 9, 0.8, -len / 2 + 9 + i * 11, WALL_H - 6.5, s * 10.3, i % 2 ? INK : '#ffb000', 'matte', 0, { rz: 0.5 });
      });
      this.weld(frame, group, true);

      const halves = [-1, 1].map((s) => {
        const half = new Group();
        const b = new Batch();
        const w = len / 2;
        b.box(w, WALL_H - 13, 8, 0, (WALL_H - 13) / 2, 0, '#8d99bd', 'metal', 1.6);
        for (const face of [-1, 1]) {
          b.box(w - 12, 26, 1.6, 0, 60, face * 4.4, '#67739c', 'metal', 0.6);
          b.box(w - 12, 22, 1.6, 0, 17, face * 4.4, '#67739c', 'metal', 0.6);
          b.box(w, 9, 1.2, 0, 37, face * 4.5, '#ffb000', 'matte', 0);
          for (let k = -w / 2 + 6; k < w / 2 - 4; k += 14) b.box(5, 11.4, 0.6, k, 37, face * 5.2, INK, 'matte', 0, { rz: -0.6 });
          b.box(w * 0.42, 4, 0.8, 0, 66, face * 5.4, '#9be7ff', 'glow', 0);
        }
        b.box(3, WALL_H - 13, 10, -s * (w / 2 - 1.5), (WALL_H - 13) / 2, 0, INK, 'matte', 0);
        this.weld(b, half, true);
        half.rotation.y = turn;
        half.visible = false;
        group.add(half);
        return half;
      }) as [Group, Group];

      const lampMat = this.own(new MeshBasicMaterial({ color: '#7dffb2', toneMapped: false }));
      const lamp = new Mesh(this.own(new CylinderGeometry(2.6, 2.6, 22, 10)), lampMat);
      lamp.rotation.set(door.vertical ? Math.PI / 2 : 0, 0, door.vertical ? 0 : Math.PI / 2);
      lamp.position.set(x, WALL_H - 15, z);
      group.add(lamp);
      this.doors.push({ door, halves, lamp, len, x, z });
    }
  }

  private buildVents() {
    const hole = this.own(new MeshBasicMaterial({ color: '#05070e' }));
    const plane = this.own(new PlaneGeometry(38, 28).rotateX(-Math.PI / 2));
    for (const v of VENTS) {
      const { group } = this.chunk(v.x, v.y);
      const frame = new Batch();
      frame.box(48, 2.4, 4, v.x, 1.2, v.y - 17, '#8d99bd', 'metal', 0.8);
      frame.box(48, 2.4, 4, v.x, 1.2, v.y + 17, '#8d99bd', 'metal', 0.8);
      for (const s of [-1, 1]) frame.box(5, 2.4, 30, v.x + s * 21.5, 1.2, v.y, '#8d99bd', 'metal', 0.8);
      for (const x of [-21, 21]) for (const z of [-17, 17]) frame.ball(1.4, v.x + x, 2.6, v.y + z, '#d9e2f2', 'metal');
      this.weld(frame, group, true);
      const dark = new Mesh(plane, hole);
      dark.position.set(v.x, 0.9, v.y);
      group.add(dark);
      const lid = new Group();
      const b = new Batch();
      for (let i = 0; i < 5; i++) b.box(38, 1.8, 3.4, 0, 0, 3 + i * 6, '#6a78a6', 'metal', 0);
      for (const x of [-18, 18]) b.box(3, 2, 28, x, 0, 15, '#56628a', 'metal', 0);
      this.weld(b, lid, true);
      lid.position.set(v.x, 1.9, v.y - 15);
      group.add(lid);
      this.vents.push({ id: v.id, lid });
    }
  }

  /** Paint the floor tiles in sight and forget the ones left behind. */
  floor(px: number, pz: number, far: number) {
    this.frame++;
    let painted_ = 0;
    for (let j = 0; j < Math.ceil(WORLD_H / CHUNK); j++) for (let i = 0; i < Math.ceil(WORLD_W / CHUNK); i++) {
      const nx = Math.max(i * CHUNK, Math.min(px, (i + 1) * CHUNK)), nz = Math.max(j * CHUNK, Math.min(pz, (j + 1) * CHUNK));
      const d = Math.hypot(nx - px, nz - pz);
      const key = j * 16 + i;
      const chunk = this.chunks.get(key);
      if (chunk) chunk.visible = d < far + 60;
      let f = this.floors.get(key);
      if (d > far + 60) { if (f) f.mesh.visible = false; continue; }
      if (!f) {
        // painting is slow: one new tile per frame, except right around you
        if (d > 200 && painted_++ > 0) continue;
        if (this.floors.size >= 12) for (const [k, old] of this.floors) if (old.used < this.frame - 1) { this.dropFloor(old); this.floors.delete(k); break; }
        f = this.paintFloor(i, j);
        this.floors.set(key, f);
      }
      f.used = this.frame;
      f.mesh.visible = true;
    }
  }

  private paintFloor(i: number, j: number): Floor {
    const size = this.detail.floor;
    const tex = painted(size, size, (c) => {
      c.fillStyle = '#0d1226'; c.fillRect(0, 0, size, size);
      c.scale(size / CHUNK, size / CHUNK);
      c.translate(-i * CHUNK, -j * CHUNK);
      paintStatic(c, i * CHUNK, j * CHUNK, CHUNK, CHUNK, (r) => roomName(r.id, this.lang), this.lang, true);
    }, this.detail.anisotropy);
    const geo = quad([[i * CHUNK, 0, (j + 1) * CHUNK], [(i + 1) * CHUNK, 0, (j + 1) * CHUNK], [(i + 1) * CHUNK, 0, j * CHUNK], [i * CHUNK, 0, j * CHUNK]], [0, 0, 1, 1]);
    const mesh = new Mesh(geo, new MeshStandardMaterial({ map: tex, roughness: 0.56, metalness: 0.16 }));
    mesh.material.color.setScalar(1.4);       // the drawing is dark on its own; lit, it may be brighter
    mesh.receiveShadow = true;
    mesh.updateMatrixWorld();
    this.group.add(mesh);
    return { mesh, tex, used: this.frame };
  }

  private dropFloor(f: Floor) {
    this.group.remove(f.mesh);
    f.mesh.geometry.dispose();
    (f.mesh.material as Material).dispose();
    f.tex.dispose();
  }

  /** Everything that moves: fans, doors, vent lids and warning lamps. */
  update(time: number, dt: number, v: View, r: Renderer) {
    for (const tick of this.ticks) tick(time);
    for (const d of this.doors) {
      const shut = r.doorProgress(d.door.id, v.closedDoors.includes(d.door.room), dt);
      const quarter = d.len / 4, travel = d.len / 2;
      d.halves.forEach((half, i) => {
        half.visible = shut > 0.02;
        const s = i === 0 ? -1 : 1;
        const along = s * (d.len / 2 + quarter - travel * shut);
        half.position.set(d.x + (d.door.vertical ? 0 : along), 0, d.z + (d.door.vertical ? along : 0));
      });
      (d.lamp.material as MeshBasicMaterial).color.set(shut > 0.02 ? '#ff4d5e' : '#7dffb2');
    }
    for (const q of this.vents) {
      const left = r.ventPop.get(q.id) ?? 0;
      q.lid.rotation.x = left > 0 ? -Math.sin((1 - left / 0.6) * Math.PI) * 1.5 : 0;
    }
    for (const f of this.fixes) {
      const on = v.sabotage?.kind === f.kind;
      f.lamp.color.set(on ? (Math.sin(time * 9) > 0 ? '#ff2d45' : '#5a0f1a') : '#ffb000');
    }
  }

  dispose() {
    for (const f of this.floors.values()) this.dropFloor(f);
    this.floors.clear();
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
  }
}
