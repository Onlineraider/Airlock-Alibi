// Everything on the station that moves on its own. Purely decorative: it reads
// nothing but the clock and the public sabotage state, so it can never give
// away what other players are doing.
import { TILE } from '../../shared/map';
import { wallDecor, type Decor } from './decor';

type C = CanvasRenderingContext2D;
type Visible = (x: number, y: number, pad?: number) => boolean;

export interface Ambience { t: number; onScreen: Visible; lightsOut: boolean; alarm: boolean; rich: boolean; }

/** Stable pseudo random number for a moment in time. */
const noise = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

function wallMotion(c: C, d: Decor, a: Ambience) {
  const { x, y, w, h } = d, t = a.t + d.seed * 20;
  const cx = x + w / 2, cy = y + h / 2;
  switch (d.kind) {
    case 'screen': {
      if (a.lightsOut) break;
      for (let i = 0; i < 9; i++) {
        const v = 0.25 + 0.75 * Math.abs(Math.sin(t * 0.9 + i * 1.7));
        c.fillStyle = a.alarm ? '#ff6b6b' : i % 3 ? '#63c7ff' : '#63f7c0';
        c.fillRect(x + 8 + i * ((w - 16) / 9), y + h - 9 - v * (h - 20), (w - 16) / 9 - 3, v * (h - 20));
      }
      break;
    }
    case 'ecg': case 'wave': {
      if (a.lightsOut) break;
      c.strokeStyle = a.alarm ? '#ff6b6b' : '#63f7c0'; c.lineWidth = 2;
      c.beginPath();
      for (let px = 6; px <= w - 6; px += 3) {
        const u = (px / w) * 2 - t * 0.55;
        let v: number;
        if (d.kind === 'ecg') { const k = ((u % 1) + 1) % 1; v = k > 0.42 && k < 0.47 ? -1 : k >= 0.47 && k < 0.53 ? 0.7 : k > 0.66 && k < 0.76 ? -0.25 : 0; }
        else v = Math.sin(u * 13) * 0.5 + Math.sin(u * 29 + t) * 0.3;
        c.lineTo(x + px, cy + v * (h / 2 - 9));
      }
      c.stroke();
      break;
    }
    case 'monitors': {
      if (a.lightsOut) break;
      for (let j = 0; j < 2; j++) for (let i = 0; i < 3; i++) {
        const px = x + i * (w / 3) + 3, py = y + j * (h / 2) + 3, sw = w / 3 - 10, sh = h / 2 - 9;
        const k = Math.floor(t * 0.4 + i * 3 + j);
        c.fillStyle = 'rgba(99,199,255,.14)'; c.fillRect(px, py, sw, sh);
        c.fillStyle = 'rgba(150,215,255,.55)';
        c.fillRect(px + noise(k + i) * (sw - 8), py + noise(k + j * 7) * (sh - 7), 7, 6);
        c.fillStyle = 'rgba(255,255,255,.2)'; c.fillRect(px, py + ((t * 14 + i * 9) % sh), sw, 1.5);
      }
      break;
    }
    case 'starmap':
      c.fillStyle = `rgba(255,255,255,${0.4 + 0.6 * Math.abs(Math.sin(t * 2.3))})`;
      c.beginPath(); c.arc(x + 9 + noise(d.seed) * (w - 18), y + 9 + noise(d.seed * 3) * (h - 18), 3, 0, 7); c.fill();
      break;
    case 'gauges':
      c.strokeStyle = '#0b1020'; c.lineWidth = 2;
      for (let i = 0; i < 2; i++) {
        const px = x + w * (0.27 + i * 0.46);
        const ang = Math.PI * 1.35 + Math.sin(t * (1.3 + i * 0.4)) * 0.5 + Math.sin(t * 7.3) * 0.05 + (a.alarm ? 0.9 : 0);
        c.beginPath(); c.moveTo(px, cy - 4); c.lineTo(px + Math.cos(ang) * 10, cy - 4 + Math.sin(ang) * 10); c.stroke();
      }
      break;
    case 'clock': {
      c.strokeStyle = '#0b1020'; c.lineCap = 'round';
      for (const [len, speed, lw] of [[8, 0.01, 3], [12, 0.105, 2], [13, 6.283 / 60, 1]] as const) {
        const ang = a.t * speed - Math.PI / 2;
        c.lineWidth = lw; c.strokeStyle = lw === 1 ? '#d9534f' : '#0b1020';
        c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len); c.stroke();
      }
      break;
    }
    case 'fusebox':
      for (let i = 0; i < 3; i++) if (Math.sin(t * (3 + i) + i * 2) > 0.3) { c.fillStyle = a.alarm ? '#ffd23f' : '#d8fff0'; c.fillRect(x + 9 + i * 7, y + 12, 4, 4); }
      break;
    case 'window': {
      // a shooting star now and then
      const period = 7 + d.seed * 9, k = (t % period) / 0.7;
      if (k < 1) {
        const n = Math.floor(t / period);
        const px = x + 12 + noise(n + d.seed) * (w - 50) + k * 34, py = y + 6 + noise(n * 3) * (h - 22) + k * 12;
        c.strokeStyle = `rgba(220,240,255,${1 - k})`; c.lineWidth = 1.6;
        c.beginPath(); c.moveTo(px, py); c.lineTo(px - 14, py - 5); c.stroke();
      }
      break;
    }
    case 'growlamp':
      if (a.lightsOut) break;
      c.fillStyle = `rgba(229,139,255,${0.12 + 0.07 * Math.sin(t * 1.4)})`;
      c.beginPath(); c.moveTo(x + 6, y + 17); c.lineTo(x + w - 6, y + 17); c.lineTo(x + w + 6, y + h); c.lineTo(x - 6, y + h); c.fill();
      break;
  }
}

/** Short lived crackle between random points around a centre. */
function crackle(c: C, x: number, y: number, r: number, t: number, seed: number, color: string) {
  const k = Math.floor(t * 14) + seed * 101;
  if (noise(Math.floor(t * 2.2) + seed) < 0.55) return;
  c.strokeStyle = color; c.lineWidth = 1.6;
  for (let i = 0; i < 2; i++) {
    const a = noise(k + i) * 6.28;
    c.beginPath(); c.moveTo(x, y);
    for (let s = 1; s <= 3; s++) c.lineTo(x + (Math.cos(a) * r * s) / 3 + (noise(k + i * 9 + s) - 0.5) * 9, y + (Math.sin(a) * r * s) / 3 + (noise(k + s * 17) - 0.5) * 9);
    c.stroke();
  }
}

function steam(c: C, x: number, y: number, t: number, seed: number, dx: number) {
  const phase = (t * 0.45 + seed) % 2.6;
  if (phase > 1.2) return;
  for (let i = 0; i < 5; i++) {
    const k = phase - i * 0.13;
    if (k < 0 || k > 1) continue;
    c.fillStyle = `rgba(205,215,235,${0.2 * (1 - k)})`;
    c.beginPath(); c.arc(x + dx * k * 46 + Math.sin(k * 9 + i) * 4, y - k * 30, 4 + k * 11, 0, 7); c.fill();
  }
}

export function drawAmbient(c: C, a: Ambience) {
  const { t, onScreen, rich } = a;
  const T = TILE;
  c.save();
  for (const d of wallDecor()) if (onScreen(d.x + d.w / 2, d.y + d.h / 2, d.w)) wallMotion(c, d, a);

  // engine thrusters outside the hull
  for (const [i, ty] of [7.2, 12.8].entries()) {
    const x = 5.9 * T, y = ty * T;
    if (!onScreen(x, y, 160)) continue;
    const len = 62 + Math.sin(t * 31 + i) * 9 + Math.sin(t * 13) * 6;
    for (const [color, k] of [['rgba(70,130,255,.32)', 1], ['rgba(110,210,255,.55)', 0.66], ['rgba(235,250,255,.9)', 0.32]] as const) {
      c.fillStyle = color;
      c.beginPath(); c.moveTo(x, y - 15 * k); c.quadraticCurveTo(x - len * k * 0.7, y - 10 * k, x - len * k * 1.35, y); c.quadraticCurveTo(x - len * k * 0.7, y + 10 * k, x, y + 15 * k); c.fill();
    }
  }

  // reactor coils arc, faster when the core is in trouble
  for (const [i, ty] of [23, 33].entries()) if (onScreen(4 * T, ty * T)) crackle(c, 4 * T, ty * T - 2, a.alarm ? 46 : 30, t * (a.alarm ? 1.7 : 1), i + 1, '#bff0ff');
  // generators spit sparks
  for (const [i, tx] of [22.5, 28.5].entries()) if (onScreen(tx * T, 46.6 * T)) crackle(c, tx * T + 18, 46.3 * T, 17, t, i + 5, '#fff3a0');

  // bubbles in the lab tanks
  for (const [i, [tx, ty]] of ([[46, 24], [38, 30]] as const).entries()) {
    if (!onScreen(tx * T, ty * T)) continue;
    for (let n = 0; n < 6; n++) {
      const k = (t * 0.5 + n / 6 + i * 0.3) % 1;
      c.fillStyle = `rgba(235,225,255,${0.75 * (1 - k)})`;
      c.beginPath(); c.arc(tx * T + Math.sin(n * 2.4 + t) * 13, ty * T + 14 - k * 34, 1.5 + (n % 3), 0, 7); c.fill();
    }
  }

  if (rich) {
    // leaking steam
    for (const [x, y, seed, dx] of [[17.1 * T, 6.4 * T, 0, -1], [17.1 * T, 8.4 * T, 1.4, -1], [61.6 * T, 29.2 * T, 0.6, -0.5], [16.6 * T, 40.4 * T, 2, -0.6]] as const) {
      if (onScreen(x, y)) steam(c, x, y, t, seed, dx);
    }
    // scanner ring in the medbay
    if (onScreen(26 * T, 13 * T)) {
      c.strokeStyle = 'rgba(111,227,208,.8)'; c.lineWidth = 3;
      for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(26 * T, 13 * T, 30, t * 1.6 + i * 2.09, t * 1.6 + i * 2.09 + 0.8); c.stroke(); }
    }
    // radio waves off the antenna
    if (onScreen(58 * T, 45 * T, 120)) {
      for (let i = 0; i < 3; i++) {
        const k = (t * 0.55 + i / 3) % 1;
        c.strokeStyle = `rgba(125,255,178,${0.5 * (1 - k)})`; c.lineWidth = 2;
        c.beginPath(); c.arc(58 * T + 8, 45 * T - 38, 12 + k * 46, -2.4, -0.7); c.stroke();
      }
    }
    // holographic globe on the bridge
    if (!a.lightsOut && onScreen(72 * T, 28 * T, 100)) {
      const x = 72 * T, y = 28 * T - 4, r = 46;
      c.strokeStyle = a.alarm ? 'rgba(255,120,130,.38)' : 'rgba(130,215,255,.38)'; c.lineWidth = 1.3;
      c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke();
      for (let i = 0; i < 6; i++) { const w = Math.abs(Math.cos(t * 0.5 + (i * Math.PI) / 6)) * r; c.beginPath(); c.ellipse(x, y, w, r, 0, 0, 7); c.stroke(); }
      for (const f of [-0.6, 0, 0.6]) { c.beginPath(); c.ellipse(x, y + f * r, Math.sqrt(1 - f * f) * r, 7 * (1 - Math.abs(f) * 0.5), 0, 0, 7); c.stroke(); }
    }
    // fireflies over the hydroponics beds
    if (onScreen(62 * T, 9.5 * T, 280)) {
      for (let i = 0; i < 14; i++) {
        const x = (57 + noise(i + 3) * 10) * T + Math.sin(t * (0.4 + noise(i) * 0.5) + i) * 34;
        const y = (5 + noise(i + 40) * 9) * T + Math.cos(t * (0.3 + noise(i + 9) * 0.4) + i * 2) * 26;
        const glow = 0.35 + 0.65 * Math.abs(Math.sin(t * 1.7 + i * 1.3));
        c.fillStyle = `rgba(215,255,140,${0.18 * glow})`; c.beginPath(); c.arc(x, y, 6, 0, 7); c.fill();
        c.fillStyle = `rgba(245,255,200,${glow})`; c.beginPath(); c.arc(x, y, 1.8, 0, 7); c.fill();
      }
    }
    // the little cleaning disc in the cargo hold
    {
      const path: [number, number][] = [[34.8, 43.6], [46.6, 43.6], [46.6, 46.4], [34.8, 46.4]];
      let dist = (t * 0.9) % 29.2;
      let i = 0;
      let len = 0;
      for (;; i++) { const p = path[i % 4], q = path[(i + 1) % 4]; len = Math.hypot(q[0] - p[0], q[1] - p[1]); if (dist <= len || i > 3) break; dist -= len; }
      const p = path[i % 4], q = path[(i + 1) % 4];
      const x = (p[0] + (q[0] - p[0]) * (dist / len)) * T, y = (p[1] + (q[1] - p[1]) * (dist / len)) * T;
      if (onScreen(x, y)) {
        c.fillStyle = 'rgba(0,0,0,.3)'; c.beginPath(); c.ellipse(x + 2, y + 4, 13, 7, 0, 0, 7); c.fill();
        c.fillStyle = '#7d86a0'; c.strokeStyle = '#0b1020'; c.lineWidth = 2;
        c.beginPath(); c.ellipse(x, y, 12, 9, 0, 0, 7); c.fill(); c.stroke();
        c.fillStyle = Math.sin(t * 6) > 0 ? '#63f7c0' : '#1b5e48'; c.beginPath(); c.arc(x, y - 2, 2.5, 0, 7); c.fill();
      }
    }
  }

  // status lights on the server racks
  for (const [tx, ty] of [[55, 48], [63, 48]] as const) {
    if (!onScreen(tx * T + 20, ty * T + 60)) continue;
    for (let j = 0; j < 6; j++) for (let k = 0; k < 3; k++) {
      if (noise(Math.floor(t * 4) + j * 7 + k * 3 + tx) < 0.5) continue;
      c.fillStyle = k === 2 ? '#ffd23f' : '#c8ffe4';
      c.fillRect(tx * T + 12 + k * 8, ty * T + 14 + j * 16, 4, 3);
    }
  }
  c.restore();
}

/** Guide lights running along the corridor floors. */
export function drawRunway(c: C, corridors: { x: number; y: number; w: number; h: number }[], a: Ambience) {
  if (a.lightsOut) return;
  c.save();
  c.fillStyle = a.alarm ? '#ff5563' : '#9be7ff';
  for (const r of corridors) {
    const x = r.x * TILE, y = r.y * TILE, w = r.w * TILE, h = r.h * TILE;
    if (!a.onScreen(x + w / 2, y + h / 2, Math.max(w, h))) continue;
    const horiz = r.w >= r.h, len = horiz ? w : h;
    for (let k = 20; k < len; k += 40) {
      const wave = (((k / 160 - a.t * (a.alarm ? 2.2 : 0.8)) % 1) + 1) % 1;
      c.globalAlpha = 0.12 + Math.max(0, 1 - wave * 4) * 0.75;
      for (const off of [34, (horiz ? h : w) - 37]) c.fillRect(horiz ? x + k : x + off, horiz ? y + off : y + k, horiz ? 7 : 3, horiz ? 3 : 7);
    }
  }
  c.restore();
}

/** Deep space behind the station, painted once per window size. */
export function paintSpace(w: number, h: number): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(w); cv.height = Math.ceil(h);
  const c = cv.getContext('2d')!;
  const big = Math.max(w, h);
  const cloud = (x: number, y: number, r: number, color: string) => {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${color},.2)`); g.addColorStop(1, `rgba(${color},0)`);
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
  };
  cloud(w * 0.82, h * 0.18, big * 0.6, '110,80,200');
  cloud(w * 0.12, h * 0.85, big * 0.5, '30,120,160');
  cloud(w * 0.55, h * 0.6, big * 0.35, '170,60,130');
  // a ringed gas giant low in one corner
  const px = w * 0.13, py = h * 0.8, r = Math.min(w, h) * 0.26;
  const ring = (front: boolean) => {
    c.save(); c.translate(px, py); c.rotate(-0.35);
    for (const [k, width, alpha] of [[1.65, 9, 0.34], [1.85, 4, 0.22], [2.02, 2, 0.18]]) {
      c.strokeStyle = `rgba(214,190,255,${alpha})`; c.lineWidth = width;
      c.beginPath(); c.ellipse(0, 0, r * k, r * k * 0.24, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2); c.stroke();
    }
    c.restore();
  };
  ring(false);
  const g = c.createRadialGradient(px + r * 0.45, py - r * 0.5, r * 0.05, px, py, r * 1.05);
  g.addColorStop(0, '#7d6bc4'); g.addColorStop(0.55, '#33306e'); g.addColorStop(1, '#0d0f2b');
  c.fillStyle = g; c.beginPath(); c.arc(px, py, r, 0, 7); c.fill();
  c.save(); c.beginPath(); c.arc(px, py, r, 0, 7); c.clip();
  for (let i = 0; i < 9; i++) { c.strokeStyle = `rgba(${i % 2 ? '180,160,255' : '20,15,60'},.16)`; c.lineWidth = r * 0.07; c.beginPath(); c.ellipse(px, py - r + i * r * 0.26, r * 1.3, r * 0.3, -0.3, 0, Math.PI); c.stroke(); }
  c.restore();
  ring(true);
  return cv;
}
