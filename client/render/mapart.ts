// Static artwork of Meridian Station. Painted procedurally into cached chunks.
import { BUTTON, CORRIDORS, DOORS, FIX_STATIONS, GRID_H, GRID_W, PROPS, ROOMS, STATIONS, TILE, VENTS, type Prop, type Room } from '../../shared/map';
import { baseGrid, FLOOR } from '../../shared/nav';
import { floorDecals, hash, isFace, isTall, isWall, paintDecor, paintTallWall, wallDecor } from './decor';
import type { Lang } from '../../shared/types';

type C = CanvasRenderingContext2D;

const structural = (x: number, y: number) => {
  if (!isWall(x, y)) return false;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (!isWall(x + i, y + j)) return true;
  return false;
};

export function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * (1 + f))));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

function box(c: C, x: number, y: number, w: number, h: number, r: number, fill: string, stroke: string | null = '#0b1020', lw = 2.5) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fillStyle = fill;
  c.fill();
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); }
}
function circ(c: C, x: number, y: number, r: number, fill: string, stroke: string | null = '#0b1020', lw = 2.5) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = fill;
  c.fill();
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); }
}
/** A solid object with a lit top face and a darker front, like seen from slightly above. */
function block(c: C, x: number, y: number, w: number, h: number, color: string, depth = 12, r = 6) {
  c.fillStyle = 'rgba(0,0,0,.3)';
  c.beginPath(); c.roundRect(x + 5, y + 7, w, h, r); c.fill();
  box(c, x, y, w, h, r, shade(color, -0.35));
  box(c, x, y - 2, w, Math.max(6, h - depth), r, color);
  c.fillStyle = 'rgba(255,255,255,.12)';
  c.fillRect(x + r, y + 1, w - r * 2, 3);
}

function floorPattern(c: C, r: Room) {
  const x = r.x * TILE, y = r.y * TILE, w = r.w * TILE, h = r.h * TILE;
  c.fillStyle = r.floor;
  c.fillRect(x, y, w, h);
  c.save();
  c.beginPath(); c.rect(x, y, w, h); c.clip();
  const dark = 'rgba(0,0,0,.18)', light = 'rgba(255,255,255,.055)';
  c.lineWidth = 2;
  if (r.style === 'plate') {
    for (let j = 0; j < r.h; j += 2) for (let i = 0; i < r.w; i += 2) {
      const px = x + i * TILE, py = y + j * TILE;
      c.fillStyle = hash(r.x + i, r.y + j) > 0.5 ? light : 'rgba(0,0,0,.05)';
      c.fillRect(px + 2, py + 2, TILE * 2 - 4, TILE * 2 - 4);
      c.fillStyle = dark;
      for (const [a, b] of [[8, 8], [72, 8], [8, 72], [72, 72]]) c.fillRect(px + a - 2, py + b - 2, 4, 4);
    }
  } else if (r.style === 'grid' || r.style === 'clean') {
    const s = r.style === 'clean' ? TILE : TILE;
    for (let j = 0; j < r.h; j++) for (let i = 0; i < r.w; i++) {
      if ((i + j) % 2) { c.fillStyle = r.style === 'clean' ? light : 'rgba(0,0,0,.09)'; c.fillRect(x + i * s, y + j * s, s, s); }
    }
    c.strokeStyle = dark;
    for (let i = 0; i <= r.w; i++) { c.beginPath(); c.moveTo(x + i * TILE, y); c.lineTo(x + i * TILE, y + h); c.stroke(); }
    for (let j = 0; j <= r.h; j++) { c.beginPath(); c.moveTo(x, y + j * TILE); c.lineTo(x + w, y + j * TILE); c.stroke(); }
  } else if (r.style === 'wood') {
    for (let j = 0; j < h / 20; j++) {
      c.fillStyle = hash(j, r.x) > 0.5 ? light : 'rgba(0,0,0,.08)';
      c.fillRect(x, y + j * 20, w, 19);
      c.fillStyle = dark;
      for (let i = (j % 3) * 50; i < w; i += 150) c.fillRect(x + i, y + j * 20, 2, 19);
    }
  } else if (r.style === 'hex') {
    c.strokeStyle = dark;
    const R = 26, dx = R * 1.5, dy = R * Math.sqrt(3);
    for (let i = 0; i * dx < w + R; i++) for (let j = 0; j * dy < h + R; j++) {
      const cx = x + i * dx, cy = y + j * dy + (i % 2 ? dy / 2 : 0);
      c.beginPath();
      for (let k = 0; k < 6; k++) c.lineTo(cx + Math.cos((k * Math.PI) / 3) * R, cy + Math.sin((k * Math.PI) / 3) * R);
      c.closePath(); c.stroke();
      if (hash(i + r.x, j + r.y) > 0.86) { c.fillStyle = light; c.fill(); }
    }
  } else if (r.style === 'grate') {
    c.fillStyle = dark;
    for (let j = 6; j < h; j += 14) for (let i = (j % 28 > 14 ? 10 : 0) + 4; i < w; i += 20) c.fillRect(x + i, y + j, 10, 4);
  } else if (r.style === 'soil') {
    for (let j = 0; j < h; j += 10) for (let i = 0; i < w; i += 10) {
      const v = hash(i + r.x * 7, j + r.y * 7);
      if (v > 0.8) { c.fillStyle = v > 0.93 ? 'rgba(160,230,120,.16)' : dark; c.fillRect(x + i, y + j, 4, 4); }
    }
  }
  // accent border stripe
  c.strokeStyle = r.accent;
  c.globalAlpha = 0.28;
  c.lineWidth = 4;
  c.strokeRect(x + 14, y + 14, w - 28, h - 28);
  c.globalAlpha = 1;
  c.restore();
}

function lettering(c: C, r: Room, name: string) {
  c.save();
  c.font = `800 ${Math.min(40, (r.w * TILE) / Math.max(7, name.length) * 1.25)}px Oxanium, system-ui, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = r.accent;
  c.globalAlpha = 0.3;
  const cx = (r.x + r.w / 2) * TILE;
  // keep the lettering clear of big machines
  const row: Record<string, number> = { atrium: r.h - 1.6, reactor: r.h - 2.4, engine: 6.1, lab: r.h - 1.5 };
  const cy = (r.y + (row[r.id] ?? r.h / 2)) * TILE;
  c.fillText(name, cx, cy);
  c.restore();
}

/** One piece of furniture, seen from above. */
export function paintProp(c: C, p: Prop) {
  const x = p.x * TILE, y = p.y * TILE, w = p.w * TILE, h = p.h * TILE;
  const cx = x + w / 2, cy = y + h / 2;
  switch (p.kind) {
    case 'table': {
      c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.ellipse(cx + 6, cy + 12, w / 2, h / 2, 0, 0, 7); c.fill();
      circ(c, cx, cy + 6, w / 2 - 2, '#2a3352');
      circ(c, cx, cy - 2, w / 2 - 4, '#c9d4ea');
      circ(c, cx, cy - 2, w / 2 - 22, '#9fb0d3', '#6b7ba6', 3);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        c.fillStyle = '#6b7ba6';
        c.fillRect(cx + Math.cos(a) * 48 - 3, cy - 2 + Math.sin(a) * 48 - 3, 6, 6);
      }
      circ(c, cx, cy - 2, 27, '#ffb000');
      c.save(); c.beginPath(); c.arc(cx, cy - 2, 27, 0, 7); c.clip();
      c.fillStyle = '#1b2137';
      for (let i = -60; i < 60; i += 14) { c.beginPath(); c.moveTo(cx + i, cy - 32); c.lineTo(cx + i + 7, cy - 32); c.lineTo(cx + i - 23, cy + 30); c.lineTo(cx + i - 30, cy + 30); c.fill(); }
      c.restore();
      circ(c, cx, cy - 2, 18, '#7c1d2b');
      circ(c, cx, cy - 6, 16, '#ff4d5e');
      circ(c, cx - 5, cy - 11, 4, 'rgba(255,255,255,.55)', null);
      break;
    }
    case 'smalltable':
      circ(c, cx + 4, cy + 7, w / 2 - 6, 'rgba(0,0,0,.3)', null);
      circ(c, cx, cy + 3, w / 2 - 6, '#3a4468');
      circ(c, cx, cy - 3, w / 2 - 8, '#aebbd9');
      circ(c, cx - 10, cy - 6, 5, '#ff8a5c', null); circ(c, cx + 9, cy + 2, 7, '#e8edf7', null);
      break;
    case 'planter': case 'bed_plants': {
      block(c, x + 2, y + 2, w - 4, h - 4, '#5b4a3a');
      c.fillStyle = '#2e2119'; c.fillRect(x + 8, y + 6, w - 16, h - 22);
      for (let j = 14; j < h - 18; j += 22) for (let i = 16; i < w - 8; i += 22) {
        const v = hash(x + i, y + j);
        for (let k = 0; k < 4; k++) {
          c.fillStyle = ['#4fae5a', '#79d06a', '#37854a', '#8be06a'][k];
          c.beginPath(); c.ellipse(x + i + Math.cos(k * 1.7 + v * 6) * 7, y + j + Math.sin(k * 1.7 + v * 6) * 6, 8, 4.5, k * 1.7 + v * 6, 0, 7); c.fill();
        }
        if (v > 0.7) circ(c, x + i, y + j, 3.5, v > 0.85 ? '#ff6b8a' : '#ffd166', null);
      }
      break;
    }
    case 'bed':
      block(c, x, y + 4, w, h - 6, '#8796ba');
      box(c, x + 8, y + 8, 30, h - 28, 8, '#eef3ff');
      box(c, x + 42, y + 6, w - 48, h - 24, 6, '#4fb6b0');
      break;
    case 'bunk':
      block(c, x + 2, y + 2, w - 4, h - 4, '#7a5a46');
      box(c, x + 8, y + 8, p.w > p.h ? 28 : w - 18, p.w > p.h ? h - 28 : 28, 7, '#f2e8da');
      box(c, p.w > p.h ? x + 40 : x + 8, p.w > p.h ? y + 6 : y + 40, p.w > p.h ? w - 48 : w - 18, p.w > p.h ? h - 24 : h - 60, 6, '#c75b4a');
      break;
    case 'scanner':
      circ(c, cx, cy, w / 2 - 2, '#22384a', '#6fe3d0', 4);
      circ(c, cx, cy, w / 2 - 16, 'rgba(111,227,208,.2)', '#6fe3d0', 2);
      break;
    case 'cabinet': case 'locker': {
      block(c, x + 2, y + 2, w - 4, h - 4, '#6c7a9c');
      const n = Math.max(p.w, p.h);
      for (let i = 0; i < n; i++) {
        const px = p.w > p.h ? x + i * TILE + 8 : x + 8, py = p.w > p.h ? y + 5 : y + i * TILE + 6;
        box(c, px, py, p.w > p.h ? 24 : w - 16, 22, 3, '#aab6d4', '#33405e', 1.5);
        c.fillStyle = '#ff6b6b'; c.fillRect(px + 8, py + 9, 8, 4);
      }
      break;
    }
    case 'turbine': {
      block(c, x + 2, y + 2, w - 4, h - 4, '#6d5a63', 18, 14);
      for (let i = 0; i < 4; i++) box(c, x + 16 + i * 34, y + 6, 14, h - 34, 6, '#8b7380', '#2c2029', 2);
      circ(c, x + w - 18, cy - 8, Math.min(24, h / 3), '#2a2230');
      break;
    }
    case 'pipes':
      for (const [dx, col] of [[6, '#c46a3f'], [20, '#8b97ad']] as const) {
        box(c, x + dx, y, 12, h, 5, col);
        for (let j = 20; j < h; j += 44) box(c, x + dx - 3, y + j, 18, 9, 2, shade(col, -0.25));
      }
      break;
    case 'core':
      c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.roundRect(x + 6, y + 10, w, h, 30); c.fill();
      box(c, x, y, w, h, 30, '#262c45', '#0b1020', 3);
      box(c, x + 12, y + 14, w - 24, h - 28, 22, '#0d2740', '#5fd0ff', 3);
      for (let j = y + 30; j < y + h - 20; j += 26) { c.fillStyle = '#3a466b'; c.fillRect(x + 4, j, w - 8, 7); }
      break;
    case 'coil':
      circ(c, cx + 4, cy + 6, w / 2 - 4, 'rgba(0,0,0,.3)', null);
      for (let r = w / 2 - 6; r > 6; r -= 9) circ(c, cx, cy - 2, r, r % 2 ? '#39486e' : '#5b6d99', '#0b1020', 2);
      circ(c, cx, cy - 2, 7, '#5fd0ff', null);
      break;
    case 'bench': case 'labbench': {
      const col = p.kind === 'bench' ? '#8a6f45' : '#c9d0e6';
      block(c, x, y + 2, w, h - 4, col);
      for (let i = 14; i < w - 24; i += 34) {
        const v = hash(x + i, y);
        if (p.kind === 'labbench') {
          c.fillStyle = v > 0.5 ? '#c59bff' : '#6fe3d0';
          c.beginPath(); c.moveTo(x + i + 6, y + 12); c.lineTo(x + i + 18, y + 38); c.lineTo(x + i - 6, y + 38); c.closePath(); c.fill();
          box(c, x + i + 2, y + 6, 8, 10, 1, '#e8edf7', '#0b1020', 1.5);
        } else {
          box(c, x + i, y + 14 + v * 18, 26, 7, 2, v > 0.5 ? '#b9c2d6' : '#d9534f', '#0b1020', 1.5);
          circ(c, x + i + 4, y + 40 + v * 14, 6, '#6c7a9c', '#0b1020', 1.5);
        }
      }
      break;
    }
    case 'crate': {
      const col = hash(p.x, p.y) > 0.5 ? '#b7824a' : '#5d7fa8';
      block(c, x + 3, y + 3, w - 6, h - 6, col, 16, 5);
      c.strokeStyle = shade(col, -0.45); c.lineWidth = 4;
      c.strokeRect(x + 11, y + 9, w - 22, h - 32);
      c.beginPath(); c.moveTo(x + 11, y + 9); c.lineTo(x + w - 11, y + h - 23); c.stroke();
      break;
    }
    case 'barrel':
      for (const [dx, dy] of [[20, 22], [58, 30], [32, 56]]) {
        circ(c, x + dx + 3, y + dy + 6, 18, 'rgba(0,0,0,.3)', null);
        circ(c, x + dx, y + dy, 18, '#c2562f'); circ(c, x + dx, y + dy - 3, 12, '#e06c3c', '#0b1020', 1.5);
      }
      break;
    case 'lathe':
      block(c, x + 4, y + 4, w - 8, h - 8, '#56708a');
      box(c, x + 14, y + 20, w - 28, 16, 8, '#c7cfdd');
      circ(c, x + 24, y + 62, 13, '#ffd166'); circ(c, x + w - 24, y + 62, 13, '#2a3352');
      break;
    case 'desk': case 'console': {
      block(c, x, y + 2, w, h - 4, '#3f4a6e');
      const horiz = w > h;
      const n = Math.floor((horiz ? w : h) / 44);
      for (let i = 0; i < n; i++) {
        const px = horiz ? x + 8 + i * 44 : x + 7, py = horiz ? y + 3 : y + 8 + i * 44;
        const sw = horiz ? 36 : w - 14, sh = horiz ? Math.min(26, h - 14) : 32;
        box(c, px, py, sw, sh, 3, '#0d2038', '#0b1020', 2);
        c.strokeStyle = hash(i + p.x, p.y) > 0.5 ? '#63f7c0' : '#63c7ff'; c.lineWidth = 2;
        c.beginPath();
        for (let k = 0; k <= 6; k++) c.lineTo(px + 4 + (k * (sw - 8)) / 6, py + 6 + hash(k + i * 9, p.x) * (sh - 12));
        c.stroke();
      }
      break;
    }
    case 'chair': case 'captain':
      circ(c, cx, cy + 4, 17, 'rgba(0,0,0,.28)', null);
      box(c, cx - 15, cy - 14, 30, 30, 10, p.kind === 'captain' ? '#9b3d52' : '#4a5578');
      box(c, cx - 17, cy - 22, 34, 14, 6, p.kind === 'captain' ? '#c14d66' : '#66739c');
      break;
    case 'generator':
      block(c, x + 2, y + 2, w - 4, h - 4, '#78718f', 14, 10);
      for (let i = 0; i < 3; i++) circ(c, x + 24 + i * 36, y + 30, 13, '#2a2b3f', '#ffe45e', 3);
      box(c, x + 8, y + h - 24, w - 16, 7, 2, '#ffe45e', null);
      break;
    case 'cables':
      c.lineWidth = 6; c.lineCap = 'round';
      for (const [k, col] of ['#ff6b6b', '#ffd166', '#63c7ff'].entries()) {
        c.strokeStyle = col; c.globalAlpha = 0.75;
        c.beginPath(); c.moveTo(x, y + 14 + k * 24); c.bezierCurveTo(x + w * 0.3, y - 10 + k * 40, x + w * 0.65, y + h + 10 - k * 30, x + w, y + 20 + k * 18); c.stroke();
      }
      c.globalAlpha = 1;
      break;
    case 'tank': case 'o2tank': {
      const col = p.kind === 'tank' ? '#8a6fd1' : '#6fb7d8';
      circ(c, cx + 5, cy + 8, w / 2 - 6, 'rgba(0,0,0,.3)', null);
      circ(c, cx, cy + 2, w / 2 - 6, shade(col, -0.4));
      circ(c, cx, cy - 6, w / 2 - 10, col);
      circ(c, cx - 9, cy - 15, 7, 'rgba(255,255,255,.45)', null);
      break;
    }
    case 'fan':
      block(c, x + 2, y + 2, w - 4, h - 4, '#54708a');
      circ(c, cx, cy - 4, w / 2 - 12, '#15243a');
      break;
    case 'telescope':
      circ(c, cx, cy + 20, 40, '#3a3f66');
      c.save(); c.translate(cx, cy); c.rotate(-0.7);
      box(c, -18, -34, 92, 36, 14, '#b9b3e8'); box(c, 62, -40, 22, 48, 8, '#7f77bd'); box(c, -30, -26, 18, 20, 5, '#4a4580');
      c.restore();
      break;
    case 'helm':
      block(c, x + 2, y, w - 4, h, '#3c5a82', 14, 18);
      for (let j = 26; j < h - 30; j += 52) {
        box(c, x + 12, y + j, w - 24, 38, 6, '#0c2744', '#63c7ff', 2);
        c.fillStyle = '#63c7ff'; for (let k = 0; k < 4; k++) c.fillRect(x + 18, y + j + 7 + k * 7, 12 + hash(k, j) * 26, 3);
      }
      break;
    case 'sofa':
      block(c, x, y - 2, w, h + 2, '#a4574a', 14, 12);
      for (let i = 0; i < 3; i++) box(c, x + 8 + i * 36, y + 6, 32, 20, 7, '#d0766a', '#5a2c25', 2);
      break;
    case 'antenna':
      circ(c, cx, cy + 6, 34, '#33475c');
      c.strokeStyle = '#d5e2f2'; c.lineWidth = 6;
      c.beginPath(); c.moveTo(cx, cy + 6); c.lineTo(cx + 4, cy - 30); c.stroke();
      c.beginPath(); c.ellipse(cx + 6, cy - 34, 30, 17, -0.4, 0, 7); c.fillStyle = '#8fa6bf'; c.fill(); c.strokeStyle = '#0b1020'; c.lineWidth = 2.5; c.stroke();
      circ(c, cx + 8, cy - 38, 4, '#7dffb2');
      break;
    case 'rack':
      block(c, x + 3, y + 2, w - 6, h - 4, '#2c3450', 10);
      for (let j = 10; j < h - 20; j += 16) {
        box(c, x + 8, y + j, w - 16, 11, 2, '#141b30', null);
        for (let k = 0; k < 3; k++) { c.fillStyle = hash(j, k + p.x) > 0.5 ? '#7dffb2' : '#ffb000'; c.fillRect(x + 12 + k * 8, y + j + 4, 4, 3); }
      }
      break;
    default:
      block(c, x, y, w, h, '#666f88');
  }
}

/** A small terminal whose screen hints at the job it belongs to. */
export function paintConsole(c: C, x: number, y: number, type: string) {
  c.fillStyle = 'rgba(0,0,0,.32)'; c.beginPath(); c.ellipse(x + 3, y + 5, 24, 9, 0, 0, 7); c.fill();
  box(c, x - 8, y - 9, 16, 15, 3, '#39436a');
  box(c, x - 14, y + 2, 28, 6, 3, '#59668f', '#0b1020', 2);
  box(c, x - 22, y - 34, 44, 30, 6, '#6a78a6');
  box(c, x - 17, y - 30, 34, 21, 3, '#0e2a40', '#0b1020', 1.5);
  c.fillStyle = '#7dffb2'; c.fillRect(x + 12, y - 7, 3, 2);
  const cx = x, cy = y - 19.5;
  c.lineCap = 'round';
  const line = (pts: number[], col: string, lw = 2.4) => { c.strokeStyle = col; c.lineWidth = lw; c.beginPath(); for (let i = 0; i < pts.length; i += 2) c.lineTo(cx + pts[i], cy + pts[i + 1]); c.stroke(); };
  switch (type) {
    case 'wires': ['#ff6b6b', '#ffd166', '#63c7ff'].forEach((col, i) => line([-13, -6 + i * 6, -3, -6 + i * 6, 4, -6 + ((i + 1) % 3) * 6, 13, -6 + ((i + 1) % 3) * 6], col)); break;
    case 'download': line([0, -7, 0, 3], '#63f7c0', 3); line([-5, -1, 0, 4, 5, -1], '#63f7c0', 3); line([-9, 7, 9, 7], '#63f7c0'); break;
    case 'upload': line([0, 4, 0, -6], '#63c7ff', 3); line([-5, -2, 0, -7, 5, -2], '#63c7ff', 3); line([-9, 7, 9, 7], '#63c7ff'); break;
    case 'keypad': for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) { c.fillStyle = '#9be7ff'; c.fillRect(cx - 10 + i * 6, cy - 7 + j * 6, 4, 4); } break;
    case 'filter': case 'water': case 'samples': {
      const col = type === 'filter' ? '#9be7ff' : type === 'water' ? '#63c7ff' : '#ff7a88';
      c.fillStyle = col; c.beginPath(); c.moveTo(cx, cy - 8); c.bezierCurveTo(cx + 9, cy + 2, cx + 6, cy + 8, cx, cy + 8); c.bezierCurveTo(cx - 6, cy + 8, cx - 9, cy + 2, cx, cy - 8); c.fill();
      if (type === 'filter') line([-13, 0, -8, 0], col); break;
    }
    case 'calibrate': case 'align': c.strokeStyle = '#ffd166'; c.lineWidth = 2; c.beginPath(); c.arc(cx, cy, 7, 0, 7); c.stroke(); line([-12, 0, 12, 0], '#ffd166', 1.5); line([0, -9, 0, 9], '#ffd166', 1.5); break;
    case 'switches': for (let i = 0; i < 4; i++) { line([-10 + i * 7, -6, -10 + i * 7, 6], '#56628a', 3); c.fillStyle = i % 2 ? '#7dffb2' : '#ffb000'; c.fillRect(cx - 13 + i * 7, cy + (i % 2 ? -7 : 2), 6, 5); } break;
    case 'fuelfill': case 'fuelpour': box(c, cx - 7, cy - 6, 12, 14, 2, '#ff9e5e', null); line([5, -3, 9, -1, 9, 6], '#ff9e5e'); c.fillStyle = '#0e2a40'; c.fillRect(cx - 4, cy - 3, 6, 4); break;
    case 'sort': ['#ff6b6b', '#ffd166', '#7dffb2'].forEach((col, i) => { c.fillStyle = col; c.fillRect(cx - 12 + i * 9, cy - 3 - i * 2, 6, 9 + i * 2); }); break;
    case 'asteroids': c.fillStyle = '#c9a27a'; for (const [dx, dy, r] of [[-7, -2, 4], [4, 3, 5], [8, -5, 2.5]]) { c.beginPath(); c.arc(cx + dx, cy + dy, r, 0, 7); c.fill(); } break;
    case 'swipe': box(c, cx - 10, cy - 7, 20, 13, 2, '#ffd166', null); c.fillStyle = '#0e2a40'; c.fillRect(cx - 10, cy - 4, 20, 3); break;
    default: for (let i = 0; i < 9; i++) { c.fillStyle = i % 4 === 0 ? '#63f7c0' : '#2a4a6a'; c.fillRect(cx - 9 + (i % 3) * 7, cy - 9 + Math.floor(i / 3) * 7, 5, 5); }
  }
}

/** The red box where a sabotage is repaired. */
export function paintPanel(c: C, x: number, y: number) {
  box(c, x - 19, y - 32, 38, 34, 6, '#7a3344');
  box(c, x - 13, y - 26, 26, 17, 3, '#2a0f19', '#0b1020', 1.5);
  circ(c, x, y - 4, 3.5, '#ffb000', null);
}

/**
 * Paint every static element that intersects the given world rectangle.
 * `floorOnly` leaves out walls, furniture and consoles: the first-person view builds those itself.
 */
export function paintStatic(c: C, x0: number, y0: number, w: number, h: number, roomLabel: (r: Room) => string, lang: Lang, floorOnly = false) {
  const hit = (x: number, y: number, rw: number, rh: number, pad = 60) => x < x0 + w + pad && x + rw > x0 - pad && y < y0 + h + pad && y + rh > y0 - pad;

  // engine nozzles sticking out of the hull
  for (const ty of floorOnly ? [] : [7.2, 12.8]) {
    const x = 6 * TILE, y = ty * TILE;
    if (!hit(x - 10, y - 30, 3 * TILE, 60)) continue;
    box(c, x + 16, y - 27, 64, 54, 8, '#3a4468');
    c.beginPath(); c.moveTo(x - 6, y - 24); c.lineTo(x + 24, y - 15); c.lineTo(x + 24, y + 15); c.lineTo(x - 6, y + 24); c.closePath();
    c.fillStyle = '#7d86a0'; c.fill(); c.strokeStyle = '#0b1020'; c.lineWidth = 2.5; c.stroke();
    c.fillStyle = '#56628a'; c.fillRect(x + 6, y - 19, 5, 38);
  }

  for (const r of CORRIDORS) {
    const x = r.x * TILE, y = r.y * TILE, cw = r.w * TILE, ch = r.h * TILE;
    if (!hit(x, y, cw, ch)) continue;
    const horiz = r.w >= r.h;
    const len = horiz ? cw : ch, wid = horiz ? ch : cw;
    c.save();
    c.translate(x, y);
    if (!horiz) { c.transform(0, 1, 1, 0, 0, 0); }    // draw everything as if the corridor ran sideways
    c.fillStyle = '#343c56'; c.fillRect(0, 0, len, wid);
    // raised walkway with tread plates
    c.fillStyle = '#3d4666'; c.fillRect(0, 30, len, wid - 60);
    for (let k = 0; k < len; k += 40) {
      c.fillStyle = 'rgba(0,0,0,.26)'; c.fillRect(k, 30, 2, wid - 60);
      c.fillStyle = 'rgba(255,255,255,.07)'; c.fillRect(k + 2, 30, 2, wid - 60);
      for (let j = 40; j < wid - 40; j += 16) {
        c.save(); c.translate(k + 12 + ((j / 16) % 2) * 14, j); c.rotate(((j / 16) % 2 ? 1 : -1) * 0.7);
        c.fillStyle = 'rgba(255,255,255,.085)'; c.fillRect(-6, -1.5, 12, 3); c.restore();
      }
    }
    // cable channels along both sides
    for (const j of [11, wid - 27]) {
      c.fillStyle = '#1c2238'; c.fillRect(0, j, len, 16);
      c.fillStyle = '#c46a3f'; c.fillRect(0, j + 3, len, 3);
      c.fillStyle = '#4f86c6'; c.fillRect(0, j + 9, len, 3);
      c.fillStyle = '#56628a';
      for (let k = 4; k < len; k += 9) c.fillRect(k, j, 3, 16);
    }
    c.fillStyle = 'rgba(255,176,0,.45)'; c.fillRect(0, 28, len, 3); c.fillRect(0, wid - 31, len, 3);
    c.restore();
  }
  for (const r of ROOMS) {
    if (!hit(r.x * TILE, r.y * TILE, r.w * TILE, r.h * TILE)) continue;
    floorPattern(c, r);
    floorDecals(c, r);
    lettering(c, r, roomLabel(r));
  }

  const tx0 = Math.max(0, Math.floor(x0 / TILE) - 2), tx1 = Math.min(GRID_W - 1, Math.ceil((x0 + w) / TILE) + 2);
  const ty0 = Math.max(0, Math.floor(y0 / TILE) - 2), ty1 = Math.min(GRID_H - 1, Math.ceil((y0 + h) / TILE) + 2);

  // soft shadows that walls cast onto the floor
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
    if (baseGrid[ty * GRID_W + tx] !== FLOOR) continue;
    const x = tx * TILE, y = ty * TILE;
    if (isWall(tx, ty - 1)) {
      const g = c.createLinearGradient(0, y, 0, y + 22);
      g.addColorStop(0, 'rgba(0,0,0,.45)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(x, y, TILE, 22);
    }
    if (isWall(tx - 1, ty)) {
      const g = c.createLinearGradient(x, 0, x + 14, 0);
      g.addColorStop(0, 'rgba(0,0,0,.32)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(x, y, 14, TILE);
    }
  }

  // walls (the margin below also catches tall fronts that reach up into this area)
  for (let ty = ty0; !floorOnly && ty <= Math.min(GRID_H - 1, ty1 + 1); ty++) for (let tx = tx0; tx <= tx1; tx++) {
    if (isTall(tx, ty)) { paintTallWall(c, tx, ty); continue; }
    if (!structural(tx, ty)) continue;
    const x = tx * TILE, y = ty * TILE;
    if (isFace(tx, ty)) {
      // one tile high: not enough solid wall above for a full front
      c.fillStyle = '#55628a'; c.fillRect(x, y, TILE, TILE);
      c.fillStyle = '#6d7ba8'; c.fillRect(x, y, TILE, 9);
      c.fillStyle = '#2b3350'; c.fillRect(x, y + TILE - 7, TILE, 7);
      c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(x, y + 9, 2, TILE - 16);
      c.fillStyle = '#0b1020'; c.fillRect(x, y, TILE, 2); c.fillRect(x, y + TILE - 1, TILE, 2);
    } else {
      c.fillStyle = '#1d2440'; c.fillRect(x, y, TILE, TILE);
      c.fillStyle = '#262e4e'; c.fillRect(x + 5, y + 5, TILE - 10, TILE - 10);
      c.fillStyle = 'rgba(255,255,255,.05)'; c.fillRect(x + 7, y + 7, TILE - 14, 3);
      if (hash(tx, ty) > 0.8) { c.fillStyle = '#3a456d'; c.fillRect(x + 11, y + 14, TILE - 22, 12); c.fillStyle = '#10162a'; c.fillRect(x + 14, y + 17, TILE - 28, 2); c.fillRect(x + 14, y + 22, TILE - 28, 2); }
      c.strokeStyle = '#7685b5'; c.lineWidth = 3;
      c.beginPath();
      if (!isWall(tx, ty - 1)) { c.moveTo(x, y + 1.5); c.lineTo(x + TILE, y + 1.5); }
      if (!isWall(tx - 1, ty)) { c.moveTo(x + 1.5, y); c.lineTo(x + 1.5, y + TILE); }
      if (!isWall(tx + 1, ty)) { c.moveTo(x + TILE - 1.5, y); c.lineTo(x + TILE - 1.5, y + TILE); }
      c.stroke();
    }
  }
  // edges where a tall front ends
  c.fillStyle = '#7685b5';
  for (let ty = ty0; !floorOnly && ty <= Math.min(GRID_H - 1, ty1 + 1); ty++) for (let tx = tx0; tx <= tx1; tx++) {
    if (!isTall(tx, ty)) continue;
    if (!isTall(tx - 1, ty)) c.fillRect(tx * TILE, (ty - 1) * TILE, 3, TILE * 2);
    if (!isTall(tx + 1, ty)) c.fillRect((tx + 1) * TILE - 3, (ty - 1) * TILE, 3, TILE * 2);
  }
  for (const d of floorOnly ? [] : wallDecor()) {
    if (!hit(d.x, d.y, d.w, d.h)) continue;
    paintDecor(c, d, lang);
    if (d.kind === 'lamp' || d.kind === 'growlamp' || d.kind === 'window') {
      // light falling from the fitting onto the floor
      const floor = d.y + d.h + 14;
      const g = c.createRadialGradient(d.x + d.w / 2, floor, 4, d.x + d.w / 2, floor, d.w * 0.75 + 30);
      const tint = d.kind === 'growlamp' ? '229,139,255' : d.kind === 'window' ? '130,160,255' : '190,225,255';
      g.addColorStop(0, `rgba(${tint},.2)`); g.addColorStop(1, `rgba(${tint},0)`);
      c.fillStyle = g;
      c.fillRect(d.x - d.w, floor, d.w * 3, d.w * 0.75 + 30);
    }
  }

  // door thresholds with hazard stripes
  for (const d of DOORS) {
    const [sx, sy] = d.tiles[0];
    const dw = d.vertical ? TILE : d.tiles.length * TILE, dh = d.vertical ? d.tiles.length * TILE : TILE;
    const x = sx * TILE, y = sy * TILE;
    if (!hit(x, y, dw, dh)) continue;
    c.save();
    c.beginPath();
    c.rect(d.vertical ? x + 14 : x, d.vertical ? y : y + 14, d.vertical ? 12 : dw, d.vertical ? dh : 12);
    c.clip();
    c.fillStyle = '#c98e14'; c.fillRect(x, y, dw, dh);
    c.fillStyle = '#1b2137';
    for (let k = -dh; k < dw + dh; k += 18) { c.beginPath(); c.moveTo(x + k, y); c.lineTo(x + k + 9, y); c.lineTo(x + k + 9 - dh, y + dh); c.lineTo(x + k - dh, y + dh); c.fill(); }
    c.restore();
  }

  for (const v of VENTS) {
    if (!hit(v.x - 30, v.y - 30, 60, 60)) continue;
    box(c, v.x - 25, v.y - 19, 50, 38, 6, '#161c30', '#7685b5', 3);
    c.fillStyle = '#56628a';
    for (let k = -13; k <= 9; k += 8) c.fillRect(v.x - 19, v.y + k, 38, 4);
  }

  if (floorOnly) return;

  // task consoles
  for (const s of STATIONS) {
    if (!hit(s.x - 30, s.y - 40, 60, 70) || s.type === 'scan') continue;
    paintConsole(c, s.x, s.y, s.type);
  }
  for (const f of FIX_STATIONS) {
    if (!hit(f.x - 30, f.y - 40, 60, 70)) continue;
    paintPanel(c, f.x, f.y);
  }

  for (const p of PROPS) if (hit(p.x * TILE, p.y * TILE, p.w * TILE, p.h * TILE, 90)) paintProp(c, p);
  void BUTTON;
}
