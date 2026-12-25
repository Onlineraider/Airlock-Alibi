// Set dressing for Meridian Station: what hangs on the walls and what lies on the
// floor. None of it blocks movement. The wall layout is shared with the animation
// layer so moving parts sit exactly on their painted frames.
import { CORRIDORS, GRID_H, GRID_W, ROOMS, TILE, roomName, type Room } from '../../shared/map';
import { baseGrid, WALL } from '../../shared/nav';
import type { Lang } from '../../shared/types';

type C = CanvasRenderingContext2D;

export const isWall = (x: number, y: number) => x < 0 || y < 0 || x >= GRID_W || y >= GRID_H || baseGrid[y * GRID_W + x] === WALL;
/** A wall tile whose front we see (floor directly below it). */
export const isFace = (x: number, y: number) => isWall(x, y) && !isWall(x, y + 1);
/** Fronts with solid wall above are drawn two tiles high. */
export const isTall = (x: number, y: number) => isFace(x, y) && isWall(x, y - 1) && y > 0;

export function hash(x: number, y: number) {
  let h = (x * 374761393 + y * 668265263) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h >>> 8) / 16777216;
}

export type DecorKind =
  | 'window' | 'screen' | 'ecg' | 'wave' | 'starmap' | 'monitors' | 'pipes' | 'gauges' | 'grille' | 'poster' | 'shelf' | 'flasks' | 'books'
  | 'tools' | 'medcab' | 'hazard' | 'fusebox' | 'whiteboard' | 'growlamp' | 'o2' | 'clock' | 'lamp' | 'sign';

export interface Decor { kind: DecorKind; x: number; y: number; w: number; h: number; seed: number; room: string; label?: [string, number]; }

const WIDTH: Record<DecorKind, number> = {
  window: 3, screen: 2, ecg: 2, wave: 2, starmap: 2, monitors: 3, pipes: 3, gauges: 2, grille: 1, poster: 1, shelf: 2, flasks: 2, books: 2,
  tools: 3, medcab: 2, hazard: 1, fusebox: 1, whiteboard: 3, growlamp: 2, o2: 2, clock: 1, lamp: 1, sign: 3,
};

const THEMES: Record<string, DecorKind[]> = {
  atrium: ['window', 'screen', 'clock', 'window', 'poster', 'lamp'],
  medbay: ['medcab', 'ecg', 'shelf', 'lamp'],
  engine: ['pipes', 'gauges', 'hazard', 'pipes', 'grille'],
  reactor: ['hazard', 'gauges', 'pipes', 'screen'],
  workshop: ['tools', 'shelf', 'poster', 'grille'],
  security: ['monitors', 'lamp', 'monitors'],
  power: ['fusebox', 'hazard', 'gauges', 'fusebox', 'grille'],
  cargo: ['shelf', 'grille', 'poster', 'shelf', 'lamp'],
  lab: ['whiteboard', 'flasks', 'screen', 'lamp'],
  garden: ['growlamp', 'window', 'growlamp', 'shelf'],
  oxygen: ['o2', 'gauges', 'grille', 'o2'],
  observatory: ['window', 'starmap', 'window'],
  bridge: ['window', 'window', 'screen', 'window'],
  quarters: ['window', 'books', 'poster', 'lamp', 'poster'],
  comms: ['wave', 'starmap', 'gauges', 'wave'],
};

/** Contiguous stretches of tall wall front in one tile row. */
function runs(row: number, from: number, to: number): [number, number][] {
  const out: [number, number][] = [];
  let start = -1;
  for (let x = from; x <= to; x++) {
    const ok = x < to && isTall(x, row);
    if (ok && start < 0) start = x;
    if (!ok && start >= 0) { out.push([start, x - start]); start = -1; }
  }
  return out;
}

let cache: Decor[] | null = null;

export function wallDecor(): Decor[] {
  if (cache) return cache;
  const out: Decor[] = [];
  const add = (kind: DecorKind, tx: number, row: number, tiles: number, room: string, label?: [string, number]) =>
    out.push({ kind, x: tx * TILE + 4, y: (row - 1) * TILE + 16, w: tiles * TILE - 8, h: 2 * TILE - 30, seed: hash(tx, row), room, label });

  for (const r of ROOMS) {
    const theme = THEMES[r.id] ?? ['lamp'];
    let n = 0;
    for (const [start, len] of runs(r.y - 1, r.x, r.x + r.w)) {
      // choose what fits, then spread it evenly along this piece of wall
      const picks: DecorKind[] = [];
      let used = 0;
      for (let tries = 0; tries < 12; tries++) {
        const kind = theme[n % theme.length];
        const need = Math.min(WIDTH[kind], len) + (picks.length ? 0.5 : 0);
        if (used + need > len) break;
        picks.push(kind);
        used += need;
        n++;
      }
      const gap = (len - picks.reduce((a, k) => a + Math.min(WIDTH[k], len), 0)) / (picks.length + 1);
      let at = start + gap;
      for (const kind of picks) {
        const w = Math.min(WIDTH[kind], len);
        add(kind, at, r.y - 1, w, r.id);
        at += w + gap;
      }
    }
  }

  // way-finding signs above the sideways corridors
  for (const c of CORRIDORS) {
    if (c.w < c.h) continue;
    const near = (x: number) => ROOMS.find((r) => x >= r.x && x < r.x + r.w && c.y + 1 >= r.y && c.y + 1 < r.y + r.h);
    const left = near(c.x - 1), right = near(c.x + c.w);
    const [start, len] = runs(c.y - 1, c.x, c.x + c.w).sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
    if (len < 3 || !left || !right) continue;
    if (len >= 6) {
      // long room names get a wider board where the wall allows it
      const sw = len >= 7 ? 3.3 : 2.8;
      add('sign', start + 0.1, c.y - 1, sw, 'hall', [left.id, -1]);
      add('sign', start + len - sw - 0.1, c.y - 1, sw, 'hall', [right.id, 1]);
    } else add('lamp', start + len / 2 - 0.5, c.y - 1, 1, 'hall');
  }
  return (cache = out);
}

// ------------------------------------------------------------ painting walls

const INK = '#0b1020';
function box(c: C, x: number, y: number, w: number, h: number, r: number, fill: string, stroke: string | null = INK, lw = 2) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fillStyle = fill;
  c.fill();
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); }
}
function dot(c: C, x: number, y: number, r: number, fill: string, stroke: string | null = null) {
  c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fillStyle = fill; c.fill();
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = 2; c.stroke(); }
}

/** The plain two-tile wall front; row is the tile whose floor lies below. */
export function paintTallWall(c: C, tx: number, row: number) {
  const x = tx * TILE, y = (row - 1) * TILE, h = TILE * 2;
  const g = c.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, '#46527a'); g.addColorStop(1, '#5b698f');
  c.fillStyle = g; c.fillRect(x, y, TILE, h);
  c.fillStyle = '#151b31'; c.fillRect(x, y, TILE, 7);
  c.fillStyle = '#7f8ebb'; c.fillRect(x, y + 7, TILE, 3);
  // panel seams and rivets
  c.fillStyle = 'rgba(0,0,0,.22)'; c.fillRect(x, y + 10, 2, h - 20);
  c.fillStyle = 'rgba(255,255,255,.07)'; c.fillRect(x + 2, y + 10, 2, h - 20);
  c.fillStyle = 'rgba(10,14,30,.55)';
  c.fillRect(x + 6, y + 15, 3, 3); c.fillRect(x + TILE - 8, y + 15, 3, 3);
  // wainscot and skirting
  c.fillStyle = 'rgba(0,0,0,.2)'; c.fillRect(x, y + h - 22, TILE, 15);
  c.fillStyle = 'rgba(255,255,255,.1)'; c.fillRect(x, y + h - 23, TILE, 2);
  c.fillStyle = '#2b3350'; c.fillRect(x, y + h - 8, TILE, 8);
  c.fillStyle = INK; c.fillRect(x, y + h - 1.5, TILE, 1.5);
}

export function paintDecor(c: C, d: Decor, lang: Lang) {
  const { x, y, w, h } = d;
  const cx = x + w / 2, cy = y + h / 2;
  const rnd = (i: number) => hash(Math.floor(d.seed * 1000) + i, i * 7 + 3);
  c.save();
  switch (d.kind) {
    case 'window': {
      box(c, x, y - 2, w, h + 4, 14, '#8a97bd', INK, 2.5);
      c.beginPath(); c.roundRect(x + 5, y + 3, w - 10, h - 6, 10); c.clip();
      const g = c.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, '#060a1c'); g.addColorStop(1, '#1b1747');
      c.fillStyle = g; c.fillRect(x, y, w, h);
      for (let i = 0; i < w / 6; i++) { c.fillStyle = `rgba(255,255,255,${0.25 + rnd(i) * 0.7})`; const s = rnd(i + 90) > 0.9 ? 2 : 1; c.fillRect(x + rnd(i + 30) * w, y + rnd(i + 60) * h, s, s); }
      if (d.seed > 0.45) {
        const px = x + w * (0.2 + rnd(5) * 0.6), py = y + h + 14;
        const p = c.createRadialGradient(px - 10, py - 30, 4, px, py, 44);
        p.addColorStop(0, rnd(7) > 0.5 ? '#ffb37a' : '#8fd4ff'); p.addColorStop(1, '#2a2160');
        dot(c, px, py, 42, '#2a2160'); c.fillStyle = p; c.beginPath(); c.arc(px, py, 42, 0, 7); c.fill();
      }
      c.fillStyle = 'rgba(255,255,255,.1)';
      c.beginPath(); c.moveTo(x + 10, y + h); c.lineTo(x + 34, y); c.lineTo(x + 46, y); c.lineTo(x + 22, y + h); c.fill();
      c.restore(); c.save();
      c.fillStyle = '#8a97bd';
      for (let i = 1; i < Math.round(w / 56); i++) c.fillRect(x + (i * w) / Math.round(w / 56) - 2, y, 4, h);
      break;
    }
    case 'screen': case 'ecg': case 'wave': case 'starmap': case 'monitors': {
      const n = d.kind === 'monitors' ? 3 : 1;
      const rows = d.kind === 'monitors' ? 2 : 1;
      for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) {
        const sw = w / n - (n > 1 ? 4 : 0), sh = h / rows - (rows > 1 ? 3 : 0);
        const px = x + i * (w / n), py = y + j * (h / rows);
        box(c, px, py, sw, sh, 5, '#59668f');
        box(c, px + 3, py + 3, sw - 6, sh - 6, 3, d.kind === 'ecg' ? '#062016' : '#07182c', null);
      }
      if (d.kind === 'starmap') {
        c.strokeStyle = 'rgba(183,164,255,.55)'; c.lineWidth = 1;
        const pts = [0, 1, 2, 3, 4, 5].map((i) => [x + 9 + rnd(i) * (w - 18), y + 9 + rnd(i + 11) * (h - 18)]);
        c.beginPath(); pts.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py))); c.stroke();
        for (const [px, py] of pts) dot(c, px, py, 2.2, '#e9e4ff');
      }
      break;
    }
    case 'pipes': {
      for (const [dy, col, th] of [[6, '#c46a3f', 11], [23, '#8b97ad', 9], [37, '#5f8a75', 7]] as const) {
        box(c, x - 4, y + dy, w + 8, th, th / 2, col);
        c.fillStyle = 'rgba(255,255,255,.28)'; c.fillRect(x, y + dy + 2, w, 2);
        for (let i = 16; i < w; i += 38) box(c, x + i, y + dy - 2, 7, th + 4, 2, '#5d6680');
      }
      const vx = x + w * (0.3 + rnd(1) * 0.4);
      dot(c, vx, y + 11, 10, '#d9534f', INK);
      c.strokeStyle = '#2a0d10'; c.lineWidth = 2;
      for (let k = 0; k < 3; k++) { const a = (k * Math.PI) / 3; c.beginPath(); c.moveTo(vx - Math.cos(a) * 8, y + 11 - Math.sin(a) * 8); c.lineTo(vx + Math.cos(a) * 8, y + 11 + Math.sin(a) * 8); c.stroke(); }
      break;
    }
    case 'gauges':
      box(c, x, y, w, h, 7, '#39436a');
      for (let i = 0; i < 2; i++) {
        const px = x + w * (0.27 + i * 0.46);
        dot(c, px, cy - 4, 15, '#e8edf7', INK);
        c.strokeStyle = '#d9534f'; c.lineWidth = 3; c.beginPath(); c.arc(px, cy - 4, 11, -0.7, 0.45); c.stroke();
        c.fillStyle = INK;
        for (let k = 0; k <= 6; k++) { const a = Math.PI * (0.8 + k * 0.23); c.fillRect(px + Math.cos(a) * 11 - 1, cy - 4 + Math.sin(a) * 11 - 1, 2, 2); }
        box(c, px - 10, y + h - 10, 20, 5, 2, '#141b30', null);
      }
      break;
    case 'grille':
      box(c, x + 2, y + 6, w - 4, h - 14, 5, '#1b2138');
      c.fillStyle = '#56628a';
      for (let j = y + 12; j < y + h - 12; j += 7) c.fillRect(x + 7, j, w - 14, 3);
      break;
    case 'poster': {
      const col = ['#e0764f', '#4fb6b0', '#c59bff', '#ffd166'][Math.floor(rnd(2) * 4)];
      c.translate(cx, cy); c.rotate((rnd(3) - 0.5) * 0.08);
      box(c, -14, -23, 28, 46, 2, col);
      box(c, -10, -19, 20, 24, 1, '#f4ead8', null);
      dot(c, 0, -10, 6 + rnd(4) * 2, '#2a3352');
      c.fillStyle = col; c.fillRect(-6, -8, 12, 3);
      c.fillStyle = '#1b2137'; c.fillRect(-9, 9, 18, 3); c.fillRect(-9, 15, 12, 3);
      break;
    }
    case 'shelf': case 'flasks': case 'books':
      for (let j = 0; j < 2; j++) {
        const base = y + 20 + j * 27;
        for (let px = x + 5; px < x + w - 12; ) {
          const v = rnd(Math.floor(px) + j * 100);
          if (d.kind === 'books') { const bw = 4 + v * 5; box(c, px, base - 14 - v * 7, bw, 14 + v * 7, 1, ['#d9534f', '#4f86c6', '#e0a96d', '#7bbf6a', '#c59bff'][Math.floor(v * 4.99)], INK, 1.2); px += bw + 1; }
          else if (d.kind === 'flasks') {
            const col = ['#c59bff', '#6fe3d0', '#ff8a8a', '#ffd166'][Math.floor(v * 3.99)];
            c.fillStyle = 'rgba(220,235,255,.35)'; c.beginPath(); c.moveTo(px + 4, base - 19); c.lineTo(px + 8, base - 19); c.lineTo(px + 8, base - 11); c.lineTo(px + 12, base); c.lineTo(px, base); c.lineTo(px + 4, base - 11); c.closePath(); c.fill(); c.strokeStyle = INK; c.lineWidth = 1.4; c.stroke();
            c.fillStyle = col; c.beginPath(); c.moveTo(px + 2.5, base - 5 - v * 3); c.lineTo(px + 9.5, base - 5 - v * 3); c.lineTo(px + 11, base - 1); c.lineTo(px + 1, base - 1); c.fill();
            px += 17;
          } else { const bw = 13 + v * 12; box(c, px, base - 12 - v * 9, bw, 12 + v * 9, 2, ['#b7824a', '#5d7fa8', '#7a8a5c', '#8d6b86'][Math.floor(v * 3.99)], INK, 1.5); c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(px + 3, base - 7, bw - 6, 2); px += bw + 4; }
        }
        box(c, x, base, w, 5, 1, '#9aa6c9', INK, 1.5);
      }
      break;
    case 'tools': {
      box(c, x, y, w, h, 5, '#a98554');
      c.fillStyle = 'rgba(0,0,0,.25)';
      for (let j = y + 7; j < y + h - 4; j += 9) for (let i = x + 7; i < x + w - 4; i += 9) c.fillRect(i, j, 2, 2);
      c.strokeStyle = '#39436a'; c.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const px = x + 16 + i * ((w - 32) / 3);
        c.lineWidth = 5; c.beginPath(); c.moveTo(px, y + 14); c.lineTo(px, y + h - 10); c.stroke();
        if (i % 3 === 0) { c.lineWidth = 4; c.beginPath(); c.arc(px, y + 12, 6, 0.6, Math.PI * 2 - 0.6); c.stroke(); }
        else if (i % 3 === 1) box(c, px - 10, y + 7, 20, 9, 2, '#c7cfdd');
        else { c.lineWidth = 2; c.strokeStyle = '#d9534f'; c.beginPath(); c.moveTo(px, y + h - 22); c.lineTo(px, y + h - 9); c.stroke(); c.strokeStyle = '#39436a'; }
      }
      break;
    }
    case 'medcab':
      box(c, x, y, w, h, 6, '#e8edf7');
      c.fillStyle = '#9fb0d3'; c.fillRect(cx - 1, y + 3, 2, h - 6);
      dot(c, x + w * 0.27, cy, 12, '#ffffff', INK);
      c.fillStyle = '#e5484d'; c.fillRect(x + w * 0.27 - 3, cy - 9, 6, 18); c.fillRect(x + w * 0.27 - 9, cy - 3, 18, 6);
      for (let i = 0; i < 3; i++) box(c, x + w * 0.58 + i * 9, y + 14 + (i % 2) * 18, 7, 13, 2, ['#6fe3d0', '#ffd166', '#ff8a8a'][i], INK, 1.2);
      break;
    case 'hazard':
      c.beginPath(); c.moveTo(cx, y + 6); c.lineTo(cx + 17, y + h - 8); c.lineTo(cx - 17, y + h - 8); c.closePath();
      c.fillStyle = '#ffd23f'; c.fill(); c.strokeStyle = INK; c.lineWidth = 3; c.stroke();
      c.fillStyle = INK; c.fillRect(cx - 2.5, y + 19, 5, 13); c.fillRect(cx - 2.5, y + 35, 5, 5);
      break;
    case 'fusebox':
      box(c, x + 1, y + 2, w - 2, h - 4, 5, '#8d93ab');
      box(c, x + 6, y + 8, w - 12, 18, 2, '#1b2137', null);
      for (let i = 0; i < 3; i++) { c.fillStyle = rnd(i) > 0.4 ? '#7dffb2' : '#ff6b6b'; c.fillRect(x + 9 + i * 7, y + 12, 4, 4); }
      c.fillStyle = '#ffd23f'; c.beginPath(); c.moveTo(cx + 3, y + 29); c.lineTo(cx - 6, y + 40); c.lineTo(cx, y + 40); c.lineTo(cx - 3, y + 48); c.lineTo(cx + 7, y + 36); c.lineTo(cx + 1, y + 36); c.closePath(); c.fill(); c.strokeStyle = INK; c.lineWidth = 1.5; c.stroke();
      break;
    case 'whiteboard':
      box(c, x, y, w, h, 4, '#f2f5fb', '#5d6a90', 3);
      c.strokeStyle = '#3b6fe8'; c.lineWidth = 1.6;
      for (let j = 0; j < 3; j++) { c.beginPath(); for (let i = 0; i < 9; i++) c.lineTo(x + 8 + i * 6, y + 11 + j * 11 + (rnd(i + j * 20) - 0.5) * 5); c.stroke(); }
      c.strokeStyle = '#d9534f'; c.beginPath(); c.arc(x + w - 27, cy, 13, 0, 7); c.moveTo(x + w - 40, cy); c.lineTo(x + w - 14, cy); c.moveTo(x + w - 27, cy - 13); c.lineTo(x + w - 18, cy + 9); c.stroke();
      break;
    case 'growlamp':
      box(c, x, y + 2, w, 12, 5, '#3a4468');
      box(c, x + 5, y + 11, w - 10, 6, 3, '#e58bff', null);
      c.strokeStyle = '#4fae5a'; c.lineWidth = 2.5;
      for (let i = 8; i < w - 6; i += 12) {
        const len = 10 + rnd(i) * 22;
        c.beginPath(); c.moveTo(x + i, y + h); c.quadraticCurveTo(x + i + 5, y + h - len / 2, x + i + (rnd(i + 2) - 0.5) * 9, y + h - len); c.stroke();
        dot(c, x + i + (rnd(i + 2) - 0.5) * 9, y + h - len, 3.5, rnd(i + 4) > 0.75 ? '#ff6b8a' : '#8be06a');
      }
      break;
    case 'o2':
      for (let i = 0; i < 3; i++) {
        const px = x + 5 + i * ((w - 10) / 3);
        box(c, px + 2, y + 8, (w - 10) / 3 - 6, h - 12, 9, '#6fb7d8');
        box(c, px + 8, y + 2, (w - 10) / 3 - 18, 8, 2, '#c7cfdd');
        c.fillStyle = 'rgba(255,255,255,.4)'; c.fillRect(px + 5, y + 14, 3, h - 24);
      }
      box(c, x, cy + 6, w, 5, 2, '#39436a', null);
      break;
    case 'clock':
      dot(c, cx, cy, 17, '#e8edf7', INK);
      c.fillStyle = INK;
      for (let k = 0; k < 12; k++) { const a = (k * Math.PI) / 6; c.fillRect(cx + Math.cos(a) * 13 - 1, cy + Math.sin(a) * 13 - 1, 2, 2); }
      break;
    case 'lamp':
      box(c, cx - 15, y, 30, 11, 4, '#3a4468');
      box(c, cx - 11, y + 6, 22, 7, 3, '#dff3ff', null);
      break;
    case 'sign': {
      const [room, dir] = d.label!;
      box(c, x, y + 8, w, h - 18, 7, '#141b30', '#ffb000', 2);
      let name = roomName(room, lang);
      c.fillStyle = '#ffd98a';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      let size = 17;
      do c.font = `600 ${size--}px Oxanium, system-ui, sans-serif`; while (c.measureText(name).width > w - 32 && size > 8);
      c.fillText(name, cx + (dir < 0 ? 9 : -9), y + h / 2);
      const ax = dir < 0 ? x + 13 : x + w - 13;
      c.beginPath(); c.moveTo(ax + 6 * dir, y + h / 2); c.lineTo(ax - 4 * dir, y + h / 2 - 7); c.lineTo(ax - 4 * dir, y + h / 2 + 7); c.closePath(); c.fill();
      name = '';
      break;
    }
  }
  c.restore();
}

// ------------------------------------------------------------ painting floors

function ringAt(c: C, x: number, y: number, r: number, color: string, lw: number, dash?: number[]) {
  c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.strokeStyle = color; c.lineWidth = lw;
  if (dash) c.setLineDash(dash);
  c.stroke(); c.setLineDash([]);
}
function path(c: C, pts: [number, number][], color: string, lw: number, dash?: number[]) {
  c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x * TILE, y * TILE) : c.moveTo(x * TILE, y * TILE)));
  c.strokeStyle = color; c.lineWidth = lw; c.lineJoin = 'round'; c.lineCap = 'round';
  if (dash) c.setLineDash(dash);
  c.stroke(); c.setLineDash([]);
}

/** Room-specific floor art, painted under the furniture. Coordinates in tiles. */
export function floorDecals(c: C, r: Room) {
  const T = TILE, X = r.x * T, Y = r.y * T, W = r.w * T, H = r.h * T;
  c.save();
  c.beginPath(); c.rect(X, Y, W, H); c.clip();

  // wear: scratches, chips and small stains everywhere
  for (let ty = r.y; ty < r.y + r.h; ty++) for (let tx = r.x; tx < r.x + r.w; tx++) {
    const v = hash(tx * 13 + 1, ty * 17 + 5);
    const px = tx * T + hash(tx, ty * 3) * 30, py = ty * T + hash(tx * 5, ty) * 30;
    if (v > 0.93) path(c, [[px / T, py / T], [(px + 9 + v * 7) / T, (py + 3) / T]], 'rgba(255,255,255,.1)', 1.2);
    else if (v > 0.89) { c.fillStyle = 'rgba(0,0,0,.17)'; c.beginPath(); c.ellipse(px, py, 5 + (v - 0.89) * 200, 4, v * 9, 0, 7); c.fill(); }
    else if (v < 0.025) { c.fillStyle = 'rgba(0,0,0,.3)'; c.fillRect(px, py, 3, 3); c.fillStyle = 'rgba(255,255,255,.14)'; c.fillRect(px + 8, py + 6, 3, 2); }
  }

  switch (r.id) {
    case 'atrium': {
      const cx = 42 * T, cy = 11 * T;
      ringAt(c, cx, cy, 150, 'rgba(127,178,255,.22)', 16);
      ringAt(c, cx, cy, 176, 'rgba(127,178,255,.16)', 3, [10, 14]);
      ringAt(c, cx, cy, 122, 'rgba(127,178,255,.3)', 2);
      for (let i = 0; i < 24; i++) { const a = (i * Math.PI) / 12; path(c, [[(cx + Math.cos(a) * 142) / T, (cy + Math.sin(a) * 142) / T], [(cx + Math.cos(a) * 158) / T, (cy + Math.sin(a) * 158) / T]], 'rgba(220,235,255,.3)', 2); }
      for (const [a, b] of [[[34, 12], [38.2, 12]], [[45.8, 12], [50, 12]], [[42, 14.9], [42, 18]]] as [number, number][][]) path(c, [a, b], 'rgba(255,200,90,.45)', 8, [14, 12]);
      break;
    }
    case 'medbay': {
      const cx = 24.6 * T, cy = 11.6 * T;
      c.fillStyle = 'rgba(111,227,208,.14)';
      c.fillRect(cx - 26, cy - 78, 52, 156); c.fillRect(cx - 78, cy - 26, 156, 52);
      for (const y of [10.1, 14.8]) path(c, [[20, y], [23.4, y]], 'rgba(230,250,255,.5)', 3, [6, 7]);
      ringAt(c, 26 * T, 13 * T, 50, 'rgba(111,227,208,.45)', 3, [9, 8]);
      break;
    }
    case 'engine':
      for (const [x, y, rad] of [[14.6, 10.9, 26], [11.3, 11.4, 17], [15.8, 7.2, 13]]) { c.fillStyle = 'rgba(12,8,10,.33)'; c.beginPath(); c.ellipse(x * T, y * T, rad, rad * 0.62, x, 0, 7); c.fill(); }
      for (const [x, y, w, h] of [[9.65, 6.65, 4.7, 3.7], [9.65, 11.65, 4.7, 2.7]]) { c.strokeStyle = 'rgba(255,190,40,.55)'; c.lineWidth = 4; c.setLineDash([14, 9]); c.strokeRect(x * T, y * T, w * T, h * T); c.setLineDash([]); }
      path(c, [[14, 8], [15.6, 8], [15.6, 6], [17.2, 6]], '#2b1f27', 9);
      path(c, [[14, 8], [15.6, 8], [15.6, 6], [17.2, 6]], '#8b6a55', 4);
      path(c, [[14, 13], [16.6, 13], [16.6, 9], [17.4, 9]], '#2b1f27', 9);
      path(c, [[14, 13], [16.6, 13], [16.6, 9], [17.4, 9]], '#7d86a0', 4);
      break;
    case 'reactor': {
      const cx = 7.5 * T, cy = 28 * T;
      c.save(); c.translate(cx, cy); c.scale(1, 1.18);
      ringAt(c, 0, 0, 108, 'rgba(255,190,40,.4)', 14);
      ringAt(c, 0, 0, 108, 'rgba(20,18,30,.75)', 14, [13, 15]);
      ringAt(c, 0, 0, 130, 'rgba(95,208,255,.25)', 3);
      c.restore();
      c.fillStyle = 'rgba(95,208,255,.16)';
      for (let k = 0; k < 3; k++) { c.beginPath(); c.moveTo(7.5 * T, 33 * T); c.arc(7.5 * T, 33 * T, 40, k * 2.094 - 1.57 - 0.5, k * 2.094 - 1.57 + 0.5); c.fill(); }
      dot(c, 7.5 * T, 33 * T, 9, 'rgba(95,208,255,.25)');
      for (const y of [23, 33]) { path(c, [[5, y], [6, y], [6.6, y === 23 ? 26 : 30]], '#121a30', 8); path(c, [[5, y], [6, y], [6.6, y === 23 ? 26 : 30]], '#3f8fd0', 3); }
      break;
    }
    case 'workshop':
      for (let i = 0; i < 260; i++) { c.fillStyle = 'rgba(214,170,100,.28)'; c.fillRect((8.2 + hash(i, 1) * 4.6) * T, (46.4 + hash(i, 2) * 2.4) * T, 2.5, 2.5); }
      for (const [x, y, a] of [[11.4, 47.3, 0.5], [15.2, 45.4, 2.3], [9.6, 44.2, 1.2]]) { c.save(); c.translate(x * T, y * T); c.rotate(a); c.fillStyle = '#aeb6c9'; c.fillRect(-13, -3, 26, 6); ringAt(c, 15, 0, 5, '#aeb6c9', 4); c.restore(); }
      ringAt(c, 13 * T, 42.6 * T, 17, 'rgba(0,0,0,.45)', 4);
      for (let k = -10; k <= 10; k += 6) path(c, [[(13 * T - 13) / T, (42.6 * T + k) / T], [(13 * T + 13) / T, (42.6 * T + k) / T]], 'rgba(0,0,0,.4)', 2);
      break;
    case 'security':
      c.fillStyle = 'rgba(150,40,55,.42)'; c.fillRect(20.6 * T, 24.6 * T, 5 * T, 5.2 * T);
      c.strokeStyle = 'rgba(255,170,120,.35)'; c.lineWidth = 3; c.strokeRect(20.6 * T + 8, 24.6 * T + 8, 5 * T - 16, 5.2 * T - 16);
      path(c, [[24.5, 24], [24.5, 27], [28, 27.6]], '#14182a', 6);
      break;
    case 'power':
      for (const [pts, col] of [[[[23.9, 47], [25, 47], [25, 45.5], [25.5, 39.2]], '#ffe45e'], [[[27, 47], [26.2, 47], [26.2, 45], [28.6, 40.6]], '#63c7ff'], [[[21.6, 46], [21.6, 43], [21.7, 40.5]], '#ff6b6b']] as [[number, number][], string][]) { path(c, pts, '#14141f', 9); path(c, pts, col, 3); }
      for (const [x, y] of [[20.9, 39.8], [24.7, 38.8]]) { c.fillStyle = 'rgba(10,10,18,.45)'; c.fillRect(x * T, y * T, 1.7 * T, 1.1 * T); }
      break;
    case 'cargo': {
      c.font = '800 26px Oxanium, system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      for (const [n, x, y] of [[1, 35.7, 39.7], [2, 42.7, 40.7], [3, 36.7, 47.7], [4, 44.7, 48.7]]) {
        const w = n === 1 ? 3.6 : n === 3 ? 4.6 : 2.6, hh = n === 1 ? 3.6 : n === 3 ? 3.6 : 2.6;
        c.strokeStyle = 'rgba(255,190,40,.4)'; c.lineWidth = 3; c.setLineDash([12, 8]); c.strokeRect(x * T, y * T, w * T, hh * T); c.setLineDash([]);
        c.fillStyle = 'rgba(255,205,90,.4)'; c.fillText(`0${n}`, (x + w - 0.6) * T, (y + hh - 0.45) * T);
      }
      for (const off of [0, 0.55]) path(c, [[34, 44.6 + off], [39, 44.6 + off], [41, 46 + off], [48, 46 + off]], 'rgba(0,0,0,.22)', 7, [5, 4]);
      break;
    }
    case 'lab':
      for (const pts of [[[37, 25], [38.5, 25], [39.5, 26]], [[48, 29], [44, 29], [43, 28]], [[41, 31], [41, 29.5], [39.5, 28.5]], [[45, 25], [43.5, 25], [42, 26]], [[46, 31], [46, 27], [48, 27]]] as [number, number][][]) {
        path(c, pts, 'rgba(197,155,255,.28)', 4);
        const [x, y] = pts[pts.length - 1];
        dot(c, x * T, y * T, 5, 'rgba(197,155,255,.45)');
      }
      break;
    case 'garden': {
      for (const x of [60.6, 64.3]) {
        c.fillStyle = '#1d3b46'; c.fillRect(x * T, 5.6 * T, 0.5 * T, 7 * T);
        c.fillStyle = 'rgba(120,220,255,.35)'; c.fillRect(x * T + 5, 5.6 * T, 3, 7 * T);
        for (let y = 6; y < 12.6; y += 0.45) path(c, [[x, y], [x + 0.5, y]], 'rgba(10,20,20,.5)', 2);
      }
      for (const [x, y] of [[57, 13], [58.1, 12.7], [59.2, 13.1], [60.3, 13.4], [61.4, 13], [62.5, 13.4], [57.2, 4.9], [57, 6], [57.3, 7.2], [57, 8.5]]) { c.fillStyle = 'rgba(190,200,175,.35)'; c.beginPath(); c.ellipse(x * T, y * T, 15, 11, x + y, 0, 7); c.fill(); }
      for (let i = 0; i < 90; i++) { c.fillStyle = hash(i, 9) > 0.5 ? 'rgba(139,224,106,.35)' : 'rgba(224,200,100,.25)'; c.beginPath(); c.ellipse((56 + hash(i, 3) * 12) * T, (4 + hash(i, 4) * 11) * T, 4.5, 2.2, i, 0, 7); c.fill(); }
      break;
    }
    case 'oxygen':
      for (const pts of [[[56, 24], [56, 27], [58, 29]], [[62, 30], [62, 26], [60.5, 24]]] as [number, number][][]) { path(c, pts, '#1a2a3c', 13); path(c, pts, '#7cc4e0', 6); path(c, pts, 'rgba(255,255,255,.35)', 2, [2, 14]); }
      ringAt(c, 58 * T, 30 * T, 54, 'rgba(155,231,255,.3)', 3, [5, 6]);
      break;
    case 'observatory': {
      const cx = 76.5 * T, cy = 10 * T;
      for (const [rad, a] of [[112, 0.3], [78, 0.2], [142, 0.18]]) ringAt(c, cx, cy, rad, `rgba(183,164,255,${a})`, 2);
      const pts: [number, number][] = [[73.4, 7.6], [74.6, 6.4], [76.2, 6.9], [75.4, 12.6], [77.3, 13.4], [78.8, 8.2], [79.6, 6.3]];
      path(c, pts, 'rgba(215,205,255,.22)', 1.5);
      for (const [x, y] of pts) dot(c, x * T, y * T, 3.5, 'rgba(235,230,255,.6)');
      break;
    }
    case 'bridge': {
      c.fillStyle = 'rgba(30,70,130,.45)'; c.fillRect(67 * T, 27.1 * T, 10 * T, 1.9 * T);
      for (const y of [27.25, 28.85]) path(c, [[67, y], [77, y]], 'rgba(99,199,255,.5)', 3);
      const cx = 72 * T, cy = 28 * T;
      for (const rad of [78, 96]) ringAt(c, cx, cy, rad, 'rgba(99,199,255,.35)', 3);
      c.fillStyle = 'rgba(99,199,255,.3)';
      for (let k = 0; k < 4; k++) { c.save(); c.translate(cx, cy); c.rotate((k * Math.PI) / 2); c.beginPath(); c.moveTo(0, -104); c.lineTo(13, -76); c.lineTo(-13, -76); c.fill(); c.restore(); }
      break;
    }
    case 'quarters':
      c.fillStyle = '#7a3b46'; c.beginPath(); c.roundRect(71.4 * T, 41.8 * T, 5.4 * T, 5.6 * T, 14); c.fill();
      c.strokeStyle = 'rgba(255,200,150,.45)'; c.lineWidth = 4; c.strokeRect(71.4 * T + 10, 41.8 * T + 10, 5.4 * T - 20, 5.6 * T - 20);
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { c.save(); c.translate((72.3 + i * 1.2) * T, (42.8 + j * 1.2) * T); c.rotate(Math.PI / 4); c.fillStyle = 'rgba(255,200,150,.2)'; c.fillRect(-7, -7, 14, 14); c.restore(); }
      for (const [x, y] of [[73, 48.4], [73.3, 48.5], [77.6, 44.3], [77.95, 44.45]]) { c.fillStyle = '#e8d8c0'; c.beginPath(); c.ellipse(x * T, y * T, 5, 10, 0.2, 0, 7); c.fill(); }
      for (const [x, y, col] of [[77.2, 47.2, '#4f86c6'], [70.6, 44.6, '#d9534f']] as const) { c.save(); c.translate(x * T, y * T); c.rotate(x); c.fillStyle = col; c.fillRect(-10, -7, 20, 14); c.fillStyle = '#f2e8da'; c.fillRect(-8, 5, 16, 3); c.restore(); }
      break;
    case 'comms': {
      const cx = 58 * T, cy = 45 * T;
      for (let i = 1; i <= 4; i++) ringAt(c, cx, cy, 30 + i * 26, `rgba(125,255,178,${0.3 - i * 0.05})`, 3);
      path(c, [[63.4, 48.5], [60, 48.5], [58.6, 46]], '#10202a', 6);
      path(c, [[55.6, 48.5], [56.5, 48.5], [57.4, 46]], '#10202a', 6);
      break;
    }
  }
  c.restore();
}
