// The first-person view. The station is built in WebGL from the same tile grid,
// furniture list and drawings as the view from above; crew members are flat
// cut-outs that turn towards you. Names, task arrows and the small map are drawn
// on a second canvas on top. It shows nothing the top view would not: the server
// only sends who is in your line of sight.
//
// World x and y of the 2D game are x and z here; y points up.
import type { View } from '../../shared/types';
import { BUTTON, CORRIDORS, DOORS, FIX_STATIONS, GRID_H, GRID_W, PROPS, ROOMS, STATIONS, TILE, VENTS, WORLD_H, WORLD_W, roomAt, roomName, vent, type Prop } from '../../shared/map';
import { prefs } from '../prefs';
import { drawBody, drawChar, drawGhost, type Mood } from './chars';
import { COLORS } from '../../shared/constants';
import { isWall, paintDecor, paintTallWall, wallDecor } from './decor';
import { paintConsole, paintPanel, paintProp, paintStatic, shade } from './mapart';
import { hatInfo } from './outfits';
import { unpackLook } from '../../shared/looks';
import type { Frame, Renderer } from './renderer';

const WALL_H = 96;
const EYE = 52;
const PERSON = 0.86;          // crew are a little smaller than the map art, so doors and walls tower over them
const CHUNK = 640;            // world units per floor texture
const ATLAS_W = 2048;
const ATLAS_H = 4096;          // walls, fittings, furniture and consoles together
const STRIDE = 9;             // position 3, uv 2, colour 4

type C = CanvasRenderingContext2D;
type RGB = [number, number, number];
interface UV { u0: number; v0: number; u1: number; v1: number }
type V3 = [number, number, number];

const rgb = (hex: string): RGB => {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const WHITE: RGB = [1, 1, 1];
const grey = (v: number): RGB => [v, v, v];

/** Collects triangles. Corners run bottom left, bottom right, top right, top left. */
class Mesh {
  data: number[] = [];
  private vert(p: V3, u: number, v: number, c: RGB, a: number) { this.data.push(p[0], p[1], p[2], u, v, c[0] * a, c[1] * a, c[2] * a, a); }
  tri(p: [V3, V3, V3], t: [number, number][], c: RGB, a = 1) { for (let i = 0; i < 3; i++) this.vert(p[i], t[i][0], t[i][1], c, a); }
  quad(p0: V3, p1: V3, p2: V3, p3: V3, uv: UV, c: RGB = WHITE, a = 1) {
    this.vert(p0, uv.u0, uv.v1, c, a); this.vert(p1, uv.u1, uv.v1, c, a); this.vert(p2, uv.u1, uv.v0, c, a);
    this.vert(p0, uv.u0, uv.v1, c, a); this.vert(p2, uv.u1, uv.v0, c, a); this.vert(p3, uv.u0, uv.v0, c, a);
  }
  /** A quad lying on the floor, turned by `turn` radians. */
  flat(x: number, y: number, z: number, w: number, d: number, uv: UV, c: RGB = WHITE, a = 1, turn = 0) {
    const cs = Math.cos(turn), sn = Math.sin(turn);
    const at = (dx: number, dz: number): V3 => [x + dx * cs - dz * sn, y, z + dx * sn + dz * cs];
    this.quad(at(-w / 2, d / 2), at(w / 2, d / 2), at(w / 2, -d / 2), at(-w / 2, -d / 2), uv, c, a);
  }
}

/** One big texture for walls, furniture and everything on them. */
class Atlas {
  readonly canvas = document.createElement('canvas');
  private c: C;
  private x = 0;
  private y = 0;
  private row = 0;
  white: UV;

  constructor() {
    this.canvas.width = ATLAS_W;
    this.canvas.height = ATLAS_H;
    this.c = this.canvas.getContext('2d')!;
    this.white = this.add(8, 8, 1, (c) => { c.fillStyle = '#fff'; c.fillRect(-4, -4, 16, 16); });
    const du = 2 / ATLAS_W, dv = 2 / ATLAS_H;
    this.white = { u0: this.white.u0 + du, v0: this.white.v0 + dv, u1: this.white.u1 - du, v1: this.white.v1 - dv };
  }

  /** `paint` draws in world units with (0, 0) at the top left of a w by h area. */
  add(w: number, h: number, scale: number, paint: (c: C) => void): UV {
    const pw = Math.ceil(w * scale), ph = Math.ceil(h * scale), gap = 8;
    if (this.x + pw > ATLAS_W) { this.x = 0; this.y += this.row + gap; this.row = 0; }
    if (this.y + ph > ATLAS_H) { console.warn('3D texture atlas is full'); return this.white; }
    const c = this.c;
    c.save();
    c.translate(this.x, this.y);
    c.beginPath(); c.rect(0, 0, pw, ph); c.clip();
    c.scale(scale, scale);
    paint(c);
    c.restore();
    const uv = { u0: this.x / ATLAS_W, v0: this.y / ATLAS_H, u1: (this.x + pw) / ATLAS_W, v1: (this.y + ph) / ATLAS_H };
    this.x += pw + gap;
    this.row = Math.max(this.row, ph);
    return uv;
  }
}

// how tall furniture is, what colour its sides have, and whether it is round
const FURNITURE: Record<string, [number, string, boolean?]> = {
  table: [28, '#8b97bd', true], smalltable: [24, '#8b97bd', true], planter: [20, '#6b4f35'], bed: [20, '#c9d4ea'], scanner: [2, '#2f8f86'],
  cabinet: [68, '#8b96ba'], turbine: [46, '#6a5a60'], pipes: [58, '#6b7ba6'], core: [88, '#2b6fa8', true], coil: [68, '#4a5478', true],
  bench: [30, '#7a5a3a'], crate: [36, '#8a6a42'], lathe: [36, '#56628a'], desk: [30, '#4a5478'], chair: [18, '#59668f'],
  locker: [74, '#59668f'], generator: [42, '#5a5668'], cables: [1.5, '#333a52'], barrel: [34, '#8a4a3a', true], labbench: [30, '#d5dcec'],
  tank: [64, '#3f9c94', true], bed_plants: [18, '#5b4632'], o2tank: [62, '#6fa8c8', true], fan: [12, '#4a6478', true], telescope: [54, '#4b4f86'],
  helm: [32, '#3f5a86'], captain: [38, '#3b6fa0'], console: [32, '#3f5a86'], bunk: [30, '#8a5f50'], sofa: [24, '#a86a52'],
  antenna: [50, '#4a6a62'], rack: [74, '#3c4560'],
};

type Side = 'panel' | 'crate' | 'doors' | 'grille' | 'cloth' | 'rack';
const SIDES: Record<string, Side> = {
  crate: 'crate', cabinet: 'doors', locker: 'doors', desk: 'doors', labbench: 'doors', bench: 'doors', lathe: 'grille', turbine: 'grille',
  generator: 'grille', pipes: 'grille', fan: 'grille', bed: 'cloth', bunk: 'cloth', sofa: 'cloth', rack: 'rack', console: 'rack', helm: 'rack',
};

/** Furniture sides in greys, 64 by 64; the piece's own colour is multiplied over them. */
function paintSide(c: C, kind: Side) {
  const box = (x: number, y: number, w: number, h: number, col: string) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
  box(0, 0, 64, 64, '#eee');
  if (kind === 'crate') {
    c.strokeStyle = '#a8a8a8'; c.lineWidth = 7;
    c.beginPath(); c.moveTo(6, 6); c.lineTo(58, 58); c.moveTo(58, 6); c.lineTo(6, 58); c.stroke();
    c.strokeStyle = '#888'; c.lineWidth = 9; c.strokeRect(3, 3, 58, 58);
  } else if (kind === 'doors') {
    for (const x of [3, 33]) { box(x, 5, 28, 49, '#d0d0d0'); box(x + 2, 7, 24, 45, '#fafafa'); for (let i = 0; i < 3; i++) box(x + 6, 12 + i * 5, 16, 2, '#999'); }
    box(27, 30, 3, 10, '#555'); box(34, 30, 3, 10, '#555');
  } else if (kind === 'grille') {
    box(6, 10, 52, 40, '#777');
    for (let y = 13; y < 48; y += 7) box(8, y, 48, 4, '#d8d8d8');
  } else if (kind === 'cloth') {
    box(0, 0, 64, 26, '#fff'); box(0, 26, 64, 3, '#bbb');
    for (let x = 8; x < 64; x += 16) box(x, 30, 3, 28, '#d4d4d4');
  } else if (kind === 'rack') {
    for (let y = 6; y < 52; y += 11) { box(5, y, 54, 8, '#aaa'); box(9, y + 3, 4, 3, '#7f7'); box(16, y + 3, 4, 3, '#fd7'); box(30, y + 3, 24, 2, '#666'); }
  } else {
    box(5, 9, 54, 42, '#d6d6d6'); box(7, 11, 50, 38, '#f4f4f4');
    for (const [x, y] of [[10, 14], [52, 14], [10, 44], [52, 44]]) box(x, y, 3, 3, '#888');
  }
  box(0, 56, 64, 8, '#777');         // plinth
  box(0, 0, 1.5, 64, '#999');        // seam between segments
}

// hoops, coils and light rings around the round things: [height above floor, width, colour]
const BANDS: Record<string, [number, number, string][]> = {
  core: [[14, 8, '#9af0ff'], [40, 8, '#9af0ff'], [66, 8, '#9af0ff']],
  coil: [[8, 7, '#e08a3c'], [23, 7, '#e08a3c'], [38, 7, '#e08a3c'], [53, 7, '#e08a3c']],
  tank: [[5, 5, '#1f4f4a'], [22, 20, '#8ff5e4'], [52, 5, '#1f4f4a']],
  o2tank: [[7, 4, '#2f5a75'], [28, 11, '#eef8ff'], [50, 4, '#2f5a75']],
  barrel: [[6, 4, '#43261f'], [23, 4, '#43261f']],
  table: [[5, 4, '#59678f'], [19, 2, '#d6e2ff']],
  smalltable: [[5, 4, '#59678f']],
};

interface Sprite { canvas: HTMLCanvasElement; tex: WebGLTexture; key: string; at: number }
export interface Seen { x: number; y: number; depth: number }

export class FirstPerson {
  readonly view = document.createElement('canvas');
  readonly hud = document.createElement('canvas');
  yaw = 0;
  pitch = -0.06;
  private gl: WebGLRenderingContext;
  private h2d: C;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private focal = 1;
  private eye: V3 = [0, EYE, 0];
  private right: V3 = [1, 0, 0];
  private up: V3 = [0, 1, 0];
  private fwd: V3 = [0, 0, -1];
  private vision = 330;
  private heading = new Map<number, { x: number; y: number; dx: number; dy: number; facing: 1 | -1 }>();
  private lost = false;
  private safe = { top: 0, right: 0 };

  // GPU resources, rebuilt if the context is lost
  private loc!: { pos: number; uv: number; col: number; mvp: WebGLUniformLocation; eye: WebGLUniformLocation; fog: WebGLUniformLocation; tone: WebGLUniformLocation; mist: WebGLUniformLocation; cut: WebGLUniformLocation };
  private dyn!: WebGLBuffer;
  private atlas!: Atlas;
  private atlasTex!: WebGLTexture;
  private station!: { buffer: WebGLBuffer; count: number };
  private ceiling!: { buffer: WebGLBuffer; count: number; tex: WebGLTexture };
  private floors = new Map<number, { buffer: WebGLBuffer; tex: WebGLTexture; used: number }>();
  private frame = 0;
  private sprites = new Map<string, Sprite>();
  private art!: { door: UV; shadow: UV; ring: UV; dome: UV; consoles: Map<string, UV>; panel: UV };
  private sides!: Record<Side, UV>;
  private lang = prefs.lang;

  private static shared: FirstPerson | null | undefined;

  /** The one view per page, or null if this browser cannot draw it. */
  static get(r: Renderer): FirstPerson | null {
    if (FirstPerson.shared === undefined) {
      try { FirstPerson.shared = new FirstPerson(r); }
      catch (e) { console.warn('first-person view unavailable', e); FirstPerson.shared = null; }
    }
    return FirstPerson.shared;
  }

  /** Throws if the browser offers no WebGL. */
  private constructor(private r: Renderer) {
    const gl = this.view.getContext('webgl', { alpha: false, antialias: prefs.quality !== 'low', powerPreference: 'high-performance' });
    if (!gl) throw new Error('no webgl');
    this.gl = gl;
    this.h2d = this.hud.getContext('2d')!;
    this.view.className = 'view3d';
    this.hud.className = 'view3d marks';
    this.view.setAttribute('aria-hidden', 'true');
    this.hud.setAttribute('aria-hidden', 'true');
    r.canvas.after(this.view, this.hud);
    this.view.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    this.view.addEventListener('webglcontextrestored', () => { this.lost = false; this.floors.clear(); this.sprites.clear(); this.build(); });
    this.build();
    this.show(false);
  }

  show(on: boolean) {
    this.view.hidden = this.hud.hidden = !on;
    if (on) {
      if (this.lang !== prefs.lang) { this.lang = prefs.lang; this.drop(); this.build(); }
      this.resize();
    } else {
      this.heading.clear();
      for (const sp of this.sprites.values()) this.gl.deleteTexture(sp.tex);
      this.sprites.clear();
    }
  }

  /** Free what build() made, and the floor tiles with their painted lettering. */
  private drop() {
    const gl = this.gl;
    for (const f of this.floors.values()) { gl.deleteTexture(f.tex); gl.deleteBuffer(f.buffer); }
    this.floors.clear();
    for (const b of [this.station.buffer, this.ceiling.buffer, this.dyn]) gl.deleteBuffer(b);
    gl.deleteTexture(this.atlasTex);
    gl.deleteTexture(this.ceiling.tex);
  }

  resize() {
    const max = prefs.quality === 'low' ? 1 : prefs.quality === 'medium' ? 1.35 : 1.75;
    this.dpr = Math.min(max, window.devicePixelRatio || 1);
    this.w = this.view.clientWidth || window.innerWidth;
    this.h = this.view.clientHeight || window.innerHeight;
    for (const cv of [this.view, this.hud]) { cv.width = Math.round(this.w * this.dpr); cv.height = Math.round(this.h * this.dpr); }
    const css = getComputedStyle(document.documentElement);
    this.safe = { top: parseFloat(css.getPropertyValue('--safe-t')) || 0, right: parseFloat(css.getPropertyValue('--safe-r')) || 0 };
  }

  /** Turn the view by a drag or mouse movement in screen pixels. */
  turn(dx: number, dy: number) {
    this.yaw = (this.yaw + dx * 0.0055) % (Math.PI * 2);
    this.pitch = Math.max(-0.55, Math.min(0.45, this.pitch - dy * 0.004));
  }

  /** Joystick or keys (up is -y) turned into a direction on the map. */
  steer(axis: { x: number; y: number }) {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    return { x: c * axis.x - s * axis.y, y: s * axis.x + c * axis.y };
  }

  faceTowards(dx: number, dy: number) { this.yaw = Math.atan2(dx, -dy); this.pitch = -0.06; }

  /** Where you are looking, readable from outside (used by the tests). */
  private note() { this.hud.dataset.look = `${this.yaw.toFixed(2)} ${this.pitch.toFixed(2)}`; }

  // ------------------------------------------------------------ building

  private program() {
    const gl = this.gl;
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, compile(gl.VERTEX_SHADER, `
      attribute vec3 pos; attribute vec2 uv; attribute vec4 col;
      uniform mat4 mvp;
      varying vec2 vUv; varying vec4 vCol; varying vec3 vPos;
      void main() { vUv = uv; vCol = col; vPos = pos; gl_Position = mvp * vec4(pos, 1.0); }`));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, `
      #ifdef GL_FRAGMENT_PRECISION_HIGH
      precision highp float;
      #else
      precision mediump float;
      #endif
      uniform sampler2D tex; uniform vec3 eye; uniform vec2 fog; uniform vec3 tone; uniform vec3 mist; uniform float cut;
      varying vec2 vUv; varying vec4 vCol; varying vec3 vPos;
      void main() {
        vec4 c = texture2D(tex, vUv) * vCol;
        if (c.a < cut) discard;
        float d = distance(vPos.xz, eye.xz);
        float near = 1.0 - 0.2 * smoothstep(60.0, fog.x, d);      // lamps lose strength with distance
        float f = smoothstep(fog.x, fog.y, d);
        gl_FragColor = vec4(mix(c.rgb * tone * near, mist * c.a, f), c.a);
      }`));
    gl.linkProgram(p);
    gl.useProgram(p);
    const u = (n: string) => gl.getUniformLocation(p, n)!;
    this.loc = { pos: gl.getAttribLocation(p, 'pos'), uv: gl.getAttribLocation(p, 'uv'), col: gl.getAttribLocation(p, 'col'), mvp: u('mvp'), eye: u('eye'), fog: u('fog'), tone: u('tone'), mist: u('mist'), cut: u('cut') };
    for (const a of [this.loc.pos, this.loc.uv, this.loc.col]) gl.enableVertexAttribArray(a);
  }

  private texture(source: TexImageSource, mip: boolean, repeat = false): WebGLTexture {
    const gl = this.gl, tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (mip) {
      gl.generateMipmap(gl.TEXTURE_2D);
      const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
      if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number));
    }
    return tex;
  }

  private upload(mesh: Mesh) {
    const gl = this.gl, buffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh.data), gl.STATIC_DRAW);
    return { buffer, count: mesh.data.length / STRIDE };
  }

  private build() {
    const gl = this.gl;
    this.program();
    this.dyn = gl.createBuffer()!;
    const atlas = (this.atlas = new Atlas());
    const m = new Mesh();
    this.buildWalls(m, atlas);
    this.buildFurniture(m, atlas);

    const consoles = new Map<string, UV>();
    for (const type of new Set(STATIONS.filter((s) => s.type !== 'scan').map((s) => s.type))) {
      consoles.set(type, atlas.add(50, 54, 3, (c) => paintConsole(c, 25, 38, type)));
    }
    this.art = {
      consoles,
      panel: atlas.add(44, 40, 3, (c) => paintPanel(c, 22, 35)),
      door: atlas.add(64, 96, 2, (c) => {
        c.fillStyle = '#8b96ba'; c.fillRect(0, 0, 64, 96);
        c.fillStyle = '#67739c'; for (let y = 10; y < 96; y += 18) c.fillRect(0, y, 64, 3);
        c.fillStyle = '#ffb000'; c.fillRect(0, 40, 64, 12);
        c.fillStyle = '#1b2137'; for (let x = -12; x < 64; x += 16) { c.beginPath(); c.moveTo(x, 52); c.lineTo(x + 8, 52); c.lineTo(x + 20, 40); c.lineTo(x + 12, 40); c.fill(); }
        c.strokeStyle = '#0b1020'; c.lineWidth = 4; c.strokeRect(1, 1, 62, 94);
      }),
      shadow: atlas.add(32, 32, 2, (c) => {
        const g = c.createRadialGradient(16, 16, 2, 16, 16, 16);
        g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = g; c.fillRect(0, 0, 32, 32);
      }),
      ring: atlas.add(64, 64, 2, (c) => { c.strokeStyle = '#fff'; c.lineWidth = 5; c.beginPath(); c.arc(32, 32, 28, 0, Math.PI * 2); c.stroke(); }),
      dome: atlas.add(40, 24, 3, (c) => {
        c.fillStyle = '#2a3352'; c.fillRect(2, 18, 36, 6);
        c.fillStyle = '#ff4d5e'; c.beginPath(); c.arc(20, 19, 15, Math.PI, 0); c.fill();
        c.strokeStyle = '#0b1020'; c.lineWidth = 2; c.stroke();
        c.fillStyle = 'rgba(255,255,255,.6)'; c.beginPath(); c.ellipse(14, 9, 4, 2.4, -0.6, 0, Math.PI * 2); c.fill();
      }),
    };
    this.station = this.upload(m);
    this.atlasTex = this.texture(atlas.canvas, true);

    const roof = document.createElement('canvas');
    roof.width = roof.height = 256;
    const c = roof.getContext('2d')!;
    c.fillStyle = '#1a2140'; c.fillRect(0, 0, 256, 256);
    c.fillStyle = '#222b4e'; c.fillRect(6, 6, 116, 116); c.fillRect(134, 134, 116, 116); c.fillRect(134, 6, 116, 116); c.fillRect(6, 134, 116, 116);
    c.fillStyle = '#10152c'; c.fillRect(40, 56, 48, 14); c.fillRect(168, 184, 48, 14);
    c.fillStyle = '#d8ecff'; c.fillRect(44, 59, 40, 8); c.fillRect(172, 187, 40, 8);
    const top = new Mesh();
    const uv = { u0: 0, v0: 0, u1: WORLD_W / 160, v1: WORLD_H / 160 };
    top.flat(WORLD_W / 2, WALL_H, WORLD_H / 2, WORLD_W, WORLD_H, uv);
    this.ceiling = { ...this.upload(top), tex: this.texture(roof, true, true) };
  }

  private buildWalls(m: Mesh, atlas: Atlas) {
    const face = atlas.add(40, 80, 3.2, (c) => paintTallWall(c, 0, 1));
    const T = TILE;
    const accent = (tx: number, ty: number) => rgb(ROOMS.find((r) => r.id === roomAt((tx + 0.5) * T, (ty + 0.5) * T))?.accent ?? '#7685b5');
    for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) {
      if (!isWall(x, y)) continue;
      // [neighbour, left end, right end, brightness, outward direction]
      const sides: [number, number, [number, number], [number, number], number, [number, number]][] = [
        [x, y + 1, [x * T, (y + 1) * T], [(x + 1) * T, (y + 1) * T], 1, [0, 1]],
        [x, y - 1, [(x + 1) * T, y * T], [x * T, y * T], 0.86, [0, -1]],
        [x + 1, y, [(x + 1) * T, (y + 1) * T], [(x + 1) * T, y * T], 0.72, [1, 0]],
        [x - 1, y, [x * T, y * T], [x * T, (y + 1) * T], 0.72, [-1, 0]],
      ];
      for (const [nx, ny, a, b, light, out] of sides) {
        if (isWall(nx, ny)) continue;
        m.quad([a[0], 0, a[1]], [b[0], 0, b[1]], [b[0], WALL_H, b[1]], [a[0], WALL_H, a[1]], face, grey(light));
        // a strip of light in the room's colour under the ceiling
        const o = 0.5;
        m.quad([a[0] + out[0] * o, WALL_H - 9, a[1] + out[1] * o], [b[0] + out[0] * o, WALL_H - 9, b[1] + out[1] * o],
          [b[0] + out[0] * o, WALL_H - 6, b[1] + out[1] * o], [a[0] + out[0] * o, WALL_H - 6, a[1] + out[1] * o], atlas.white, accent(nx, ny));
      }
    }
    // windows, screens, signs: the same fittings as in the view from above
    const k = WALL_H / 80;
    for (const d of wallDecor()) {
      const row = Math.round((d.y - 16) / T) + 1;
      const uv = atlas.add(d.w + 8, d.h + 8, 2, (c) => { c.translate(4 - d.x, 4 - d.y); paintDecor(c, d, prefs.lang); });
      if (uv === atlas.white) continue;
      const z = (row + 1) * T + 1;
      const top = WALL_H - (d.y - 4 - (row - 1) * T) * k, bottom = top - (d.h + 8) * k;
      m.quad([d.x - 4, bottom, z], [d.x + d.w + 4, bottom, z], [d.x + d.w + 4, top, z], [d.x - 4, top, z], uv);
    }
  }

  private buildFurniture(m: Mesh, atlas: Atlas) {
    const kinds: Side[] = ['panel', 'crate', 'doors', 'grille', 'cloth', 'rack'];
    this.sides = Object.fromEntries(kinds.map((k) => [k, atlas.add(64, 64, 2, (c) => paintSide(c, k))])) as Record<Side, UV>;
    for (const p of PROPS) this.piece(m, atlas, p);
  }

  private piece(m: Mesh, atlas: Atlas, p: Prop) {
    const [height, color, round] = FURNITURE[p.kind] ?? [30, '#59668f'];
    const x = p.x * TILE, z = p.y * TILE, w = p.w * TILE, d = p.h * TILE;
    const flat = height < 4;
    const top = atlas.add(w, d, 1.5, (c) => {
      // floor markings keep the floor showing between their lines
      if (!flat) { c.fillStyle = color; c.fillRect(0, 0, w, d); }
      c.translate(-x, -z);
      paintProp(c, p);
    });
    const side = rgb(color), dim = (f: number): RGB => [side[0] * f, side[1] * f, side[2] * f];
    if (round) {
      const n = 16, cx = x + w / 2, cz = z + d / 2, rx = w / 2 - 3, rz = d / 2 - 3;
      const at = (i: number) => { const a = (i / n) * Math.PI * 2; return [cx + Math.cos(a) * rx, cz + Math.sin(a) * rz] as const; };
      const uvAt = (px: number, pz: number): [number, number] => [top.u0 + ((px - x) / w) * (top.u1 - top.u0), top.v0 + ((pz - z) / d) * (top.v1 - top.v0)];
      for (let i = 0; i < n; i++) {
        const [ax, az] = at(i), [bx, bz] = at(i + 1);
        const light = 0.72 + 0.28 * Math.max(0, Math.sin(((i + 0.5) / n) * Math.PI * 2 + 0.5));
        m.quad([bx, 0, bz], [ax, 0, az], [ax, height - 4, az], [bx, height - 4, bz], atlas.white, dim(light));
        m.quad([bx, height - 4, bz], [ax, height - 4, az], [ax, height, az], [bx, height, bz], atlas.white, dim(light * 1.3));
        m.tri([[cx, height, cz], [ax, height, az], [bx, height, bz]], [uvAt(cx, cz), uvAt(ax, az), uvAt(bx, bz)], WHITE);
        const out = 1.012, ox = cx + (ax - cx) * out, oz = cz + (az - cz) * out, qx = cx + (bx - cx) * out, qz = cz + (bz - cz) * out;
        for (const [y, hh, col] of BANDS[p.kind] ?? []) {
          const b = rgb(col), k = 0.8 + 0.2 * light;
          m.quad([qx, y, qz], [ox, y, oz], [ox, y + hh, oz], [qx, y + hh, qz], atlas.white, [b[0] * k, b[1] * k, b[2] * k]);
        }
      }
      return;
    }
    const inset = flat ? 0 : 2;
    const x0 = x + inset, x1 = x + w - inset, z0 = z + inset, z1 = z + d - inset;
    m.quad([x0, height, z1], [x1, height, z1], [x1, height, z0], [x0, height, z0], top);
    if (flat) return;
    const walls: [number, number, number, number, number][] = [[x0, z1, x1, z1, 0.95], [x1, z0, x0, z0, 0.8], [x1, z1, x1, z0, 0.66], [x0, z0, x0, z1, 0.66]];
    const skin = this.sides[SIDES[p.kind] ?? 'panel'];
    for (const [ax, az, bx, bz, light] of walls) {
      // long sides are cut into pieces so the pattern is not stretched
      const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / Math.max(36, height)));
      for (let i = 0; i < n; i++) {
        const x0 = ax + ((bx - ax) * i) / n, z0 = az + ((bz - az) * i) / n, x1 = ax + ((bx - ax) * (i + 1)) / n, z1 = az + ((bz - az) * (i + 1)) / n;
        m.quad([x0, 0, z0], [x1, 0, z1], [x1, height - 3, z1], [x0, height - 3, z0], skin, dim(light * 1.06));
      }
      m.quad([ax, height - 3, az], [bx, height - 3, bz], [bx, height, bz], [ax, height, az], atlas.white, dim(light * 1.35));
    }
  }

  private floor(i: number, j: number) {
    const key = j * 16 + i;
    let f = this.floors.get(key);
    if (f) { f.used = this.frame; return f; }
    // forget a tile that is out of sight before painting another
    if (this.floors.size >= 12) for (const [k, old] of this.floors) if (old.used < this.frame - 1) { this.gl.deleteTexture(old.tex); this.gl.deleteBuffer(old.buffer); this.floors.delete(k); break; }
    const size = prefs.quality === 'high' ? 1024 : 512;
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const c = cv.getContext('2d')!;
    c.fillStyle = '#0d1226'; c.fillRect(0, 0, size, size);
    c.scale(size / CHUNK, size / CHUNK);
    c.translate(-i * CHUNK, -j * CHUNK);
    paintStatic(c, i * CHUNK, j * CHUNK, CHUNK, CHUNK, (r) => roomName(r.id, prefs.lang), prefs.lang, true);
    const m = new Mesh();
    m.flat((i + 0.5) * CHUNK, 0, (j + 0.5) * CHUNK, CHUNK, CHUNK, { u0: 0, v0: 0, u1: 1, v1: 1 });
    this.floors.set(key, (f = { buffer: this.upload(m).buffer, tex: this.texture(cv, true), used: this.frame }));
    return f;
  }

  // ------------------------------------------------------------ drawing

  private draw(buffer: WebGLBuffer, count: number, tex: WebGLTexture) {
    const gl = this.gl, L = this.loc, bytes = STRIDE * 4;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.vertexAttribPointer(L.pos, 3, gl.FLOAT, false, bytes, 0);
    gl.vertexAttribPointer(L.uv, 2, gl.FLOAT, false, bytes, 12);
    gl.vertexAttribPointer(L.col, 4, gl.FLOAT, false, bytes, 20);
    gl.drawArrays(gl.TRIANGLES, 0, count);
  }

  private stream(m: Mesh, tex: WebGLTexture) {
    if (!m.data.length) return;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dyn);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(m.data), gl.DYNAMIC_DRAW);
    this.draw(this.dyn, m.data.length / STRIDE, tex);
  }

  /** An upright cut-out facing the camera, standing on `base`. */
  private billboard(m: Mesh, x: number, base: number, z: number, w: number, h: number, uv: UV, alpha = 1, light = 1) {
    const rx = (this.right[0] * w) / 2, rz = (this.right[2] * w) / 2;
    m.quad([x - rx, base, z - rz], [x + rx, base, z + rz], [x + rx, base + h, z + rz], [x - rx, base + h, z - rz], uv, grey(light), alpha);
  }

  /** A canvas of w by h world units kept as a texture; repainted when `key` changes, but not more often than every `every` seconds. */
  private sprite(id: string, w: number, h: number, key: string, time: number, every: number, paint: (c: C) => void): Sprite {
    const gl = this.gl;
    let s = this.sprites.get(id);
    if (s && (s.key === key && time - s.at < every)) return s;
    if (!s) {
      const canvas = document.createElement('canvas');
      canvas.width = w * 2; canvas.height = h * 2;
      s = { canvas, tex: gl.createTexture()!, key, at: time };
      this.sprites.set(id, s);
    }
    const c = s.canvas.getContext('2d')!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, s.canvas.width, s.canvas.height);
    c.setTransform(2, 0, 0, 2, 0, 0);
    paint(c);
    gl.bindTexture(gl.TEXTURE_2D, s.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, s.canvas);
    for (const [p, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, p, v);
    s.key = key; s.at = time;
    return s;
  }

  /** Screen position of a point in the world, or null if it is behind you. */
  project(x: number, y: number, z: number): Seen | null {
    const dx = x - this.eye[0], dy = y - this.eye[1], dz = z - this.eye[2];
    const depth = dx * this.fwd[0] + dy * this.fwd[1] + dz * this.fwd[2];
    if (depth < 6) return null;
    const k = this.focal / depth;
    return {
      x: this.w / 2 + (dx * this.right[0] + dy * this.right[1] + dz * this.right[2]) * k,
      y: this.h / 2 - (dx * this.up[0] + dy * this.up[1] + dz * this.up[2]) * k,
      depth,
    };
  }

  private camera(x: number, y: number, z: number, yaw: number, pitch: number) {
    const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
    this.eye = [x, y, z];
    this.right = [cy, 0, sy];
    this.up = [-sy * sp, cp, cy * sp];
    this.fwd = [sy * cp, sp, -cy * cp];
    const aspect = this.w / this.h;
    // keep about 90 degrees side to side, without a fish-eye on tall screens
    const fy = Math.min(1.2, 2 * Math.atan(1 / aspect));
    const f = 1 / Math.tan(Math.max(0.8, fy) / 2);
    this.focal = (f * this.h) / 2;
    const R = this.right, U = this.up, F = this.fwd, e = this.eye;
    const dot = (a: V3) => a[0] * e[0] + a[1] * e[1] + a[2] * e[2];
    const view = [R[0], U[0], -F[0], 0, R[1], U[1], -F[1], 0, R[2], U[2], -F[2], 0, -dot(R), -dot(U), dot(F), 1];
    const near = 4, far = 4000;
    const proj = [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
    const out = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r] += proj[k * 4 + r] * view[c * 4 + k];
    return out;
  }

  render(f: Frame) {
    if (this.lost) return;
    this.note();
    if (this.view.clientWidth !== this.w || this.view.clientHeight !== this.h) this.resize();
    const gl = this.gl, L = this.loc, v = f.view, me = v.you, r = this.r;
    const dt = Math.min(0.05, f.dt);
    this.frame++;
    const actors = r.updateActors(f, dt);
    r.shakeAmp *= Math.pow(0.002, dt);
    const jitter = () => (r.shakeAmp > 0.2 ? (Math.random() - 0.5) * r.shakeAmp * 0.0016 : 0);

    const vented = me.vent ? vent(me.vent) : null;
    const px = vented ? vented.x : f.selfX, pz = vented ? vented.y : f.selfY;
    const bob = f.selfMoving && prefs.shake && me.alive ? Math.abs(Math.sin(f.time * 9)) * 1.6 : 0;
    const eyeY = vented ? 12 : me.alive ? EYE + bob : 60;
    const mvp = this.camera(px, eyeY, pz, this.yaw + jitter(), this.pitch + jitter());

    // how far you can see is how far the authority lets you see
    this.vision += (me.vision - this.vision) * (1 - Math.pow(0.05, dt));
    const lightsOut = v.sabotage?.kind === 'lights' && me.alive && me.role !== 'imp';
    const alarm = v.sabotage?.kind === 'reactor' || v.sabotage?.kind === 'oxygen';
    // walls and floor stay readable further than people do (the map is no secret)
    const far = Math.min(1600, this.vision * 2.3);
    const sight = Math.min(2400, this.vision * 1.18);
    const mist: RGB = [0.02, 0.028, 0.065];
    const pulse = 0.5 + 0.5 * Math.sin(f.time * 4);
    const tone: RGB = !me.alive ? [0.85, 0.95, 1.1] : lightsOut ? [0.5, 0.52, 0.66] : alarm ? [1.08, 0.72 - pulse * 0.1, 0.75 - pulse * 0.1] : WHITE;

    gl.viewport(0, 0, this.view.width, this.view.height);
    gl.clearColor(mist[0], mist[1], mist[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniformMatrix4fv(L.mvp, false, mvp);
    gl.uniform3f(L.eye, this.eye[0], this.eye[1], this.eye[2]);
    gl.uniform2f(L.fog, Math.min(this.vision * 0.9, far * 0.6), far);
    gl.uniform3f(L.tone, tone[0], tone[1], tone[2]);
    gl.uniform3f(L.mist, mist[0], mist[1], mist[2]);
    gl.uniform1f(L.cut, 0.02);

    // floor, only as far as you can see
    let built = 0;
    for (let j = 0; j < Math.ceil(WORLD_H / CHUNK); j++) for (let i = 0; i < Math.ceil(WORLD_W / CHUNK); i++) {
      const nx = Math.max(i * CHUNK, Math.min(px, (i + 1) * CHUNK)), nz = Math.max(j * CHUNK, Math.min(pz, (j + 1) * CHUNK));
      const d = Math.hypot(nx - px, nz - pz);
      if (d > far) continue;
      // painting is slow: one new tile per frame, except right around you
      if (!this.floors.has(j * 16 + i) && d > 200 && built++ > 0) continue;
      const tile = this.floor(i, j);
      this.draw(tile.buffer, 6, tile.tex);
    }
    this.draw(this.ceiling.buffer, this.ceiling.count, this.ceiling.tex);
    this.draw(this.station.buffer, this.station.count, this.atlasTex);

    // doors, decals and consoles
    const solid = new Mesh();
    for (const d of DOORS) {
      const shut = r.doorProgress(d.id, v.closedDoors.includes(d.room), dt);
      if (shut < 0.02) continue;
      const [tx, ty] = d.tiles[0];
      const len = d.tiles.length * TILE, half = (len / 2) * shut;
      for (const [start, end] of [[0, half], [len - half, len]]) {
        for (const o of [-6, 6]) {
          if (d.vertical) {
            const x = (tx + 0.5) * TILE + o, z0 = ty * TILE + start, z1 = ty * TILE + end;
            solid.quad([x, 0, z0], [x, 0, z1], [x, WALL_H, z1], [x, WALL_H, z0], this.art.door);
          } else {
            const z = (ty + 0.5) * TILE + o, x0 = tx * TILE + start, x1 = tx * TILE + end;
            solid.quad([x0, 0, z], [x1, 0, z], [x1, WALL_H, z], [x0, WALL_H, z], this.art.door);
          }
        }
      }
    }
    const decal = new Mesh();
    const ring = (x: number, z: number, size: number, color: string, a = 1, y = 1.2) => decal.flat(x, y, z, size, size, this.art.ring, rgb(color), a);
    for (const m of f.markers) ring(m.x, m.y, 62, m.kind === 'task' ? '#ffd45e' : '#ff4d5e', 0.55 + 0.35 * Math.sin(f.time * 4));
    if (f.highlight) ring(f.highlight.x, f.highlight.y, Math.min(120, f.highlight.r * 2), f.highlight.color.startsWith('#') ? f.highlight.color : '#ffffff', 0.9, 1.6);
    if (v.you.vent) for (const q of VENTS.filter((o) => o.net === vent(v.you.vent!).net)) ring(q.x, q.y, 70, q.id === v.you.vent ? '#ffd45e' : '#ff7a88', 0.8);

    const consoles = new Mesh();
    for (const s of STATIONS) {
      const uv = this.art.consoles.get(s.type);
      if (!uv || Math.hypot(s.x - px, s.y - pz) > far) continue;
      decal.flat(s.x, 0.8, s.y, 52, 40, this.art.shadow);
      this.billboard(consoles, s.x, 0, s.y, 50, 54, uv);
    }
    for (const s of FIX_STATIONS) {
      decal.flat(s.x, 0.8, s.y, 48, 36, this.art.shadow);
      const live = v.sabotage?.kind === s.kind ? 0.75 + 0.25 * Math.sin(f.time * 7) : 0.9;
      this.billboard(consoles, s.x, 4, s.y, 46, 42, this.art.panel, 1, live * 1.1);
    }
    this.billboard(consoles, BUTTON.x, 28, BUTTON.y, 34, 20, this.art.dome);

    // the fallen lie on the floor
    const fallen: { tex: WebGLTexture; mesh: Mesh }[] = [];
    for (const b of v.bodies) {
      const s = this.sprite(`body${b.id}`, 110, 80, `${b.color}.${b.look}`, f.time, 1e9, (c) => { c.translate(55, 42); drawBody(c, b.color, 0, b.look); });
      const m = new Mesh();
      decal.flat(b.x, 0.9, b.y, 90, 60, this.art.shadow);
      m.flat(b.x, 2, b.y, 110, 80, { u0: 0, v0: 0, u1: 1, v1: 1 }, WHITE, 1, this.yaw);
      fallen.push({ tex: s.tex, mesh: m });
    }

    // the living (and, for ghosts, the dead)
    const people: { depth: number; tex: WebGLTexture; mesh: Mesh }[] = [];
    for (const { p, a, self, dead, moving } of actors) {
      if (self) continue;
      let h = this.heading.get(p.id);
      if (!h) this.heading.set(p.id, (h = { x: a.x, y: a.y, dx: BUTTON.x - a.x, dy: BUTTON.y - a.y + 1, facing: a.facing }));
      const mx = a.x - h.x, my = a.y - h.y;
      if (Math.hypot(mx, my) > 1.5) { if (Math.hypot(mx, my) < 120) { h.dx = mx; h.dy = my; } h.x = a.x; h.y = a.y; }
      // which way are they going, as seen from here?
      const tx = a.x - px, tz = a.y - pz, len = Math.hypot(tx, tz) || 1, hl = Math.hypot(h.dx, h.dy) || 1;
      const away = (h.dx * tx + h.dy * tz) / (len * hl);
      const side = (h.dx * this.right[0] + h.dy * this.right[2]) / hl;
      if (Math.abs(side) > 0.25) h.facing = side > 0 ? 1 : -1;
      const back = away > 0.6, facing = h.facing;
      const mood: Mood = r.moodOf(v, p.id, a.x, a.y);
      // someone standing in your own shoes must not fill the screen
      if (len > sight || len < 16) continue;
      const close = Math.min(1, 0.4 + (len - 16) / 80);
      const key = `${p.color}.${p.look}.${facing}.${back}.${mood}.${dead}.${moving}`;
      const s = this.sprite(`p${p.id}`, 88, 108, key, f.time, 1 / 20, (c) => {
        c.translate(44, 100);
        if (dead) drawGhost(c, p.color, f.time, facing, p.look);
        else drawChar(c, { color: p.color, outfit: p.look, t: f.time, walk: a.walk, moving, facing, back, mood, shadow: false });
      });
      const mesh = new Mesh();
      this.billboard(mesh, a.x, -8 * PERSON, a.y, 88 * PERSON, 108 * PERSON, { u0: 0, v0: 0, u1: 1, v1: 1 }, a.vis * close * (dead ? 0.75 : 1));
      if (!dead) decal.flat(a.x, 1, a.y, 44, 30, this.art.shadow, WHITE, a.vis);
      if (f.targetId === p.id) ring(a.x, a.y, 58, '#ff4d5e', 1, 1.8);
      if (v.hide && p.id === v.hide.seeker) ring(a.x, a.y, 70 + Math.sin(f.time * 6) * 8, '#ff3c50', 0.9, 1.7);
      if (p.scanning) for (let k = 0; k < 3; k++) ring(a.x, a.y, 56, '#6fe3d0', 0.8 - k * 0.2, ((f.time * 70 + k * 11) % 80) + 2);
      people.push({ depth: len, tex: s.tex, mesh });
    }

    gl.uniform1f(L.cut, 0.5);
    this.stream(solid, this.atlasTex);
    this.stream(consoles, this.atlasTex);
    gl.uniform1f(L.cut, 0.02);
    gl.depthMask(false);
    this.stream(decal, this.atlasTex);
    for (const b of fallen) this.stream(b.mesh, b.tex);
    people.sort((a, b) => b.depth - a.depth);
    gl.depthMask(true);
    gl.uniform1f(L.cut, 0.3);
    for (const q of people) this.stream(q.mesh, q.tex);

    this.overlay(f, actors, sight, lightsOut, alarm, dt);
  }

  // ------------------------------------------------------------ on top

  private overlay(f: Frame, actors: ReturnType<Renderer['updateActors']>, far: number, lightsOut: boolean, alarm: boolean, dt: number) {
    const c = this.h2d, v = f.view, me = v.you, r = this.r, W = this.w, H = this.h;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, W, H);

    // soft dark corners, much stronger without light
    const g = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * (lightsOut ? 0.12 : 0.45), W / 2, H / 2, Math.max(W, H) * 0.66);
    g.addColorStop(0, 'rgba(2,4,12,0)');
    g.addColorStop(1, lightsOut ? 'rgba(2,3,10,.93)' : 'rgba(2,4,12,.5)');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    if (alarm) {
      const red = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.65);
      red.addColorStop(0, 'rgba(255,40,70,0)');
      red.addColorStop(1, `rgba(255,40,70,${prefs.shake ? 0.14 + (0.5 + 0.5 * Math.sin(f.time * 4)) * 0.2 : 0.2})`);
      c.fillStyle = red; c.fillRect(0, 0, W, H);
    }

    this.effects(dt);
    if (me.vent) {
      // looking out between the slats
      c.fillStyle = 'rgba(4,6,14,.94)';
      const step = H / 6;
      for (let i = 0; i < 7; i++) c.fillRect(0, i * step - step * 0.3, W, step * 0.6);
    }
    if (!f.cinematic) this.names(f, actors, far);
    if (v.phase === 'play') {
      this.pointers(f);
      if (prefs.sight === 'circle') this.radar(f, actors);
      else this.minimap(f);
      this.hud.dataset.map = prefs.sight;
      if (!me.vent) {
        c.fillStyle = f.targetId !== null ? '#ff4d5e' : 'rgba(255,255,255,.75)';
        c.beginPath(); c.arc(W / 2, H / 2, f.targetId !== null ? 3.5 : 2, 0, Math.PI * 2); c.fill();
      }
    }
    if (r.flashA > 0.01) {
      c.globalAlpha = r.flashA;
      c.fillStyle = r.flashColor;
      c.fillRect(0, 0, W, H);
      c.globalAlpha = 1;
      r.flashA *= Math.pow(0.001, dt);
    }
  }

  private effects(dt: number) {
    const c = this.h2d;
    this.r.particles = this.r.particles.filter((p) => (p.life -= dt) > 0);
    for (const p of this.r.particles) {
      const k = p.life / p.max;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.kind === 'spark') p.vy += 120 * dt;
      else if (p.kind !== 'ring' && p.kind !== 'arc') { p.vx *= 0.96; p.vy *= 0.96; }
      const at = this.project(p.x, 28, p.y + 20);
      if (!at || at.depth > 900) continue;
      const scale = this.focal / at.depth;
      c.globalAlpha = Math.min(1, k * 1.6);
      if (p.kind === 'arc') {
        const to = this.project(p.x2!, 28, p.y2!);
        if (!to) continue;
        c.strokeStyle = p.color; c.lineWidth = 3.5 * k + 1;
        for (let n = 0; n < 2; n++) {
          c.beginPath(); c.moveTo(at.x, at.y);
          for (let i = 1; i < 7; i++) c.lineTo(at.x + ((to.x - at.x) * i) / 7 + (Math.random() - 0.5) * 26, at.y + ((to.y - at.y) * i) / 7 + (Math.random() - 0.5) * 26);
          c.lineTo(to.x, to.y); c.stroke();
        }
      } else if (p.kind === 'ring') {
        c.strokeStyle = p.color; c.lineWidth = 4 * k;
        c.beginPath(); c.ellipse(at.x, at.y, (p.size * (1 - k) + 6) * scale, (p.size * (1 - k) + 6) * scale * 0.45, 0, 0, Math.PI * 2); c.stroke();
      } else {
        c.fillStyle = p.color;
        c.beginPath(); c.arc(at.x, at.y, Math.min(12, p.size * scale * (0.4 + k * 0.6)), 0, Math.PI * 2); c.fill();
      }
    }
    c.globalAlpha = 1;
  }

  private names(f: Frame, actors: ReturnType<Renderer['updateActors']>, far: number) {
    const c = this.h2d, v = f.view;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const { p, a, self, dead } of actors) {
      if (self) continue;
      const hat = unpackLook(p.look).hat;
      const rise = hat ? Math.max(0, -hatInfo(hat).top - 74) : 0;
      const at = this.project(a.x, (82 + rise) * PERSON, a.y);
      if (!at || at.depth > far) continue;
      const size = Math.max(11, Math.min(18, (this.focal / at.depth) * 9));
      c.font = `700 ${size}px "Atkinson Hyperlegible", system-ui, sans-serif`;
      c.globalAlpha = a.vis * (dead ? 0.6 : 1) * Math.min(1, (far - at.depth) / (far * 0.25));
      c.lineWidth = 3.5;
      c.strokeStyle = 'rgba(5,8,18,.85)';
      const y = Math.max(14, at.y);
      c.strokeText(p.name, at.x, y);
      c.fillStyle = p.imp ? '#ff7a88' : '#fff';
      c.fillText(p.name, at.x, y);
      if (p.isBot) {
        const w = c.measureText(p.name).width;
        c.fillStyle = 'rgba(5,8,18,.85)';
        c.beginPath(); c.arc(at.x + w / 2 + 8, y, 5.5, 0, 7); c.fill();
        c.fillStyle = '#8fb4ff';
        c.fillRect(at.x + w / 2 + 5, y - 2, 6, 4.5);
        c.fillRect(at.x + w / 2 + 7.4, y - 4.5, 1.2, 2.5);
      }
    }
    c.globalAlpha = 1;
  }

  /** Where your tasks are: a diamond over the console, or an arrow telling which way to turn. */
  private pointers(f: Frame) {
    const c = this.h2d, W = this.w, H = this.h;
    const dist = (m: { x: number; y: number }) => Math.hypot(m.x - this.eye[0], m.y - this.eye[2]);
    // arrows lead to repairs, or else to the closest task
    const fixing = f.markers.some((m) => m.kind === 'fix');
    const nearest = fixing ? null : f.markers.filter((m) => m.kind === 'task').sort((a, b) => dist(a) - dist(b))[0];
    for (const m of f.markers) {
      const col = m.kind === 'task' ? '#ffd45e' : '#ff4d5e';
      const metres = Math.round(dist(m) / TILE);
      const at = this.project(m.x, 66 + Math.sin(f.time * 4) * 3, m.y);
      c.fillStyle = col; c.strokeStyle = '#0b1020'; c.lineWidth = 2;
      if (at && at.x > 40 && at.x < W - 40 && at.y > 40 && at.y < H * 0.8) {
        c.beginPath(); c.moveTo(at.x, at.y + 8); c.lineTo(at.x - 7, at.y); c.lineTo(at.x, at.y - 8); c.lineTo(at.x + 7, at.y); c.closePath(); c.fill(); c.stroke();
        this.label(`${metres} m`, at.x, at.y - 17);
        continue;
      }
      if (m.kind === 'task' && m !== nearest) continue;
      const { x, y, ang } = this.around(m.x, m.y);
      c.save(); c.translate(x, y); c.rotate(ang);
      c.fillStyle = col;
      c.beginPath(); c.moveTo(0, -11); c.lineTo(9, 7); c.lineTo(0, 2); c.lineTo(-9, 7); c.closePath(); c.fill(); c.stroke();
      c.restore();
      this.label(`${metres} m`, x, y + 19);
    }
    // pings of the final hunt show through walls and darkness
    for (const q of f.view.hide?.pings ?? []) {
      const at = this.project(q.x, 40, q.y);
      const p = at && at.x > 30 && at.x < W - 30 && at.y > 30 && at.y < H - 30 ? at : this.around(q.x, q.y);
      const k = (f.time * 1.4) % 1;
      c.strokeStyle = `rgba(255,77,94,${1 - k})`; c.lineWidth = 4;
      c.beginPath(); c.arc(p.x, p.y, 8 + k * 30, 0, 7); c.stroke();
      c.fillStyle = '#ff4d5e'; c.strokeStyle = '#0b1020'; c.lineWidth = 2.5;
      c.beginPath(); c.arc(p.x, p.y, 7, 0, 7); c.fill(); c.stroke();
    }
  }

  /** A spot on a ring around the crosshair pointing towards a place on the map. */
  private around(mx: number, my: number) {
    const dx = mx - this.eye[0], dz = my - this.eye[2];
    const ang = Math.atan2(dx * this.right[0] + dz * this.right[2], dx * Math.sin(this.yaw) - dz * Math.cos(this.yaw));
    return { x: this.w / 2 + Math.sin(ang) * this.w * 0.3, y: this.h / 2 - Math.cos(ang) * this.h * 0.27, ang };
  }

  private label(text: string, x: number, y: number) {
    const c = this.h2d;
    c.font = '700 11px "Atkinson Hyperlegible", system-ui, sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 3; c.strokeStyle = 'rgba(5,8,18,.85)';
    c.strokeText(text, x, y);
    c.fillStyle = '#eef3ff';
    c.fillText(text, x, y);
  }

  /**
   * All-round sight: a round map that turns with you, showing everyone the view
   * from above would show, also those behind your back.
   */
  private radar(f: Frame, actors: ReturnType<Renderer['updateActors']>) {
    const c = this.h2d, v: View = f.view;
    // small enough to end above the buttons on the right, also on little phones
    const size = Math.max(96, Math.min(176, this.h * (this.h < 360 ? 0.3 : 0.33))), rad = size / 2;
    const cx = this.w - rad - 10 - this.safe.right, cy = (this.h < 360 ? 57 : 62) + this.safe.top + rad;
    const range = Math.max(220, Math.min(620, this.vision * 1.15)), k = (rad - 7) / range;
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    // a place on the map as seen from here: up is ahead. Far things stick to the rim.
    const spot = (mx: number, my: number) => {
      const dx = mx - f.selfX, dy = my - f.selfY;
      let x = (dx * cos + dy * sin) * k, y = (dy * cos - dx * sin) * k;
      const d = Math.hypot(x, y), out = d > rad - 7;
      if (out) { x *= (rad - 7) / d; y *= (rad - 7) / d; }
      return { x: cx + x, y: cy + y, out, ang: Math.atan2(x, -y) };
    };
    const arrow = (p: { x: number; y: number; ang: number }) => {
      c.save(); c.translate(p.x, p.y); c.rotate(p.ang);
      c.beginPath(); c.moveTo(0, -7); c.lineTo(6, 5); c.lineTo(-6, 5); c.closePath(); c.fill(); c.stroke();
      c.restore();
    };

    c.save();
    c.beginPath(); c.arc(cx, cy, rad, 0, Math.PI * 2);
    c.fillStyle = 'rgba(8,12,28,.84)'; c.fill();
    c.save(); c.clip();
    c.translate(cx, cy); c.rotate(-this.yaw); c.scale(k, k); c.translate(-f.selfX, -f.selfY);
    c.fillStyle = 'rgba(104,122,180,.42)';
    for (const q of CORRIDORS) c.fillRect(q.x * TILE, q.y * TILE, q.w * TILE, q.h * TILE);
    for (const q of ROOMS) c.fillRect(q.x * TILE, q.y * TILE, q.w * TILE, q.h * TILE);
    c.restore();
    // what is on the screen right now
    const half = Math.atan(this.w / 2 / this.focal);
    c.fillStyle = 'rgba(94,234,212,.16)';
    c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, rad, -Math.PI / 2 - half, -Math.PI / 2 + half); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(160,190,255,.55)'; c.lineWidth = 2;
    c.beginPath(); c.arc(cx, cy, rad, 0, Math.PI * 2); c.stroke();

    c.lineWidth = 1.6; c.strokeStyle = '#0b1020';
    for (const m of f.markers) {
      const p = spot(m.x, m.y);
      c.fillStyle = m.kind === 'task' ? '#ffd45e' : '#ff4d5e';
      c.beginPath(); c.moveTo(p.x, p.y - 5); c.lineTo(p.x + 4.5, p.y); c.lineTo(p.x, p.y + 5); c.lineTo(p.x - 4.5, p.y); c.closePath(); c.fill(); c.stroke();
    }
    for (const b of v.bodies) {
      const p = spot(b.x, b.y);
      c.lineCap = 'round';
      for (const [w, col] of [[6.5, '#fff'], [3.5, COLORS[b.color]?.hex ?? '#fff']] as const) {
        c.lineWidth = w; c.strokeStyle = col;
        c.beginPath(); c.moveTo(p.x - 4, p.y - 4); c.lineTo(p.x + 4, p.y + 4); c.moveTo(p.x + 4, p.y - 4); c.lineTo(p.x - 4, p.y + 4); c.stroke();
      }
    }
    for (const { p, a, self, dead } of actors) {
      if (self) continue;
      const at = spot(a.x, a.y);
      c.globalAlpha = a.vis * (dead ? 0.5 : 1);
      c.fillStyle = COLORS[p.color]?.hex ?? '#fff';
      c.strokeStyle = p.imp ? '#ff2d45' : '#fff';
      c.lineWidth = p.imp ? 2.6 : 1.8;
      if (at.out) arrow(at);
      else { c.beginPath(); c.arc(at.x, at.y, 5.5, 0, Math.PI * 2); c.fill(); c.stroke(); }
    }
    c.globalAlpha = 1;
    for (const q of v.hide?.pings ?? []) {
      const p = spot(q.x, q.y), t = (f.time * 1.4) % 1;
      c.strokeStyle = `rgba(255,77,94,${1 - t})`; c.lineWidth = 3;
      c.beginPath(); c.arc(p.x, p.y, 4 + t * 11, 0, Math.PI * 2); c.stroke();
    }
    c.fillStyle = '#fff'; c.strokeStyle = '#0b1020'; c.lineWidth = 1.4;
    c.beginPath(); c.moveTo(cx, cy - 7); c.lineTo(cx + 5, cy + 6); c.lineTo(cx, cy + 3); c.lineTo(cx - 5, cy + 6); c.closePath(); c.fill(); c.stroke();
    c.restore();
  }

  private minimap(f: Frame) {
    const c = this.h2d, v: View = f.view;
    const w = Math.max(120, Math.min(180, this.w * 0.19)), h = (w * WORLD_H) / WORLD_W, k = w / WORLD_W;
    const x = this.w - w - 10 - this.safe.right, y = 62 + this.safe.top;
    c.save();
    c.translate(x, y);
    c.fillStyle = 'rgba(8,12,28,.72)';
    c.beginPath(); c.roundRect(-5, -5, w + 10, h + 10, 9); c.fill();
    c.fillStyle = '#4a5680';
    for (const q of CORRIDORS) c.fillRect(q.x * TILE * k, q.y * TILE * k, q.w * TILE * k, q.h * TILE * k);
    for (const q of ROOMS) {
      c.fillStyle = q.id === roomAt(f.selfX, f.selfY) ? '#7788bd' : '#56648f';
      c.fillRect(q.x * TILE * k, q.y * TILE * k, q.w * TILE * k, q.h * TILE * k);
    }
    for (const m of f.markers) {
      c.fillStyle = m.kind === 'task' ? '#ffd45e' : '#ff4d5e';
      c.beginPath(); c.arc(m.x * k, m.y * k, 3, 0, Math.PI * 2); c.fill();
    }
    if (v.you.vent) {
      c.fillStyle = '#ff7a88';
      for (const q of VENTS.filter((o) => o.net === vent(v.you.vent!).net)) c.fillRect(q.x * k - 2, q.y * k - 2, 4, 4);
    }
    c.translate(f.selfX * k, f.selfY * k);
    c.rotate(this.yaw);
    c.fillStyle = 'rgba(94,234,212,.25)';
    c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 20, -Math.PI / 2 - 0.7, -Math.PI / 2 + 0.7); c.closePath(); c.fill();
    c.fillStyle = '#fff'; c.strokeStyle = '#0b1020'; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(0, -6); c.lineTo(4.5, 5); c.lineTo(0, 2.5); c.lineTo(-4.5, 5); c.closePath(); c.fill(); c.stroke();
    c.restore();
  }
}
