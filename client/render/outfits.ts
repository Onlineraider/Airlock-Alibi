// The drawings for skins, clothes, hats and accessories. All of them use the
// coordinates of drawChar: feet at (0, 0), helmet centred on (0, -42), radius 19.
import { ITEMS } from '../../shared/looks';

type C = CanvasRenderingContext2D;
const INK = '#0a0f1e';
const TAU = Math.PI * 2;

export const itemId = (slot: keyof typeof ITEMS, i: number) => ITEMS[slot][i]?.id ?? 'none';

// ------------------------------------------------------------ small helpers

function box(c: C, x: number, y: number, w: number, h: number, fill: string) {
  c.fillStyle = fill;
  c.fillRect(x, y, w, h);
}

function disc(c: C, x: number, y: number, r: number, fill: string, line = 0) {
  c.fillStyle = fill;
  c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
  if (line) { c.lineWidth = line; c.strokeStyle = INK; c.stroke(); }
}

/** A filled and outlined shape from a list of corners. */
function poly(c: C, fill: string, pts: number[], line = 2) {
  c.beginPath();
  c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.closePath();
  c.fillStyle = fill; c.fill();
  if (line) { c.lineWidth = line; c.strokeStyle = INK; c.stroke(); }
}

function stroke(c: C, color: string, width: number, pts: number[]) {
  c.beginPath();
  c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.lineWidth = width; c.strokeStyle = color; c.stroke();
}

function heart(c: C, x: number, y: number, s: number, fill: string) {
  c.fillStyle = fill;
  c.beginPath();
  c.moveTo(x, y + s);
  c.bezierCurveTo(x - s * 1.7, y - s * 0.2, x - s * 0.7, y - s * 1.3, x, y - s * 0.35);
  c.bezierCurveTo(x + s * 0.7, y - s * 1.3, x + s * 1.7, y - s * 0.2, x, y + s);
  c.fill();
}

function star(c: C, x: number, y: number, r: number, fill: string) {
  c.fillStyle = fill;
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r * 0.45 : r;
    c[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * q, y + Math.sin(a) * q);
  }
  c.fill();
}

// ------------------------------------------------------------ skins

/** A pattern painted into the current clip (suit or helmet), which spans x -19..19, y -61..-6. */
export function paintSkin(c: C, skin: number) {
  switch (itemId('skin', skin)) {
    case 'stripes':
      for (let x = -70; x < 40; x += 11) stroke(c, 'rgba(255,255,255,.34)', 4.5, [x, 0, x + 62, -62]);
      break;
    case 'dots':
      for (let row = 0; row < 9; row++) {
        for (let x = -22; x < 24; x += 11) disc(c, x + (row % 2) * 5.5, -61 + row * 7, 2.6, 'rgba(255,255,255,.5)');
      }
      break;
    case 'split':
      box(c, 0, -66, 24, 64, 'rgba(16,22,40,.6)');
      box(c, -0.8, -66, 1.6, 64, 'rgba(255,255,255,.55)');
      break;
    case 'racing':
      box(c, -6.5, -66, 4.5, 64, '#f6f8ff');
      box(c, 2, -66, 4.5, 64, '#f6f8ff');
      break;
    case 'camo':
      for (const [x, y, r, dark] of [[-14, -52, 6, 1], [-4, -60, 5, 0], [11, -56, 7, 1], [16, -38, 5, 0], [-17, -34, 6, 0], [-6, -27, 5, 1], [8, -18, 6, 0], [-10, -12, 6, 1], [12, -9, 5, 1], [2, -50, 4, 0]]) {
        c.fillStyle = dark ? 'rgba(18,34,20,.55)' : 'rgba(214,196,128,.45)';
        c.beginPath();
        c.ellipse(x, y, r, r * 0.6, x * 0.2, 0, TAU);
        c.ellipse(x + r * 0.6, y + r * 0.35, r * 0.6, r * 0.5, 0, 0, TAU);
        c.fill();
      }
      break;
    case 'stars':
      box(c, -24, -66, 48, 64, 'rgba(12,16,52,.3)');
      for (const [x, y, r] of [[-12, -55, 3.4], [6, -60, 1.6], [14, -49, 2.6], [-17, -38, 1.5], [17, -33, 1.4], [-6, -20, 2.6], [9, -12, 3.2], [-11, -9, 1.5], [1, -52, 1.2], [13, -21, 1.3]]) star(c, x, y, r, '#fff2a8');
      break;
    case 'flames':
      for (const [base, rise] of [[-6, 17], [-23, 15]]) {
        for (const [color, k] of [['#ff6a1f', 1], ['#ffd23e', 0.55]] as const) {
          c.fillStyle = color;
          c.beginPath();
          c.moveTo(-22, base + 2);
          for (let x = -22; x < 22; x += 8.8) {
            c.quadraticCurveTo(x + 1, base - rise * k * 0.55, x + 5, base - rise * k);
            c.quadraticCurveTo(x + 5, base - rise * k * 0.3, x + 8.8, base - 1);
          }
          c.lineTo(22, base + 2);
          c.fill();
        }
      }
      break;
    case 'circuit': {
      box(c, -24, -66, 48, 64, 'rgba(6,30,34,.35)');
      const lines = [[-19, -50, -11, -50, -7, -57, 2, -57], [8, -61, 8, -54, 17, -48], [-17, -30, -12, -35, -2, -35], [15, -34, 15, -26], [-12, -8, -12, -17, -4, -21, 6, -21], [3, -8, 10, -15, 16, -15]];
      for (const l of lines) {
        stroke(c, '#7dfbe4', 1.3, l);
        disc(c, l[0], l[1], 1.8, '#c9fff4');
        disc(c, l[l.length - 2], l[l.length - 1], 1.8, '#c9fff4');
      }
      break;
    }
    case 'hazard':
      for (const [y, h] of [[-61, 7], [-20, 9]]) {
        box(c, -24, y, 48, h, '#ffc21a');
        for (let x = -30; x < 24; x += 10) poly(c, '#171b26', [x, y + h, x + h, y, x + h + 5, y, x + 5, y + h], 0);
      }
      break;
    case 'hearts':
      for (const [x, y] of [[-12, -54], [7, -58], [15, -41], [-15, -31], [-7, -12], [9, -17], [1, -24]]) heart(c, x, y, 3.4, '#ffd3e6');
      break;
  }
}

// ------------------------------------------------------------ clothes

/** Sleeve colour of a garment; null keeps the suit's arms. */
export function sleeveOf(wear: number): string | null {
  return ({ lab: '#f1f4fa', tux: '#1d2234', hoodie: '#6b748c', captain: '#22305c', sailor: '#f1f4fa', winter: '#b8323d' } as Record<string, string>)[itemId('wear', wear)] ?? null;
}

/** Parts of a garment that hang behind the body. */
export function wearBehind(c: C, wear: number, facing: 1 | -1, t: number, moving: boolean) {
  const id = itemId('wear', wear);
  if (id === 'cape') {
    const flap = Math.sin(t * (moving ? 11 : 2.2)) * (moving ? 3.5 : 1);
    const drag = -facing * (moving ? 17 : 4);        // streams out behind when walking
    const left = -23 + Math.min(0, drag), right = 23 + Math.max(0, drag);
    c.beginPath();
    c.moveTo(-12, -28); c.lineTo(12, -28);
    c.quadraticCurveTo(19, -16, right, -2 + flap);
    c.quadraticCurveTo(drag * 0.5, -7, left, -2 - flap);
    c.quadraticCurveTo(-19, -16, -12, -28);
    c.closePath();
    c.fillStyle = '#6b35b8'; c.fill();
    c.lineWidth = 2.4; c.strokeStyle = INK; c.stroke();
    stroke(c, '#ffcc4d', 1.8, [left + 3, -4.5 - flap, drag * 0.5, -8.5, right - 3, -4.5 + flap]);
  }
}

/** A garment on the torso. The caller has clipped to the suit. */
export function paintWear(c: C, wear: number, facing: 1 | -1, back = false) {
  const f = facing * 2.5;           // the front of the chest
  const id = itemId('wear', wear);
  if (back) {
    // from behind only the cloth itself shows: no buttons, ties or pockets
    const plain = ({ vest: '#d9f43c', lab: '#f1f4fa', tux: '#1d2234', captain: '#22305c', hawaii: '#0e9c9a' } as Record<string, string>)[id];
    if (plain) {
      box(c, -18, -30, 36, 26, plain);
      if (id === 'vest') box(c, -18, -15, 36, 3.4, '#e9eef6');
      if (id === 'captain') box(c, -18, -9, 36, 1.8, '#ffd45e');
      return;
    }
    if (id === 'apron') { stroke(c, '#e9eef6', 2.4, [-18, -15, 18, -15]); return; }
    if (id === 'cape') return;
  }
  switch (id) {
    case 'vest':
      for (const s of [-1, 1]) {
        poly(c, '#d9f43c', [f + s * 2.5, -29, f + s * 18, -29, f + s * 18, -5, f + s * 2.5, -5], 1.4);
        box(c, Math.min(f + s * 2.5, f + s * 18), -15, 15.5, 3.4, '#e9eef6');
      }
      break;
    case 'lab':
      box(c, -18, -30, 36, 26, '#f1f4fa');
      poly(c, '#4d7fd1', [f - 5, -29, f + 5, -29, f, -16], 1.3);
      stroke(c, '#aab4c8', 1.4, [f, -16, f, -5]);
      box(c, f - 10, -14, 6, 5, '#cfd6e6');
      box(c, f - 8.6, -17, 1.6, 4, '#e5484d');
      break;
    case 'tux':
      box(c, -18, -30, 36, 26, '#1d2234');
      poly(c, '#f6f8ff', [f - 6.5, -29, f + 6.5, -29, f + 1, -9, f - 1, -9], 0);
      poly(c, '#e0353f', [f - 1.6, -23, f + 1.6, -23, f + 2.8, -13, f, -10, f - 2.8, -13], 1);
      stroke(c, '#3b4462', 1.6, [f - 7, -28, f - 2, -12]);
      stroke(c, '#3b4462', 1.6, [f + 7, -28, f + 2, -12]);
      break;
    case 'overalls':
      box(c, -18, -13, 36, 10, '#3f74b8');
      box(c, f - 8, -20, 16, 8, '#3f74b8');
      stroke(c, '#3f74b8', 3, [f - 7, -19, f - 11, -30]);
      stroke(c, '#3f74b8', 3, [f + 7, -19, f + 11, -30]);
      stroke(c, '#2a5288', 1.2, [f - 8, -13, f + 8, -13]);
      disc(c, f - 6, -17.6, 1.7, '#ffd45e'); disc(c, f + 6, -17.6, 1.7, '#ffd45e');
      break;
    case 'hoodie':
      box(c, -18, -30, 36, 26, '#6b748c');
      poly(c, '#58607a', [f - 8, -13, f + 8, -13, f + 10, -7, f - 10, -7], 1.2);
      stroke(c, '#eef2fb', 1.3, [f - 3, -24, f - 3.5, -15]);
      stroke(c, '#eef2fb', 1.3, [f + 3, -24, f + 3.5, -15]);
      break;
    case 'apron':
      stroke(c, '#e9eef6', 2, [f - 6, -22, f - 9, -29]);
      stroke(c, '#e9eef6', 2, [f + 6, -22, f + 9, -29]);
      poly(c, '#f4f1ea', [f - 7, -23, f + 7, -23, f + 10, -5, f - 10, -5], 1.4);
      stroke(c, '#e0353f', 2, [-18, -15, 18, -15]);
      poly(c, '#e8e2d4', [f - 5, -13, f + 5, -13, f + 4, -8, f - 4, -8], 1);
      break;
    case 'captain':
      box(c, -18, -30, 36, 26, '#22305c');
      for (const y of [-19, -14, -9]) { disc(c, f - 4, y, 1.7, '#ffd45e'); disc(c, f + 4, y, 1.7, '#ffd45e'); }
      for (const s of [-1, 1]) box(c, s * 11.5 - 4, -24, 8, 3.4, '#ffd45e');
      box(c, -18, -9, 36, 1.8, '#ffd45e');
      break;
    case 'hawaii':
      box(c, -18, -30, 36, 26, '#0e9c9a');
      for (const [x, y] of [[-10, -19], [-3, -9], [8, -20], [12, -10], [-12, -8]]) {
        for (let i = 0; i < 5; i++) disc(c, x + Math.cos((i / 5) * TAU) * 2.3, y + Math.sin((i / 5) * TAU) * 2.3, 1.8, '#ff8fb8');
        disc(c, x, y, 1.4, '#ffe16b');
      }
      poly(c, '#f6f8ff', [f - 6, -29, f, -20, f + 6, -29], 1);
      break;
    case 'cape':
      stroke(c, '#ffcc4d', 2.4, [f - 9, -26, f, -21, f + 9, -26]);
      disc(c, f, -20.5, 2.6, '#ffcc4d', 1.2);
      break;
    case 'sailor':
      box(c, -18, -30, 36, 26, '#f1f4fa');
      for (const y of [-22, -16, -10]) box(c, -18, y, 36, 3, '#2b4a9b');
      break;
    case 'winter':
      box(c, -18, -30, 36, 26, '#b8323d');
      box(c, -18, -18, 36, 8, '#1f7a52');
      for (let x = -15; x <= 15; x += 7.5) {
        stroke(c, '#f6f8ff', 1.1, [x - 2.6, -14, x + 2.6, -14]);
        stroke(c, '#f6f8ff', 1.1, [x, -16.6, x, -11.4]);
        stroke(c, '#f6f8ff', 0.9, [x - 1.8, -15.8, x + 1.8, -12.2]);
        stroke(c, '#f6f8ff', 0.9, [x + 1.8, -15.8, x - 1.8, -12.2]);
      }
      stroke(c, '#f6f8ff', 1.4, [-18, -8, -12, -10, -6, -8, 0, -10, 6, -8, 12, -10, 18, -8]);
      break;
  }
}

/** The hood of a hoodie, behind the helmet. */
export function hoodBehind(c: C, wear: number, facing: 1 | -1) {
  if (itemId('wear', wear) !== 'hoodie') return;
  c.beginPath(); c.ellipse(-facing * 11, -31, 13, 12, -facing * 0.4, 0, TAU);
  c.fillStyle = '#58607a'; c.fill();
  c.lineWidth = 2.4; c.strokeStyle = INK; c.stroke();
}

// ------------------------------------------------------------ face and neck

export interface Face { facing: 1 | -1; eyeX: number; eyeY: number; t: number; moving: boolean }

/** Glasses, beards, scarves: drawn over the visor and the collar. */
export function paintFace(c: C, face: number, at: Face) {
  const { facing, eyeX: x, eyeY: y, t } = at;
  const f = facing * 3.5;
  const eye = [x - 6.2, x + 6.2];
  switch (itemId('face', face)) {
    case 'glasses':
      for (const ex of eye) {
        c.beginPath(); c.arc(ex, y, 5.6, 0, TAU);
        c.lineWidth = 3; c.strokeStyle = INK; c.stroke();
        c.lineWidth = 1.5; c.strokeStyle = '#ffd45e'; c.stroke();
      }
      stroke(c, '#ffd45e', 1.6, [x - 1.2, y - 1, x + 1.2, y - 1]);
      break;
    case 'shades':
      for (const ex of eye) {
        poly(c, 'rgba(12,14,26,.86)', [ex - 5.6, y - 4, ex + 5.6, y - 4, ex + 4, y + 4.4, ex - 4, y + 4.4], 1.4);
        stroke(c, 'rgba(255,255,255,.6)', 1.3, [ex - 3, y - 2.4, ex - 0.4, y - 2.4]);
      }
      stroke(c, INK, 2.2, [x - 1.4, y - 3, x + 1.4, y - 3]);
      break;
    case 'monocle': {
      const ex = x + facing * 6.2;
      c.beginPath(); c.arc(ex, y, 5.8, 0, TAU);
      c.fillStyle = 'rgba(190,230,255,.18)'; c.fill();
      c.lineWidth = 2; c.strokeStyle = '#ffd45e'; c.stroke();
      c.beginPath(); c.moveTo(ex + facing * 5, y + 3); c.quadraticCurveTo(ex + facing * 10, y + 14, ex + facing * 3, y + 19);
      c.lineWidth = 1.1; c.stroke();
      break;
    }
    case 'patch': {
      const ex = x - facing * 6.2;
      stroke(c, INK, 2, [-18, -50, ex, y - 2, ex + facing * 24, y - 7]);
      disc(c, ex, y, 5.6, '#161a2b', 1.6);
      break;
    }
    case 'moustache':
      c.fillStyle = '#4a2f1c';
      c.lineWidth = 1.6; c.strokeStyle = INK;
      for (const s of [-1, 1]) {
        c.beginPath();
        c.moveTo(f, -33);
        c.bezierCurveTo(f + s * 4, -37, f + s * 9, -30, f + s * 14, -34);
        c.bezierCurveTo(f + s * 12, -27, f + s * 4, -27, f, -30);
        c.fill(); c.stroke();
      }
      break;
    case 'beard':
      c.beginPath();
      c.moveTo(f - 14, -34);
      c.quadraticCurveTo(f - 7, -30, f, -33.5);
      c.quadraticCurveTo(f + 7, -30, f + 14, -34);
      c.quadraticCurveTo(f + 16, -20, f + 6, -17);
      c.quadraticCurveTo(f, -9, f - 6, -17);
      c.quadraticCurveTo(f - 16, -20, f - 14, -34);
      c.closePath();
      c.fillStyle = '#eef1f7'; c.fill();
      c.lineWidth = 2; c.strokeStyle = INK; c.stroke();
      stroke(c, '#c7cddd', 1.2, [f - 5, -27, f - 3, -19]);
      stroke(c, '#c7cddd', 1.2, [f + 5, -27, f + 3, -19]);
      break;
    case 'scarf': {
      const sway = Math.sin(t * (at.moving ? 10 : 2)) * (at.moving ? 3 : 1);
      const back = -facing;
      poly(c, '#e59400', [back * 8, -25, back * (17 + (at.moving ? 8 : 0)), -13 + sway, back * (11 + (at.moving ? 7 : 0)), -9 + sway, back * 4, -21]);
      c.beginPath();
      c.moveTo(-14.5, -27);
      c.quadraticCurveTo(0, -17, 14.5, -27);
      c.lineTo(13, -21);
      c.quadraticCurveTo(0, -12, -13, -21);
      c.closePath();
      c.fillStyle = '#ffb000'; c.fill();
      c.lineWidth = 2; c.strokeStyle = INK; c.stroke();
      break;
    }
    case 'bowtie':
      poly(c, '#e0353f', [f, -20, f - 9, -25, f - 9, -15]);
      poly(c, '#e0353f', [f, -20, f + 9, -25, f + 9, -15]);
      disc(c, f, -20, 2.8, '#ff6b72', 1.6);
      break;
    case 'goggles':
      stroke(c, '#232a40', 4, [-18, -48, f - 11, -52, f + 11, -52, 18, -48]);
      for (const s of [-1, 1]) {
        disc(c, f + s * 6.4, -52, 5.6, '#ffb000', 1.8);
        disc(c, f + s * 6.4, -52, 3.4, '#8fe2ff');
        disc(c, f + s * 6.4 - 1.2, -53.2, 1, '#fff');
      }
      break;
    case 'medal':
      stroke(c, '#3b6fe8', 2.6, [f + facing * 2, -22, f + facing * 5.5, -15]);
      stroke(c, '#e5484d', 2.6, [f + facing * 9, -22, f + facing * 5.5, -15]);
      disc(c, f + facing * 5.5, -13, 4.2, '#ffd45e', 1.6);
      star(c, f + facing * 5.5, -13, 2.6, '#b98710');
      break;
    case 'nose':
      disc(c, x, y + 6.5, 4.4, '#ff3b4c', 1.8);
      disc(c, x - 1.4, y + 5.2, 1.2, '#ffc2c8');
      break;
    case 'hearteyes':
      for (const ex of eye) {
        heart(c, ex, y + 0.4, 6.4, INK);
        heart(c, ex, y + 0.3, 5, '#ff5c9e');
        disc(c, ex - 2, y - 2, 1.1, '#ffd0e4');
      }
      stroke(c, '#ff5c9e', 1.6, [x - 1.6, y - 2, x + 1.6, y - 2]);
      break;
  }
}

// ------------------------------------------------------------ hats

interface HatInfo {
  top: number;          // highest point, so that name tags and portraits can make room
  antenna?: boolean;    // whether the antenna still shows
}

const HATS: Record<string, HatInfo> = {
  cap: { top: -68 }, beanie: { top: -75 }, hardhat: { top: -68 }, chef: { top: -86 }, tophat: { top: -85 },
  crown: { top: -74 }, party: { top: -85 }, santa: { top: -76 }, cowboy: { top: -73 },
  headphones: { top: -74, antenna: true }, catears: { top: -73, antenna: true }, halo: { top: -77 },
  wizard: { top: -92 }, pirate: { top: -75 }, propeller: { top: -79 }, flower: { top: -74, antenna: true }, antlers: { top: -82, antenna: true },
};

const PLAIN: HatInfo = { top: -74, antenna: true };
export const hatInfo = (hat: number): HatInfo => HATS[itemId('hat', hat)] ?? PLAIN;

function dome(c: C, x: number, y: number, rx: number, ry: number, fill: string) {
  c.beginPath(); c.ellipse(x, y, rx, ry, 0, Math.PI, TAU); c.closePath();
  c.fillStyle = fill; c.fill();
  c.lineWidth = 2.2; c.strokeStyle = INK; c.stroke();
}

function oval(c: C, x: number, y: number, rx: number, ry: number, fill: string) {
  c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU);
  c.fillStyle = fill; c.fill();
  c.lineWidth = 2.2; c.strokeStyle = INK; c.stroke();
}

export function paintHat(c: C, hat: number, facing: 1 | -1, t: number) {
  const x = facing * 1.5;
  switch (itemId('hat', hat)) {
    case 'cap':
      oval(c, x + facing * 15, -54, 11, 3.4, '#b42c33');
      dome(c, x, -54, 16, 13, '#e5484d');
      disc(c, x, -67, 2.2, '#b42c33', 1.4);
      disc(c, x + facing * 6, -59, 3, '#f6f8ff');
      break;
    case 'beanie':
      dome(c, x, -54, 17.5, 15, '#2fa58c');
      poly(c, '#22806c', [x - 18.5, -56, x + 18.5, -56, x + 18.5, -50, x - 18.5, -50]);
      for (let i = -14; i <= 14; i += 5.6) stroke(c, '#1a6353', 1.2, [x + i, -55, x + i, -51]);
      disc(c, x, -70, 5, '#f6f8ff', 1.8);
      break;
    case 'hardhat':
      oval(c, x + facing * 3, -54, 22, 4, '#e0a800');
      dome(c, x, -55, 16.5, 13, '#ffcc1f');
      poly(c, '#ffe27a', [x - 3, -68, x + 3, -68, x + 4, -56, x - 4, -56], 1.6);
      break;
    case 'chef':
      for (const [dx, dy, r] of [[-10, -74, 8.5], [10, -74, 8.5], [0, -77, 9.5]]) disc(c, x + dx, dy, r, '#f8fafc', 2);
      poly(c, '#f8fafc', [x - 12, -75, x + 12, -75, x + 13, -54, x - 13, -54]);
      box(c, x - 11, -74, 22, 8, '#f8fafc');
      stroke(c, '#c9d2e3', 1.4, [x - 5, -68, x - 5, -60]);
      stroke(c, '#c9d2e3', 1.4, [x + 5, -68, x + 5, -60]);
      stroke(c, INK, 1.6, [x - 13, -59, x + 13, -59]);
      break;
    case 'tophat':
      oval(c, x, -57, 21, 4.6, '#171a29');
      poly(c, '#222639', [x - 12.5, -83, x + 12.5, -83, x + 11.5, -58, x - 11.5, -58]);
      oval(c, x, -83, 12.5, 2.8, '#2d3249');
      box(c, x - 11.4, -65, 22.8, 5, '#e0353f');
      break;
    case 'crown':
      poly(c, '#ffd23e', [x - 14, -56, x - 15, -73, x - 7, -65, x, -74, x + 7, -65, x + 15, -73, x + 14, -56]);
      box(c, x - 13, -60, 26, 2.4, '#e0a800');
      disc(c, x, -63, 2.6, '#e5484d', 1.2);
      disc(c, x - 8.5, -62, 1.8, '#3b6fe8'); disc(c, x + 8.5, -62, 1.8, '#3b6fe8');
      break;
    case 'party':
      poly(c, '#8b5cf6', [x - 11, -58, x + 11, -58, x + facing * 2, -82]);
      stroke(c, '#ffd23e', 3, [x - 7, -65, x + 8, -63]);
      stroke(c, '#5eead4', 3, [x - 3, -73, x + 5, -72]);
      disc(c, x + facing * 2, -83, 3.6, '#ff6fae', 1.6);
      break;
    case 'santa': {
      const tip = x - facing * 20;
      c.beginPath();
      c.moveTo(x - 16, -55);
      c.quadraticCurveTo(x - 12, -75, x + facing * 2, -74);
      c.quadraticCurveTo(x - facing * 12, -74, tip, -62);
      c.quadraticCurveTo(x - facing * 12, -68, x + 16, -55);
      c.lineTo(x - 16, -55);
      c.closePath();
      c.fillStyle = '#d7303c'; c.fill();
      c.lineWidth = 2.2; c.strokeStyle = INK; c.stroke();
      poly(c, '#f8fafc', [x - 18, -58, x + 18, -58, x + 18, -52, x - 18, -52]);
      disc(c, tip, -61, 4.6, '#f8fafc', 1.8);
      break;
    }
    case 'cowboy':
      c.beginPath();
      c.moveTo(x - 25, -61); c.quadraticCurveTo(x, -50, x + 25, -61); c.quadraticCurveTo(x, -55, x - 25, -61);
      c.closePath();
      c.fillStyle = '#8a5a32'; c.fill();
      c.lineWidth = 2.2; c.strokeStyle = INK; c.stroke();
      poly(c, '#9b683c', [x - 12, -57, x - 10, -72, x - 3, -69, x, -71, x + 3, -69, x + 10, -72, x + 12, -57]);
      box(c, x - 11, -62, 22, 3.4, '#4a2c17');
      break;
    case 'headphones':
      c.beginPath(); c.arc(0, -42, 22, Math.PI * 1.08, Math.PI * 1.92);
      c.lineWidth = 6.4; c.strokeStyle = INK; c.stroke();
      c.lineWidth = 3.4; c.strokeStyle = '#394160'; c.stroke();
      oval(c, -facing * 18.5, -41, 6.5, 9.5, '#394160');
      disc(c, -facing * 19.5, -41, 3, '#5eead4');
      oval(c, facing * 20, -43, 3.6, 8, '#394160');
      break;
    case 'catears':
      for (const s of [-1, 1]) {
        poly(c, '#2b2f44', [x + s * 3, -59, x + s * 14, -73, x + s * 18, -51]);
        poly(c, '#ff9cc0', [x + s * 8, -59.5, x + s * 13.5, -67, x + s * 15, -55.5], 0);
      }
      break;
    case 'halo': {
      const y = -72 + Math.sin(t * 2.4) * 1.2;
      c.beginPath(); c.ellipse(x, y, 13, 4, 0, 0, TAU);
      c.lineWidth = 6; c.strokeStyle = INK; c.stroke();
      c.lineWidth = 3.2; c.strokeStyle = '#ffe36b'; c.stroke();
      break;
    }
    case 'wizard': {
      const tip = x - facing * 10;
      oval(c, x, -56, 21, 4.6, '#38319a');
      c.beginPath();
      c.moveTo(x - 13, -57);
      c.quadraticCurveTo(x - 5, -73, x - facing * 1, -86);
      c.quadraticCurveTo(x - facing * 3, -92, tip - facing * 3, -84);
      c.quadraticCurveTo(x + facing * 1, -84, x + 13, -57);
      c.closePath();
      c.fillStyle = '#4a40bd'; c.fill();
      c.lineWidth = 2.2; c.strokeStyle = INK; c.stroke();
      star(c, x + facing * 3, -66, 4, '#ffe36b');
      star(c, x - facing * 3, -76, 2.6, '#ffe36b');
      break;
    }
    case 'pirate':
      c.beginPath();
      c.moveTo(x - 23, -55);
      c.quadraticCurveTo(x - 18, -68, x - 9, -67);
      c.quadraticCurveTo(x, -80, x + 9, -67);
      c.quadraticCurveTo(x + 18, -68, x + 23, -55);
      c.quadraticCurveTo(x, -62, x - 23, -55);
      c.closePath();
      c.fillStyle = '#20222e'; c.fill();
      c.lineWidth = 2.2; c.strokeStyle = INK; c.stroke();
      stroke(c, '#ffd45e', 1.6, [x - 20, -57, x - 8, -62, x + 8, -62, x + 20, -57]);
      star(c, x, -67.5, 4, '#f6f8ff');
      break;
    case 'propeller': {
      dome(c, x, -55, 14, 11, '#3b6fe8');
      poly(c, '#ffd23e', [x - 5, -65, x + 5, -65, x + 7, -56, x - 7, -56], 0);
      stroke(c, INK, 2.2, [x, -66, x, -73]);
      const spin = Math.cos(t * 9);
      oval(c, x - 7 * spin, -74, Math.max(1.6, 7 * Math.abs(spin)), 2.8, '#e5484d');
      oval(c, x + 7 * spin, -74, Math.max(1.6, 7 * Math.abs(spin)), 2.8, '#35b35c');
      disc(c, x, -74, 2, '#ffd23e', 1.2);
      break;
    }
    case 'flower': {
      const fx = -facing * 11, fy = -59;
      oval(c, fx + facing * 7, fy + 1, 5, 2.8, '#35b35c');
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU - Math.PI / 2;
        disc(c, fx + Math.cos(a) * 6.5, fy + Math.sin(a) * 6.5, 4.8, '#ff86bd', 1.6);
      }
      disc(c, fx, fy, 4, '#ffd23e', 1.4);
      break;
    }
    case 'antlers':
      for (const s of [-1, 1]) {
        const horn = [x + s * 9, -58, x + s * 16, -68, x + s * 15, -80];
        const tines = [[x + s * 13, -64, x + s * 23, -68], [x + s * 16, -72, x + s * 23, -78]];
        for (const [color, w] of [[INK, 6], ['#b07a48', 3]] as const) {
          stroke(c, color, w, horn);
          for (const tine of tines) stroke(c, color, w, tine);
        }
      }
      break;
  }
}
