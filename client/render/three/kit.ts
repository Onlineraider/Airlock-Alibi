// A small construction kit for the 3D view: simple shapes with a colour and a
// finish, gathered up and welded into as few meshes as possible.
import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, Euler, IcosahedronGeometry, LatheGeometry,
  Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, Quaternion, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector2, Vector3,
  type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type Finish = 'matte' | 'metal' | 'gloss' | 'glow' | 'glass';
export type Materials = Record<Finish, Material>;

/** One set of surfaces; the colour of each shape lives in its corners. */
export function materials(): Materials {
  return {
    matte: new MeshStandardMaterial({ vertexColors: true, roughness: 0.74, metalness: 0.06 }),
    metal: new MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.62 }),
    gloss: new MeshStandardMaterial({ vertexColors: true, roughness: 0.2, metalness: 0.18 }),
    glow: new MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    glass: new MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.25, transparent: true, opacity: 0.3, depthWrite: false }),
  };
}

/** The same, with one surface for everything solid: fewer draw calls for things that move and come in crowds. */
export function crowdMaterials(): Materials {
  const solid = new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.24 });
  const one = materials();
  for (const m of [one.matte, one.metal, one.gloss]) m.dispose();
  return { ...one, matte: solid, metal: solid, gloss: solid };
}

export interface Turn { rx?: number; ry?: number; rz?: number; sx?: number; sy?: number; sz?: number }

const cache = new Map<string, BufferGeometry>();

/** Shapes are made once and copied for every use. */
function shape(key: string, make: () => BufferGeometry): BufferGeometry {
  let g = cache.get(key);
  if (!g) {
    g = make();
    if (g.index) g = g.toNonIndexed();
    g.deleteAttribute('uv');
    cache.set(key, g);
  }
  return g;
}

export const boxShape = (w: number, h: number, d: number) => shape(`b${w},${h},${d}`, () => new BoxGeometry(w, h, d));
export const roundShape = (w: number, h: number, d: number, r: number) => {
  const radius = Math.min(r, w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01);
  return shape(`r${w},${h},${d},${radius}`, () => new RoundedBoxGeometry(w, h, d, radius > 4 ? 2 : 1, radius));
};
export const cylShape = (top: number, bottom: number, h: number, sides = 18, open = false) => shape(`c${top},${bottom},${h},${sides},${open}`, () => new CylinderGeometry(top, bottom, h, sides, 1, open));
export const coneShape = (r: number, h: number, sides = 14) => shape(`k${r},${h},${sides}`, () => new ConeGeometry(r, h, sides));
export const ballShape = (r: number, w = 16, h = 12, from = 0, to = Math.PI) => shape(`s${r},${w},${h},${from},${to}`, () => new SphereGeometry(r, w, h, 0, Math.PI * 2, from, to - from));
export const rockShape = (r: number, detail = 0) => shape(`i${r},${detail}`, () => new IcosahedronGeometry(r, detail));
export const torusShape = (r: number, tube: number, arc = Math.PI * 2, sides = 8, around = 24) => shape(`t${r},${tube},${arc},${sides},${around}`, () => new TorusGeometry(r, tube, sides, around, arc));
/** A turned part from [radius, height] pairs, bottom to top. */
export const latheShape = (profile: [number, number][], sides = 24) => shape(`l${sides}:${profile.join(';')}`, () => new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), sides));

const paint = new Color();

/** Collects coloured shapes and welds them into one mesh per finish. */
export class Batch {
  private parts = new Map<Finish, BufferGeometry[]>();
  private base = new Matrix4();
  private m = new Matrix4();
  private q = new Quaternion();
  private e = new Euler();
  private p = new Vector3();
  private s = new Vector3();

  /** Build in local coordinates: origin at (x, y, z), turned by `ry`. */
  place(x: number, y: number, z: number, ry: number, make: () => void) {
    const before = this.base.clone();
    this.base.multiply(new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(0, ry, 0)), new Vector3(1, 1, 1)));
    make();
    this.base.copy(before);
  }

  add(geo: BufferGeometry, color: string, finish: Finish, x: number, y: number, z: number, t: Turn = {}) {
    const g = geo.clone();
    this.e.set(t.rx ?? 0, t.ry ?? 0, t.rz ?? 0);
    this.m.compose(this.p.set(x, y, z), this.q.setFromEuler(this.e), this.s.set(t.sx ?? 1, t.sy ?? 1, t.sz ?? 1));
    g.applyMatrix4(this.m.premultiply(this.base));
    paint.set(color);
    const n = g.getAttribute('position').count, colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { colors[i * 3] = paint.r; colors[i * 3 + 1] = paint.g; colors[i * 3 + 2] = paint.b; }
    g.setAttribute('color', new BufferAttribute(colors, 3));
    let list = this.parts.get(finish);
    if (!list) this.parts.set(finish, (list = []));
    list.push(g);
  }

  /** A box with soft edges, given by its size and its centre. */
  box(w: number, h: number, d: number, x: number, y: number, z: number, color: string, finish: Finish = 'matte', r = 2, t?: Turn) {
    this.add(r > 0 ? roundShape(w, h, d, r) : boxShape(w, h, d), color, finish, x, y, z, t);
  }
  cyl(top: number, bottom: number, h: number, x: number, y: number, z: number, color: string, finish: Finish = 'matte', t?: Turn, sides = 18) {
    this.add(cylShape(top, bottom, h, sides), color, finish, x, y, z, t);
  }
  ball(r: number, x: number, y: number, z: number, color: string, finish: Finish = 'matte', t?: Turn) {
    this.add(ballShape(r, r > 8 ? 24 : 12, r > 8 ? 16 : 8), color, finish, x, y, z, t);
  }
  /** The upper half of a ball, open downwards. */
  dome(r: number, x: number, y: number, z: number, color: string, finish: Finish = 'matte', t?: Turn) {
    this.add(ballShape(r, 24, 10, 0, Math.PI / 2), color, finish, x, y, z, t);
  }
  /** A ring lying flat unless turned. */
  ring(r: number, tube: number, x: number, y: number, z: number, color: string, finish: Finish = 'matte', t: Turn = {}) {
    this.add(torusShape(r, tube), color, finish, x, y, z, { ...t, rx: (t.rx ?? 0) + Math.PI / 2 });
  }
  /** A round bar from one point to another. */
  rod(a: [number, number, number], b: [number, number, number], r: number, color: string, finish: Finish = 'metal', sides = 8) {
    const from = new Vector3(...a), to = new Vector3(...b), way = to.clone().sub(from), len = way.length();
    if (len < 0.01) return;
    const mid = from.add(to).multiplyScalar(0.5);
    const turn = new Euler().setFromQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), way.normalize()));
    this.add(cylShape(r, r, Math.round(len * 10) / 10, sides), color, finish, mid.x, mid.y, mid.z, { rx: turn.x, ry: turn.y, rz: turn.z });
  }

  /** Weld what was collected into `into`, one mesh per surface. `casts`: whether the shapes throw shadows. */
  build(into: Object3D, mats: Materials, casts = true): Mesh[] {
    const out: Mesh[] = [];
    const surfaces = new Map<Material, { finish: Finish; list: BufferGeometry[] }>();
    for (const [finish, list] of this.parts) {
      const same = surfaces.get(mats[finish]);
      if (same) same.list.push(...list);
      else surfaces.set(mats[finish], { finish, list: [...list] });
    }
    for (const [material, { finish, list }] of surfaces) {
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!merged) continue;
      const mesh = new Mesh(merged, material);
      mesh.castShadow = casts && finish !== 'glass' && finish !== 'glow';
      mesh.receiveShadow = finish !== 'glow' && finish !== 'glass';
      into.add(mesh);
      out.push(mesh);
    }
    this.parts.clear();
    return out;
  }
}

/** A texture painted with the 2D drawing tools. */
export function painted(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, anisotropy = 4): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}
