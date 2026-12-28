// The technicians as jointed 3D figures: legs that walk, arms that swing, a
// round helmet with a lit face, and every skin, garment, hat and accessory of
// the wardrobe as a real shape. The front of a figure is +z, its feet are at 0.
import {
  BackSide, BufferAttribute, BufferGeometry, DoubleSide, Group, LatheGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry,
  SphereGeometry, Vector2, type CanvasTexture, type Material,
} from 'three';
import { COLORS } from '../../../shared/constants';
import { unpackLook } from '../../../shared/looks';
import { eyes, type Mood } from '../chars';
import { hatInfo, itemId, paintSkin, paintWear, sleeveOf } from '../outfits';
import { Batch, coneShape, crowdMaterials, latheShape, painted, rockShape, torusShape, type Materials } from './kit';

export type CrewKind = 'alive' | 'ghost' | 'body';

const INK = '#0a0f1e';
const TAU = Math.PI * 2;
const GLOVE = '#d9e2f2';

// ---------------------------------------------------------------- shared shapes

let torsoGeo: BufferGeometry | undefined, blobGeo: BufferGeometry, helmetGeo: BufferGeometry, visorGeo: BufferGeometry, eyeGeo: BufferGeometry, capeGeo: BufferGeometry;

function shapes() {
  if (torsoGeo) return;
  // radius of the suit at evenly spaced heights, so that drawings are not stretched
  const profile: [number, number][] = [[6, 9.6], [8, 12.2], [10, 13.2], [12, 13.5], [14, 13.5], [16, 13.3], [18, 13], [20, 12.7], [22, 12.3], [24, 11.7], [26, 10.8], [28, 8.6], [30, 3]];
  torsoGeo = new LatheGeometry(profile.map(([y, r]) => new Vector2(r, y)), 32, Math.PI, TAU);
  helmetGeo = new SphereGeometry(19, 36, 26, -Math.PI / 2, TAU);
  blobGeo = new PlaneGeometry(48, 40).rotateX(-Math.PI / 2);
  // the visor is a patch of a slightly larger ball, the eyes of one larger still
  const patch = (r: number) => new SphereGeometry(r, 28, 18, Math.PI / 2 - 0.71, 1.42, Math.PI / 2 + 0.105 - 0.475, 0.95);
  visorGeo = patch(19.3);
  eyeGeo = patch(19.55);
  // a cape: narrow at the shoulders, flaring and falling away towards the hem
  const pos: number[] = [], index: number[] = [], N = 10, M = 10;
  for (let j = 0; j <= M; j++) for (let i = 0; i <= N; i++) {
    const v = j / M, a = (i / N - 0.5) * 2;
    pos.push(a * (9 + v * 10), -v * 24, -v * 9 + a * a * (4 + v * 2) + Math.sin(a * 7) * v * 1.2);
  }
  for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) {
    const p = j * (N + 1) + i;
    index.push(p, p + N + 1, p + 1, p + 1, p + N + 1, p + N + 2);
  }
  capeGeo = new BufferGeometry();
  capeGeo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  capeGeo.setIndex(index);
  capeGeo.computeVertexNormals();
}

// ---------------------------------------------------------------- textures

const FULL: Record<string, string> = { lab: '#f1f4fa', tux: '#1d2234', hoodie: '#6b748c', captain: '#22305c', hawaii: '#0e9c9a', sailor: '#f1f4fa', winter: '#b8323d' };

/** The drawing of suit, skin and clothes wrapped around the body; its middle is the chest. */
function torsoTexture(color: number, look: number): CanvasTexture {
  const col = COLORS[color] ?? COLORS[0], fit = unpackLook(look), wear = itemId('wear', fit.wear);
  return painted(512, 192, (c) => {
    // same units as the drawing: x sideways from the chest, y negative upwards
    c.setTransform(512 / 82, 0, 0, 8, 256, 240);
    const fill = (x: number, y: number, w: number, h: number, style: string) => { c.fillStyle = style; c.fillRect(x, y, w, h); };
    const at = (dx: number, draw: () => void) => { c.save(); c.translate(dx, 0); draw(); c.restore(); };
    fill(-42, -31, 84, 26, col.hex);
    fill(-42, -13, 84, 8, col.shade);
    for (const dx of [-38, 0, 38]) at(dx, () => paintSkin(c, fit.skin));
    if (FULL[wear]) {
      fill(-42, -31, 84, 27, FULL[wear]);
      if (wear === 'sailor' || wear === 'winter' || wear === 'hawaii') for (const dx of [-36, 36]) at(dx, () => paintWear(c, fit.wear, 1, false));
    }
    if (wear === 'overalls') fill(-42, -13, 84, 8, '#3f74b8');
    if (wear === 'vest') for (const dx of [-41, 41]) at(dx, () => paintWear(c, fit.wear, 1, true));
    if (fit.wear) at(-2.5, () => paintWear(c, fit.wear, 1, false));
    if (wear === 'captain') { fill(-42, -9, 84, 1.8, '#ffd45e'); }
    if (wear === 'apron') fill(-42, -16, 84, 2, '#e0353f');
  }, 8);
}

function helmetTexture(color: number, look: number): CanvasTexture {
  const col = COLORS[color] ?? COLORS[0], fit = unpackLook(look);
  return painted(512, 256, (c) => {
    c.setTransform(512 / 119, 0, 0, 256 / 59.7, 256, 128 + 42 * (256 / 59.7));
    c.fillStyle = col.hex;
    c.fillRect(-61, -73, 122, 62);
    for (const dx of [-76, -38, 0, 38, 76]) { c.save(); c.translate(dx, 0); paintSkin(c, fit.skin); c.restore(); }
  }, 8);
}

let visorTex: CanvasTexture | undefined, blobTex: CanvasTexture | undefined;

function blobTexture() {
  return (blobTex ??= painted(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 4, 32, 32, 31);
    g.addColorStop(0, 'rgba(0,0,0,.62)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  }));
}
const eyeTex = new Map<string, CanvasTexture>();

function visorTexture() {
  return (visorTex ??= painted(162, 114, (c) => {
    c.beginPath(); c.roundRect(3, 3, 156, 108, 48);
    c.fillStyle = '#0d1628'; c.fill();
    c.save(); c.clip();
    c.fillStyle = 'rgba(130,190,255,.2)';
    c.beginPath(); c.moveTo(0, 0); c.lineTo(84, 0); c.lineTo(20, 114); c.lineTo(0, 114); c.fill();
    c.fillStyle = 'rgba(255,255,255,.22)';
    c.beginPath(); c.ellipse(36, 24, 22, 8, -0.5, 0, TAU); c.fill();
    c.restore();
    c.lineWidth = 7; c.strokeStyle = INK; c.beginPath(); c.roundRect(3, 3, 156, 108, 48); c.stroke();
  }));
}

/** The lit eyes for a mood, shared by everyone. */
function eyeTexture(mood: Mood) {
  let t = eyeTex.get(mood);
  if (!t) {
    eyeTex.set(mood, (t = painted(162, 114, (c) => {
      c.scale(6, 6);
      c.shadowColor = mood === 'angry' ? '#ff6b7d' : '#6fe8ff';
      c.shadowBlur = 8;
      eyes(c, mood, 13.5, 9.5, 1, 0);
    })));
  }
  return t;
}

// ---------------------------------------------------------------- materials

function outlineMaterial(): MeshBasicMaterial {
  const m = new MeshBasicMaterial({ color: INK, side: BackSide });
  m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed += normalize(normal) * 0.85;'); };
  return m;
}

// ---------------------------------------------------------------- hats and accessories

interface Moving { group: Group; tick: (t: number, moving: boolean) => void }

/** Hats around a helmet whose middle is (0, 0, 0) and whose radius is 19. */
function hat(b: Batch, id: string, extra: (make: (s: Batch) => void, y: number, tick: (g: Group, t: number) => void) => void) {
  switch (id) {
    case 'cap':
      b.dome(17.4, 0, 10, 0, '#e5484d', 'matte', { sy: 0.8 });
      b.cyl(11, 11, 1.8, 0, 12, 15.5, '#b42c33', 'matte', { rx: 0.12, sx: 1.25 }, 28);
      b.ball(2.2, 0, 24, 0, '#b42c33');
      b.cyl(3.4, 3.4, 1, 0, 17, 15.2, '#f6f8ff', 'matte', { rx: Math.PI / 2 - 0.45 });
      break;
    case 'beanie':
      b.dome(18.2, 0, 8, 0, '#2fa58c', 'matte', { sy: 0.95 });
      b.ring(17.4, 2.6, 0, 9.5, 0, '#22806c');
      b.ball(5.4, 0, 28, 0, '#f6f8ff');
      break;
    case 'hardhat':
      b.dome(18, 0, 10, 0, '#ffcc1f', 'gloss', { sy: 0.82 });
      b.cyl(21.5, 22, 1.6, 0, 11, 1.5, '#e0a800', 'gloss', { sz: 1.08 }, 36);
      b.box(6.5, 3, 30, 0, 23.6, 0, '#ffe27a', 'gloss', 1.4);
      break;
    case 'chef':
      b.cyl(13, 13.5, 16, 0, 22, 0, '#f8fafc', 'matte', undefined, 28);
      for (const [x, y, z, r] of [[-8, 31, 0, 8.5], [8, 31, 0, 8.5], [0, 34, 0, 9.5], [0, 31, 7, 8], [0, 31, -7, 8]]) b.ball(r, x, y, z, '#f8fafc');
      b.ring(13.6, 0.9, 0, 16, 0, '#c9d2e3');
      break;
    case 'tophat':
      b.cyl(21, 21, 1.8, 0, 16.5, 0, '#171a29', 'gloss', undefined, 36);
      b.cyl(12.6, 12, 27, 0, 30.5, 0, '#222639', 'gloss', undefined, 32);
      b.cyl(12.7, 12.5, 5, 0, 20.5, 0, '#e0353f', 'matte', undefined, 32);
      break;
    case 'crown': {
      b.add(latheShape([[13.2, 15], [14.6, 15], [14.6, 22], [13.2, 22], [13.2, 15]], 32), '#ffd23e', 'metal', 0, 0, 0);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        b.add(coneShape(3.4, 9), '#ffd23e', 'metal', Math.sin(a) * 13.8, 26, Math.cos(a) * 13.8);
        b.ball(1.4, Math.sin(a) * 13.8, 31, Math.cos(a) * 13.8, '#fff2a8', 'gloss');
      }
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + 0.52;
        b.ball(2, Math.sin(a) * 14.4, 18.5, Math.cos(a) * 14.4, i % 3 === 0 ? '#e5484d' : '#3b6fe8', 'gloss');
      }
      b.ball(2.6, 0, 18.5, 14.6, '#e5484d', 'gloss');
      break;
    }
    case 'party':
      b.add(coneShape(11.5, 27, 24), '#8b5cf6', 'gloss', 0, 29.5, 0);
      b.ring(8.3, 1.2, 0, 24.5, 0, '#ffd23e');
      b.ring(4.8, 1.1, 0, 33.5, 0, '#5eead4');
      b.ball(4, 0, 44, 0, '#ff6fae');
      break;
    case 'santa':
      b.cyl(9.5, 15.5, 12, 0, 20, 0, '#d7303c', 'matte', undefined, 24);
      b.ball(9.5, 1, 26, 0, '#d7303c');
      b.rod([1, 27, 0], [12, 29, -2], 6, '#d7303c', 'matte', 12);
      b.ball(6, 12, 29, -2, '#d7303c');
      b.rod([12, 29, -2], [20, 21, -3], 3.6, '#d7303c', 'matte', 10);
      b.ball(5, 21, 19, -3, '#f8fafc');
      b.ring(15.6, 3, 0, 14.5, 0, '#f8fafc');
      break;
    case 'cowboy':
      b.add(latheShape([[0, 0], [18, 0], [24, 2], [27, 6], [25.6, 6.4], [23, 3.6], [18, 1.8], [0, 1.8]], 36), '#8a5a32', 'matte', 0, 14.5, 0, { sz: 0.86 });
      b.add(latheShape([[13, 0], [12, 8], [10.8, 14], [6.5, 16], [0, 13.6]], 28), '#9b683c', 'matte', 0, 16, 0);
      b.cyl(12.9, 13.2, 3.2, 0, 18.4, 0, '#4a2c17', 'matte', undefined, 28);
      break;
    case 'headphones':
      b.add(torusShape(21.4, 1.9, Math.PI), '#394160', 'metal', 0, 0, 0);
      for (const s of [-1, 1]) {
        b.cyl(8, 8, 5.4, s * 20.8, 0, 0, '#394160', 'gloss', { rz: Math.PI / 2 }, 24);
        b.ring(4.4, 1.1, s * 23.8, 0, 0, '#5eead4', 'glow', { rx: -Math.PI / 2, rz: Math.PI / 2 });
      }
      break;
    case 'catears':
      for (const s of [-1, 1]) {
        b.add(coneShape(7.4, 14, 4), '#2b2f44', 'matte', s * 11.5, 20, 0, { rz: -s * 0.46, sz: 0.55 });
        b.add(coneShape(4.4, 8.6, 4), '#ff9cc0', 'matte', s * 11.3, 19.4, 2.4, { rz: -s * 0.46, sz: 0.3 });
      }
      break;
    case 'halo':
      extra((s) => s.ring(12, 1.8, 0, 0, 0, '#ffe36b', 'glow'), 26, (g, t) => { g.position.y = 26 + Math.sin(t * 2.4) * 1.2; });
      break;
    case 'wizard':
      b.cyl(22, 22, 1.8, 0, 13.5, 0, '#38319a', 'matte', undefined, 36);
      b.cyl(5.4, 13.6, 22, 0, 25, 0, '#4a40bd', 'matte', undefined, 24);
      b.add(coneShape(5.4, 14, 20), '#4a40bd', 'matte', -3.4, 41.4, 0, { rz: 0.5 });
      for (const [x, y, z, r] of [[3.4, 21, 11, 3], [-4.6, 29, 7.4, 2.2], [6, 30, -5, 2]]) b.add(rockShape(r), '#ffe36b', 'glow', x, y, z, { rz: 0.4 });
      break;
    case 'pirate':
      b.dome(18, 0, 10, 0, '#20222e', 'matte', { sy: 0.72 });
      for (const s of [-1, 1]) {
        b.dome(21, 0, 11, s * 12.5, '#20222e', 'matte', { sy: 0.78, sz: 0.2 });
        b.add(torusShape(21, 0.9, Math.PI), '#ffd45e', 'metal', 0, 11, s * 14.5, { sy: 0.78 });
      }
      b.ball(3.2, 0, 20, 17, '#f6f8ff');
      for (const s of [-1, 1]) b.rod([-4, 16 - s * 2.6, 17], [4, 16 + s * 2.6, 17], 0.9, '#f6f8ff', 'matte');
      break;
    case 'propeller':
      b.dome(15.4, 0, 12.5, 0, '#3b6fe8', 'gloss', { sy: 0.72 });
      b.ring(15.2, 1.7, 0, 13, 0, '#ffd23e');
      b.cyl(1, 1, 9, 0, 27.5, 0, INK, 'metal');
      extra((s) => {
        for (const [x, col] of [[-7.4, '#e5484d'], [7.4, '#35b35c']] as const) s.ball(7, x, 0, 0, col, 'gloss', { sy: 0.14, sz: 0.36 });
        s.ball(2.2, 0, 0, 0, '#ffd23e', 'gloss');
      }, 32.4, (g, t) => { g.rotation.y = t * 11; });
      break;
    case 'flower':
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU;
        b.ball(5, -11.5 + Math.cos(a) * 5.6, 15.5 + Math.sin(a) * 5.6, 11.5, '#ff86bd', 'matte', { sz: 0.55, ry: -0.55 });
      }
      b.ball(3.8, -12.4, 15.5, 13.4, '#ffd23e', 'gloss');
      b.ball(5, -4.6, 16.6, 10.4, '#35b35c', 'matte', { sy: 0.45, sz: 0.5 });
      break;
    case 'antlers':
      for (const s of [-1, 1]) {
        const c = '#b07a48';
        for (const [a, z, r] of [[[8, 16], [16, 27], 2.2], [[16, 27], [15, 40], 1.8], [[13, 23], [24, 27], 1.5], [[16, 31], [23, 39], 1.3]] as [[number, number], [number, number], number][]) {
          b.rod([s * a[0], a[1], 0], [s * z[0], z[1], 0], r, c, 'matte');
          b.ball(r, s * z[0], z[1], 0, c);
        }
      }
      break;
  }
}

/** Things worn on the face: around the visor, whose middle is (0, -2, 19). */
function faceItem(head: Batch, chest: Batch, id: string) {
  const eyesAt = [-6.3, 6.3];
  switch (id) {
    case 'glasses':
      for (const x of eyesAt) head.add(torusShape(5.3, 0.75), '#ffd45e', 'metal', x, -2, 19.1, { ry: x * 0.052 });
      head.rod([-1.2, -1, 19.8], [1.2, -1, 19.8], 0.6, '#ffd45e');
      break;
    case 'shades':
      for (const x of eyesAt) {
        head.ball(5, x, -2.2, 19, '#171a2e', 'gloss', { sx: 1.08, sy: 0.8, sz: 0.24, ry: x * 0.052 });
        head.add(torusShape(5, 0.6), '#8d99bd', 'metal', x, -2.2, 19.1, { sx: 1.1, sy: 0.82, ry: x * 0.052 });
        head.rod([x - 2.6, -0.6, 20.7], [x - 0.4, -0.2, 21], 0.45, '#ffffff', 'glow');
      }
      head.rod([-1.2, -0.8, 20], [1.2, -0.8, 20], 0.6, '#8d99bd');
      for (const s of [-1, 1]) head.rod([s * 11.6, -0.8, 17.4], [s * 19.2, 0.6, 3], 0.6, '#8d99bd');
      break;
    case 'monocle':
      head.add(torusShape(5.6, 0.8), '#ffd45e', 'metal', 6.3, -2, 19.1, { ry: 0.33 });
      head.rod([10.8, -4.4, 17.6], [8, -16, 13.2], 0.4, '#ffd45e');
      break;
    case 'patch':
      head.cyl(5.8, 5.8, 1.6, -6.3, -2, 19.6, '#161a2b', 'matte', { rx: Math.PI / 2, rz: 0.3 }, 20);
      head.add(torusShape(19.6, 0.8), INK, 'matte', 0, 0, 0, { rx: Math.PI / 2 - 0.12, ry: -0.42 });
      break;
    case 'moustache':
      for (const s of [-1, 1]) {
        head.ball(6.4, s * 5.6, -10.6, 16.2, '#4a2f1c', 'matte', { sx: 1.15, sy: 0.46, sz: 0.62, rz: s * 0.28, ry: s * 0.34 });
        head.ball(2.2, s * 12.6, -9, 13.8, '#4a2f1c');
      }
      break;
    case 'beard':
      for (const [x, y, z, r] of [[0, -15, 13.2, 5.6], [-5.6, -13.6, 13, 4.8], [5.6, -13.6, 13, 4.8], [-9.8, -10.6, 12.4, 3.6], [9.8, -10.6, 12.4, 3.6], [0, -19.6, 12, 4.4], [-3.4, -17.6, 13.4, 3.8], [3.4, -17.6, 13.4, 3.8]]) head.ball(r, x, y, z, '#eef1f7');
      break;
    case 'scarf':
      chest.ring(12.2, 3.4, 0, 25.6, 0, '#ffb000');
      chest.box(6.4, 15, 3, 5.6, 17.5, 13.4, '#e59400', 'matte', 1.4, { rz: 0.1, rx: -0.08 });
      break;
    case 'bowtie':
      for (const s of [-1, 1]) chest.add(coneShape(4.6, 7.4, 4), '#e0353f', 'matte', s * 4.4, 21.5, 14, { rz: s * (Math.PI / 2), sz: 0.55 });
      chest.ball(2.6, 0, 21.5, 14.4, '#ff6b72', 'gloss');
      break;
    case 'goggles':
      head.ring(16.6, 1.5, 0, 9.6, 0, '#232a40');
      for (const s of [-1, 1]) {
        head.cyl(5.6, 5.6, 3.6, s * 6.4, 10, 16.4, '#ffb000', 'metal', { rx: Math.PI / 2 - 0.4, rz: -s * 0.36 }, 20);
        head.ball(3.9, s * 7, 10.6, 17.8, '#8fe2ff', 'gloss', { sz: 0.5, ry: s * 0.36 });
      }
      break;
    case 'medal':
      chest.box(2.6, 8, 1, 4.6, 20, 13.2, '#3b6fe8', 'matte', 0, { rz: 0.45 });
      chest.box(2.6, 8, 1, 8, 20, 12.6, '#e5484d', 'matte', 0, { rz: -0.45, ry: 0.5 });
      chest.cyl(4.4, 4.4, 1.4, 6.2, 15, 13.4, '#ffd45e', 'metal', { rx: Math.PI / 2, rz: -0.45 }, 20);
      chest.add(rockShape(2.2), '#b98710', 'metal', 6.6, 15, 14.3, { sz: 0.35 });
      break;
    case 'nose':
      head.ball(4.6, 0, -8.6, 19.6, '#ff3b4c', 'gloss');
      break;
    case 'hearteyes':
      for (const x of eyesAt) {
        for (const s of [-1, 1]) head.ball(2.9, x + s * 2.1, -0.8, 20.2, '#ff5c9e', 'glow', { sz: 0.45 });
        head.add(coneShape(4.6, 5.6, 16), '#ff5c9e', 'glow', x, -4.8, 20.2, { rz: Math.PI, sz: 0.3 });
      }
      head.rod([-1.6, 0, 20.6], [1.6, 0, 20.6], 0.8, '#ff5c9e', 'glow');
      break;
  }
}

// ---------------------------------------------------------------- the figure

export class Crew {
  readonly root = new Group();
  private body = new Group();               // everything, tipped over when knocked out
  private upper = new Group();              // bobs and leans while walking
  private head = new Group();
  private arms: Group[] = [];
  private legs: Group[] = [];
  private antenna: Group | null = null;
  private cape: Mesh | null = null;
  private tail: Group | null = null;
  private moving: Moving[] = [];
  private sparks: Group | null = null;
  private mats: Materials = crowdMaterials();
  private eyeMat: MeshBasicMaterial;
  private own: { dispose(): void }[] = [];
  private fading: Material[] = [];
  private sheer = new Set<Material>();       // see-through even when the figure is solid
  private opacity = 1;
  private readonly seed: number;

  constructor(color: number, look: number, readonly kind: CrewKind, outline: boolean) {
    shapes();
    this.seed = color;
    const col = COLORS[color] ?? COLORS[0], fit = unpackLook(look);
    const keep = <T extends { dispose(): void }>(x: T) => { this.own.push(x); return x; };
    const surfaces = [...new Set(Object.values(this.mats))];
    for (const m of surfaces) keep(m);
    const torsoMat = keep(new MeshStandardMaterial({ map: keep(torsoTexture(color, look)), roughness: 0.58, metalness: 0.08 }));
    const helmetMat = keep(new MeshStandardMaterial({ map: keep(helmetTexture(color, look)), roughness: 0.3, metalness: 0.16 }));
    const visorMat = keep(new MeshStandardMaterial({ map: visorTexture(), roughness: 0.12, metalness: 0.45, alphaTest: 0.5 }));
    this.eyeMat = keep(new MeshBasicMaterial({ map: eyeTexture(kind === 'body' ? 'dead' : 'idle'), alphaTest: 0.2, transparent: true, depthWrite: false, toneMapped: false }));
    const ink = outline && kind !== 'ghost' ? keep(outlineMaterial()) : null;
    this.fading = [...surfaces, torsoMat, helmetMat, visorMat, ...(ink ? [ink] : [])];
    this.sheer.add(this.mats.glass);

    const shadows = kind === 'alive' || kind === 'body';
    const mesh = (geo: BufferGeometry, mat: Material, into: Group, lined = false) => {
      const m = new Mesh(geo, mat);
      m.castShadow = shadows; m.receiveShadow = kind !== 'ghost';
      into.add(m);
      if (lined && ink) into.add(new Mesh(geo, ink));
      return m;
    };
    const weld = (b: Batch, into: Group) => {
      for (const m of b.build(into, this.mats, shadows)) keep(m.geometry);
    };

    this.root.add(this.body);
    this.body.add(this.upper);
    if (kind === 'alive') {
      // where the feet meet the floor it is darker than the lamps alone would make it
      const blob = keep(new MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false }));
      this.sheer.add(blob);
      this.fading.push(blob);
      const disc = new Mesh(blobGeo, blob);
      disc.position.y = 0.9;
      this.root.add(disc);
    }
    mesh(torsoGeo!, torsoMat, this.upper, true);

    // head
    this.head.position.y = 42;
    this.upper.add(this.head);
    mesh(helmetGeo, helmetMat, this.head, true);
    mesh(visorGeo, visorMat, this.head).castShadow = false;   // lies within the helmet's shadow
    const eyesMesh = new Mesh(eyeGeo, this.eyeMat);
    eyesMesh.renderOrder = 2;
    this.head.add(eyesMesh);

    const headBits = new Batch(), chest = new Batch();
    for (const s of [-1, 1]) {
      headBits.cyl(5, 5, 4.4, s * 18.4, 1, 0, col.shade, 'gloss', { rz: Math.PI / 2 }, 20);
      headBits.ring(2.6, 0.8, s * 20.8, 1, 0, INK, 'matte', { rx: -Math.PI / 2, rz: Math.PI / 2 });
    }
    // air pack and bottom of the suit
    chest.cyl(9.6, 9.6, 0.6, 0, 6.2, 0, col.shade);
    chest.box(19, 21, 10, 0, 18, -15, '#c3cde4', 'metal', 4);
    chest.box(13, 3.6, 1, 0, 19, -20.2, col.shade, 'gloss', 0);
    chest.box(13, 2.2, 1, 0, 13, -20.2, col.shade, 'gloss', 0);
    for (const s of [-1, 1]) chest.cyl(2.6, 2.6, 17, s * 8.4, 19, -19, '#8d99bd', 'metal');
    if (!fit.wear) {
      chest.ball(2.1, 3.4, 18, 12.8, '#aef6ff', 'glow');
      chest.ring(2.8, 0.7, 3.4, 18, 13, INK, 'matte', { rx: -Math.PI / 2 });
    }

    const hatId = itemId('hat', fit.hat);
    if (fit.hat) hat(headBits, hatId, (make, y, tick) => {
      const g = new Group();
      g.position.y = y;
      const b = new Batch();
      make(b);
      weld(b, g);
      this.head.add(g);
      this.moving.push({ group: g, tick: (t) => tick(g, t) });
    });
    if (fit.face) faceItem(headBits, chest, itemId('face', fit.face));
    if (!fit.hat || hatInfo(fit.hat).antenna) {
      const g = (this.antenna = new Group());
      g.position.set(-5.4, 17.6, -2);
      const b = new Batch();
      b.cyl(1, 1.4, 11, 0, 5.5, 0, INK, 'metal');
      b.ball(3.9, 0, 12, 0, col.hex, 'gloss');
      weld(b, g);
      this.head.add(g);
    }

    const wearId = itemId('wear', fit.wear);
    if (wearId === 'hoodie') headBits.ball(13.5, 0, -11, -13, '#58607a', 'matte', { sx: 1.12, sy: 0.86, sz: 0.7 });
    if (wearId === 'cape') {
      const cape = keep(new MeshStandardMaterial({ color: '#6b35b8', roughness: 0.62, metalness: 0.1, side: DoubleSide }));
      const gold = keep(new MeshStandardMaterial({ color: '#ffcc4d', roughness: 0.4, metalness: 0.6 }));
      this.fading.push(cape, gold);
      const m = (this.cape = mesh(capeGeo, cape, this.upper));
      m.position.set(0, 27, -21);
      const hem = keep(new BufferGeometry().copy(capeGeo));
      // the gold edge is the last row of the cloth, drawn a touch further out
      const index = [];
      for (let i = 0; i < 10; i++) { const p = 9 * 11 + i; index.push(p, p + 11, p + 1, p + 1, p + 11, p + 12); }
      hem.setIndex(index);
      const edge = new Mesh(hem, gold);
      edge.position.z = -0.35;
      m.add(edge);
      chest.ball(2.6, 0, 23.6, 13, '#ffcc4d', 'metal');
      for (const s of [-1, 1]) chest.rod([0, 23.6, 13], [s * 10.5, 27, 5], 0.9, '#ffcc4d');
    }
    weld(headBits, this.head);
    weld(chest, this.upper);

    // arms swing from the shoulders
    const sleeve = sleeveOf(fit.wear);
    for (const s of [-1, 1]) {
      const g = new Group();
      g.position.set(s * 13.4, 23, 0);
      const b = new Batch(), c = sleeve ?? col.shade;
      b.ball(4.6, 0, 0, 0, c);
      b.cyl(4.4, 3.8, 11, 0, -5.5, 0, c, 'matte', undefined, 14);
      b.cyl(4.4, 4.4, 2, 0, -10.6, 0, sleeve ? sleeve : col.hex, 'gloss', undefined, 14);
      b.ball(4.2, 0, -14, 0, GLOVE, 'gloss');
      weld(b, g);
      this.upper.add(g);
      this.arms.push(g);
    }

    if (kind === 'ghost') {
      // no legs: a wisp that waves behind
      const g = (this.tail = new Group());
      g.position.set(0, 8, 0);
      const tail = keep(new MeshStandardMaterial({ color: col.hex, roughness: 0.5, emissive: col.hex, emissiveIntensity: 0.25 }));
      this.fading.push(tail);
      const cone = keep(new LatheGeometry([[0.2, -20], [3, -13], [6.6, -7], [9.6, -2], [10, 0]].map(([r, y]) => new Vector2(r, y)), 20));
      mesh(cone, tail, g);
      this.upper.add(g);
      for (const m of [torsoMat, helmetMat]) { m.emissive.set(col.hex); m.emissiveIntensity = 0.22; }
    } else for (const s of [-1, 1]) {
      const g = new Group();
      g.position.set(s * 6.6, 10, 0);
      const b = new Batch();
      b.cyl(4.6, 4.4, 6, 0, -2.5, 0, col.shade, 'matte', undefined, 14);
      b.box(11.4, 6.4, 14.4, 0, -6, 1.8, col.shade, 'gloss', 3);
      b.box(11.8, 1.8, 14.8, 0, -9.1, 1.8, INK, 'matte', 0.8);
      weld(b, g);
      this.body.add(g);
      this.legs.push(g);
    }

    if (kind === 'ghost') this.apply(0.55);
    if (kind === 'body') this.lieDown(col.shade, weld);
    this.pose(0, 0, false, 'idle');
  }

  /** Knocked out: on the back, in a puddle of its own colour, with a few sparks. No gore. */
  private lieDown(color: string, weld: (b: Batch, into: Group) => void) {
    this.body.rotation.set(-Math.PI / 2, 0, 0.1);
    this.body.position.set(0, 19, 30);
    this.arms[0].rotation.set(0.4, 0, -1.1);
    this.arms[1].rotation.set(-0.3, 0, 0.8);
    this.legs[0].rotation.z = -0.28;
    this.legs[1].rotation.set(-0.5, 0, 0.2);
    const puddle = new MeshStandardMaterial({ color, roughness: 0.1, metalness: 0.35, transparent: true, opacity: 0.72, depthWrite: false });
    const disc = new LatheGeometry([new Vector2(1, 0), new Vector2(0, 0)], 28);
    this.own.push(puddle, disc);
    for (const [x, z, rx, rz] of [[2, 4, 36, 27], [-22, -18, 14, 11], [20, 26, 12, 16], [30, -6, 5, 5]]) {
      const m = new Mesh(disc, puddle);
      m.position.set(x, 1 + rx * 0.004, z);
      m.scale.set(rx, 1, rz);
      m.receiveShadow = true;
      this.root.add(m);
    }
    const g = (this.sparks = new Group());
    g.position.set(-6, 40, -12);
    const b = new Batch();
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + 0.4;
      b.rod([Math.cos(a) * 2.4, Math.sin(a * 2) * 2, Math.sin(a) * 2.4], [Math.cos(a) * 6.5, Math.sin(a * 2) * 5, Math.sin(a) * 6.5], 0.35, '#ffe07a', 'glow');
    }
    weld(b, g);
    this.root.add(g);
  }

  private apply(opacity: number) {
    for (const m of this.fading) {
      const see = opacity < 0.99 || this.sheer.has(m);
      if (m.transparent !== see) { m.transparent = see; m.needsUpdate = true; }
      m.opacity = m === this.mats.glass ? 0.3 * opacity : opacity;
    }
    this.eyeMat.opacity = opacity;
  }

  fade(opacity: number) {
    const to = Math.round((this.kind === 'ghost' ? opacity * 0.55 : opacity) * 20) / 20;
    if (to === this.opacity) return;
    this.opacity = to;
    this.apply(to);
  }

  /** Put the figure into the pose of this moment. */
  pose(time: number, walk: number, moving: boolean, mood: Mood) {
    for (const m of this.moving) m.tick(time, moving);
    if (this.kind === 'body') {
      if (this.sparks) this.sparks.visible = Math.floor(time * 9 + this.seed) % 7 < 3;
      return;
    }
    const s = this.seed;
    const blink = mood === 'idle' && ((time * 1000 + s * 977) % (3100 + s * 130)) < 120;
    this.eyeMat.map = eyeTexture(this.kind === 'ghost' || blink ? 'closed' : mood);
    const bob = moving ? Math.abs(Math.sin(walk)) * 2.6 : Math.sin(time * 2.4 + s) * 0.55;
    this.upper.position.y = this.kind === 'ghost' ? 6 + Math.sin(time * 2.6 + s) * 4 : bob;
    this.upper.rotation.x = this.kind === 'ghost' ? 0.16 : moving ? 0.09 : 0;
    this.upper.rotation.z = moving ? Math.sin(walk) * 0.045 : 0;
    this.head.rotation.y = moving || this.kind === 'ghost' ? 0 : Math.sin(time * 0.62 + s * 2.3) * Math.sin(time * 0.23 + s) * 0.42;
    this.arms.forEach((arm, i) => {
      const side = i ? 1 : -1;
      arm.rotation.x = moving ? Math.sin(walk + (i ? 0 : Math.PI)) * 0.75 : Math.sin(time * 2.4 + s + i) * 0.05;
      arm.rotation.z = side * (mood === 'shock' ? 0.62 : 0.17);
    });
    this.legs.forEach((leg, i) => {
      const swing = moving ? Math.sin(walk + (i ? Math.PI : 0)) : 0;
      leg.rotation.x = -swing * 0.7;
      leg.position.y = 10 + Math.max(0, Math.cos(walk + (i ? Math.PI : 0))) * (moving ? 2.4 : 0);
    });
    if (this.antenna) {
      this.antenna.rotation.x = moving ? -0.3 + Math.sin(walk * 2) * 0.14 : Math.sin(time * 5 + s) * 0.05;
      this.antenna.rotation.z = Math.sin(time * 3.1 + s) * 0.06;
    }
    if (this.cape) this.cape.rotation.x = moving ? 0.55 + Math.sin(time * 11) * 0.1 : this.kind === 'ghost' ? 0.4 : 0.03 + Math.sin(time * 2.2 + s) * 0.025;
    if (this.tail) { this.tail.rotation.x = 0.5 + Math.sin(time * 4 + s) * 0.18; this.tail.rotation.z = Math.sin(time * 6 + s) * 0.2; }
  }

  dispose() {
    this.root.removeFromParent();
    for (const o of this.own) o.dispose();
    this.own.length = 0;
  }
}
