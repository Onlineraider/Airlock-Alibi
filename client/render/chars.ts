// The station technicians: big round helmets with LED faces on small suits.
import { COLORS } from '../../shared/constants';
import { unpackLook } from '../../shared/looks';
import { hatInfo, hoodBehind, paintFace, paintHat, paintSkin, paintWear, sleeveOf, wearBehind } from './outfits';

export type Mood = 'idle' | 'happy' | 'angry' | 'shock' | 'sus' | 'dead' | 'closed';

export interface CharOpts {
  color: number;
  outfit?: number;        // packed, see shared/looks
  back?: boolean;         // seen from behind (first-person view)
  t: number;              // seconds, drives idle animation
  walk?: number;          // walk cycle phase, 0 when standing
  moving?: boolean;
  facing?: 1 | -1;
  mood?: Mood;
  look?: { x: number; y: number };
  alpha?: number;
  shadow?: boolean;
  outline?: string | null;
}

const EYE: Record<string, string> = { default: '#aef6ff', imp: '#ff6b7d' };

function rr(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

export function eyes(c: CanvasRenderingContext2D, mood: Mood, cx: number, cy: number, t: number, seed: number) {
  const blink = mood === 'idle' && ((t * 1000 + seed * 977) % (3100 + seed * 130)) < 120;
  const color = mood === 'angry' ? EYE.imp : mood === 'dead' ? '#8fa0b8' : EYE.default;
  c.fillStyle = color;
  c.strokeStyle = color;
  c.lineWidth = 2.2;
  c.lineCap = 'round';
  for (const side of [-1, 1]) {
    const x = cx + side * 6.2;
    if (mood === 'dead') {
      c.beginPath();
      c.moveTo(x - 3, cy - 3); c.lineTo(x + 3, cy + 3);
      c.moveTo(x + 3, cy - 3); c.lineTo(x - 3, cy + 3);
      c.stroke();
    } else if (blink || mood === 'closed') {
      c.beginPath(); c.moveTo(x - 2.8, cy); c.lineTo(x + 2.8, cy); c.stroke();
    } else if (mood === 'happy') {
      c.beginPath(); c.arc(x, cy + 2, 3.4, Math.PI * 1.12, Math.PI * 1.88); c.stroke();
    } else if (mood === 'shock') {
      c.beginPath(); c.arc(x, cy, 3.6, 0, Math.PI * 2); c.stroke();
    } else if (mood === 'angry') {
      c.beginPath();
      c.moveTo(x - 3.4 * side, cy - 0.5); c.lineTo(x + 3.4 * side, cy - 3.2);
      c.lineTo(x + 3 * side, cy + 2); c.lineTo(x - 2.6 * side, cy + 2.4);
      c.closePath(); c.fill();
    } else if (mood === 'sus') {
      rr(c, x - 3.4, cy - 0.6, 6.8, side < 0 ? 2.6 : 4.2, 1.2); c.fill();
    } else {
      rr(c, x - 2.2, cy - 3.8, 4.4, 7.6, 2.2); c.fill();
    }
  }
}

/** Draws a technician standing with the feet at (0, 0). Height about 58 units. */
export function drawChar(c: CanvasRenderingContext2D, o: CharOpts) {
  const col = COLORS[o.color] ?? COLORS[0];
  const fit = unpackLook(o.outfit);
  const facing = o.facing ?? 1;
  const moving = !!o.moving;
  const phase = o.walk ?? 0;
  const bob = moving ? Math.abs(Math.sin(phase)) * 3 : Math.sin(o.t * 2.4 + o.color) * 0.9;
  const lean = moving ? facing * 0.06 : 0;
  c.save();
  if (o.alpha !== undefined) c.globalAlpha *= o.alpha;
  if (o.shadow !== false) {
    c.fillStyle = 'rgba(0,0,0,.34)';
    c.beginPath(); c.ellipse(0, 1, 17 - bob, 6 - bob * 0.3, 0, 0, Math.PI * 2); c.fill();
  }
  const ink = o.outline ?? '#0a0f1e';
  c.strokeStyle = ink;
  c.lineWidth = 2.4;
  c.lineJoin = 'round';

  // boots
  for (const side of [-1, 1]) {
    const swing = moving ? Math.sin(phase + (side > 0 ? Math.PI : 0)) : 0;
    const x = side * 6.5 + swing * 5 * facing;
    const y = -Math.max(0, swing) * 4;
    c.fillStyle = col.shade;
    rr(c, x - 6, y - 8, 12, 9, 4); c.fill(); c.stroke();
  }
  c.translate(0, -bob);
  c.rotate(lean);

  const back = !!o.back;
  // air pack on the back
  if (!back) {
    c.fillStyle = '#c3cde4';
    rr(c, -facing * 15 - 6, -27, 12, 19, 5); c.fill(); c.stroke();
    c.fillStyle = col.shade;
    c.fillRect(-facing * 15 - 4, -21, 8, 3);
    wearBehind(c, fit.wear, facing, o.t, moving);
  }
  const sleeve = sleeveOf(fit.wear);

  // back arm
  const arm = moving ? Math.sin(phase) * 0.6 : Math.sin(o.t * 2.4 + o.color) * 0.05;
  const drawArm = (side: number, shade: string) => {
    c.save();
    c.translate(side * 11.5, -22);
    c.rotate(arm * side - side * 0.18);
    c.fillStyle = shade;
    rr(c, -4, -2, 8, 15, 4); c.fill(); c.stroke();
    c.fillStyle = '#d9e2f2';
    c.beginPath(); c.arc(0, 13, 3.6, 0, Math.PI * 2); c.fill(); c.stroke();
    c.restore();
  };
  drawArm(-facing, sleeve ?? col.shade);
  hoodBehind(c, fit.wear, facing);

  // suit
  c.fillStyle = col.hex;
  c.beginPath();
  c.moveTo(-11, -27);
  c.lineTo(11, -27);
  c.quadraticCurveTo(15, -9, 11, -6);
  c.lineTo(-11, -6);
  c.quadraticCurveTo(-15, -9, -11, -27);
  c.closePath();
  c.fill();
  c.save(); c.clip();
  c.fillStyle = col.shade;
  c.fillRect(-16, -13, 32, 10);
  c.fillStyle = 'rgba(255,255,255,.18)';
  c.fillRect(-10, -27, 6, 14);
  paintSkin(c, fit.skin);
  c.restore();
  if (fit.wear) {
    c.save();
    c.beginPath();
    c.moveTo(-11, -27); c.lineTo(11, -27);
    c.quadraticCurveTo(15, -9, 11, -6);
    c.lineTo(-11, -6);
    c.quadraticCurveTo(-15, -9, -11, -27);
    c.clip();
    paintWear(c, fit.wear, facing, back);
    c.restore();
  }
  // painting a garment changes the pen and the path, so trace the outline again
  c.strokeStyle = ink; c.lineWidth = 2.4;
  c.beginPath();
  c.moveTo(-11, -27); c.lineTo(11, -27);
  c.quadraticCurveTo(15, -9, 11, -6);
  c.lineTo(-11, -6);
  c.quadraticCurveTo(-15, -9, -11, -27);
  c.closePath();
  c.stroke();
  if (!fit.wear && !back) {
    c.fillStyle = Math.sin(o.t * 3 + o.color * 2) > 0.4 ? '#aef6ff' : '#4c6b80';
    c.beginPath(); c.arc(facing * 3, -18, 2.2, 0, Math.PI * 2); c.fill();
  }

  drawArm(facing, sleeve ?? col.hex);

  if (back) {
    // from behind the air pack sits in the middle, a cape over everything
    c.fillStyle = '#c3cde4'; c.strokeStyle = ink; c.lineWidth = 2.4;
    rr(c, -9, -28, 18, 20, 6); c.fill(); c.stroke();
    c.fillStyle = col.shade;
    c.fillRect(-6, -21, 12, 3.5);
    c.fillRect(-6, -15, 12, 2);
    wearBehind(c, fit.wear, facing, o.t, moving);
  }

  // antenna
  const sway = Math.sin(o.t * 5 + o.color) * (moving ? 3.5 : 1) - (moving ? facing * 4 : 0);
  if (!fit.hat || hatInfo(fit.hat).antenna) {
    c.strokeStyle = ink; c.lineWidth = 2.6;
    c.beginPath(); c.moveTo(-facing * 6, -58); c.quadraticCurveTo(-facing * 7, -67, -facing * 7 + sway, -69); c.stroke();
    c.fillStyle = col.hex; c.lineWidth = 2;
    c.beginPath(); c.arc(-facing * 7 + sway, -70, 3.8, 0, Math.PI * 2); c.fill(); c.stroke();
  }

  // helmet
  c.lineWidth = 2.4;
  c.fillStyle = col.hex;
  c.beginPath(); c.arc(0, -42, 19, 0, Math.PI * 2); c.fill();
  c.save(); c.clip();
  c.fillStyle = col.shade;
  c.beginPath(); c.arc(-facing * 7, -34, 22, 0, Math.PI * 2);
  c.rect(30, -70, -60, 60);
  c.fill('evenodd');
  paintSkin(c, fit.skin);
  c.restore();
  c.strokeStyle = ink; c.lineWidth = 2.4;
  c.beginPath(); c.arc(0, -42, 19, 0, Math.PI * 2); c.stroke();
  c.fillStyle = 'rgba(255,255,255,.55)';
  c.beginPath(); c.ellipse(-7, -54, 5.5, 2.8, -0.6, 0, Math.PI * 2); c.fill();

  let eyeX = 0, eyeY = 0;
  if (!back) {
    // visor with face
    // standing around, they glance about
    const glance = o.look ?? (!moving && o.mood !== 'dead' && o.t > 0 ? { x: Math.round(Math.sin(o.t * 0.7 + o.color * 2.3) * 1.4) * 0.8, y: Math.sin(o.t * 0.43 + o.color) > 0.8 ? -0.8 : 0 } : undefined);
    const vx = facing * 3.5 + (glance?.x ?? 0) * 2;
    const vy = -40 + (glance?.y ?? 0) * 1.5;
    c.fillStyle = '#101a2e';
    rr(c, vx - 13.5, vy - 9, 27, 18, 8.5); c.fill(); c.stroke();
    c.save();
    rr(c, vx - 13.5, vy - 9, 27, 18, 8.5); c.clip();
    c.fillStyle = 'rgba(130,190,255,.14)';
    c.beginPath(); c.moveTo(vx - 14, vy - 9); c.lineTo(vx + 2, vy - 9); c.lineTo(vx - 12, vy + 9); c.lineTo(vx - 14, vy + 9); c.fill();
    eyeX = vx + facing * 1.2 + (glance?.x ?? 0) * 2; eyeY = vy + (glance?.y ?? 0);
    eyes(c, o.mood ?? 'idle', eyeX, eyeY, o.t, o.color);
    c.restore();
  }

  // ear cap
  c.fillStyle = col.shade;
  c.beginPath(); c.arc(-facing * 16, -41, 4.6, 0, Math.PI * 2); c.fill(); c.stroke();
  if (back) { c.beginPath(); c.arc(facing * 16, -41, 4.6, 0, Math.PI * 2); c.fill(); c.stroke(); }
  else if (fit.face) paintFace(c, fit.face, { facing, eyeX, eyeY, t: o.t, moving });
  if (fit.hat) paintHat(c, fit.hat, facing, o.t);
  c.restore();
}

/** A knocked-out technician: tipped over, visor cracked, no gore. Origin = body centre. */
export function drawBody(c: CanvasRenderingContext2D, color: number, t: number, look = 0) {
  const col = COLORS[color] ?? COLORS[0];
  c.save();
  c.fillStyle = col.shade;
  c.globalAlpha = 0.55;
  c.beginPath();
  c.ellipse(2, 9, 30, 12, 0, 0, Math.PI * 2);
  c.ellipse(-22, 4, 9, 5, 0.3, 0, Math.PI * 2);
  c.fill();
  c.globalAlpha = 1;
  c.translate(16, 6);
  c.rotate(-Math.PI / 2 - 0.12);
  drawChar(c, { color, outfit: look, t: 0, mood: 'dead', shadow: false });
  c.restore();
  // crack and sparks
  c.save();
  c.strokeStyle = '#dbeafe';
  c.lineWidth = 1.2;
  c.beginPath(); c.moveTo(-28, -6); c.lineTo(-22, -1); c.lineTo(-26, 4); c.lineTo(-20, 8); c.stroke();
  const k = Math.floor(t * 9 + color);
  if (k % 7 < 3) {
    c.strokeStyle = '#ffe07a';
    c.lineWidth = 1.6;
    c.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = ((k * 37 + i * 111) % 628) / 100;
      c.moveTo(-18 + Math.cos(a) * 5, -2 + Math.sin(a) * 5);
      c.lineTo(-18 + Math.cos(a) * 13, -2 + Math.sin(a) * 13);
    }
    c.stroke();
  }
  c.restore();
}

export function drawGhost(c: CanvasRenderingContext2D, color: number, t: number, facing: 1 | -1, look = 0) {
  const col = COLORS[color] ?? COLORS[0];
  const float = Math.sin(t * 2.6 + color) * 4;
  c.save();
  c.globalAlpha *= 0.55;
  c.translate(0, float - 8);
  c.fillStyle = col.hex;
  c.beginPath();
  c.moveTo(-14, -34);
  c.quadraticCurveTo(-14, -8, -6 - facing * 6, 4 + Math.sin(t * 6) * 3);
  c.quadraticCurveTo(0, -10, 6 - facing * 6, 2 + Math.sin(t * 6 + 2) * 3);
  c.quadraticCurveTo(14, -10, 14, -34);
  c.fill();
  c.beginPath(); c.arc(0, -42, 19, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#101a2e';
  rr(c, facing * 3.5 - 13.5, -49, 27, 18, 8.5); c.fill();
  eyes(c, 'closed', facing * 4.5, -40, t, color);
  const fit = unpackLook(look);
  if (fit.face) paintFace(c, fit.face, { facing, eyeX: facing * 4.7, eyeY: -40, t, moving: false });
  if (fit.hat) paintHat(c, fit.hat, facing, t);
  c.restore();
}

/** Sizes the canvas for the screen and clears it. Returns it ready to draw on. */
function prepare(canvas: HTMLCanvasElement) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth || Number(canvas.dataset.size) || 56;
  // not on the page yet: go by the intended size, not by a square
  const h = canvas.clientHeight || parseFloat(canvas.style.height) || w;
  if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const c = canvas.getContext('2d')!;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, canvas.width, canvas.height);
  return c;
}

/** Static or animated head-and-shoulders portrait into a canvas element. */
export function paintPortrait(canvas: HTMLCanvasElement, color: number, mood: Mood = 'idle', t = 0, dead = false, look = 0) {
  const c = prepare(canvas);
  // a tall hat needs headroom: frame a little higher and wider
  const hat = unpackLook(look).hat;
  const top = hat ? Math.min(-72, hatInfo(hat).top - 1) : -72;
  const units = Math.min(70, -12 - top);
  const s = Math.min(canvas.width / 50, canvas.height / units);
  c.translate(canvas.width / 2, canvas.height);
  c.scale(s, s);
  c.translate(0, -(top + units));
  drawChar(c, { color, outfit: look, t, mood: dead ? 'dead' : mood, shadow: false, alpha: dead ? 0.55 : 1 });
}

/** The technician from the feet up, for the wardrobe. A higher `top` crops the head off. */
export function paintFigure(canvas: HTMLCanvasElement, color: number, look: number, t = 0, mood: Mood = 'idle', top = -94, width = 56) {
  const c = prepare(canvas);
  const units = 5 - top;
  const s = Math.min(canvas.width / width, canvas.height / units);
  c.translate(canvas.width / 2, canvas.height / 2 - (top + units / 2) * s);
  c.scale(s, s);
  drawChar(c, { color, outfit: look, t, mood });
}
