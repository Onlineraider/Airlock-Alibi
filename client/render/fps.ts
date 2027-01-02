// The first-person view: the station and the crew as real 3D models, with lamps
// and shadows (three.js, WebGL 2). Names, task arrows and the radar are drawn on
// a second canvas on top. It shows nothing the view from above would not: the
// server only sends who is in your line of sight.
//
// World x and y of the 2D game are x and z here; y points up.
//
// This module and three.js are loaded only when somebody uses 3D.
import {
  AdditiveBlending, BoxGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide, Fog, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, NeutralToneMapping, SRGBColorSpace,
  BasicShadowMap, PCFShadowMap, PerspectiveCamera, PMREMGenerator, PointLight, RingGeometry, Scene, WebGLRenderer, type Texture, type WebGLRenderTarget,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { View } from '../../shared/types';
import { BUTTON, CORRIDORS, ROOMS, TILE, VENTS, vent } from '../../shared/map';
import { BOMB_RADIUS, COLORS } from '../../shared/constants';
import { unpackLook } from '../../shared/looks';
import { CONE_HALF } from '../../shared/sight';
import { prefs } from '../prefs';
import { hatInfo } from './outfits';
import { TAGS, type Frame, type Renderer } from './renderer';
import { Crew } from './three/crew';
import { materials, painted, type Materials } from './three/kit';
import { StationModel } from './three/station';

const EYE = 52;
const PERSON = 0.95;          // crew are a little smaller than the map art, so doors and walls tower over them
const MIST = '#060a18';

type C = CanvasRenderingContext2D;
type V3 = [number, number, number];
export interface Seen { x: number; y: number; depth: number }

const QUALITY = {
  low: { ratio: 1, shadow: 1024, lamps: 0, floor: 512, anisotropy: 2, outline: false },
  medium: { ratio: 1.5, shadow: 1024, lamps: 4, floor: 1024, anisotropy: 4, outline: true },
  high: { ratio: 2, shadow: 2048, lamps: 7, floor: 1024, anisotropy: 8, outline: true },
};

interface Person { model: Crew; key: string; x: number; y: number; dx: number; dy: number; turn: number; seen: number }

export class FirstPerson {
  readonly view = document.createElement('canvas');
  readonly hud = document.createElement('canvas');
  yaw = 0;
  pitch = -0.06;
  private gl: WebGLRenderer;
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
  private safe = { top: 0, right: 0 };

  private scene = new Scene();
  private camera = new PerspectiveCamera(60, 1, 4, 2400);
  private env: WebGLRenderTarget | null = null;
  private hemi = new HemisphereLight('#cfdcff', '#4d3f52', 1);
  private sun = new DirectionalLight('#fff0dc', 1.9);
  private torch = new PointLight('#d6e8ff', 0, 400, 1);
  private lamps: PointLight[] = [];
  private mats!: Materials;
  private station!: StationModel;
  private people = new Map<number, Person>();
  private bodies = new Map<string, Crew>();
  private rings: Mesh<RingGeometry, MeshBasicMaterial>[] = [];
  private beams: Mesh<CylinderGeometry, MeshBasicMaterial>[] = [];
  private ringGeo = new RingGeometry(0.8, 1, 48).rotateX(-Math.PI / 2);
  private beamGeo = new CylinderGeometry(1, 1, 1, 24, 1, true);
  private beamTex: Texture | null = null;
  private crates: Mesh<BoxGeometry, MeshStandardMaterial>[] = [];
  private crateGeo = new BoxGeometry(34, 34, 34);
  private crateMat: MeshStandardMaterial | null = null;
  private used = 0;
  private lit = 0;
  private built = '';
  private sharp = 1;            // resolution is lowered when frames come slowly
  private slow = 0;
  private counted = 0;
  private stamp = 0;

  private static shared: FirstPerson | null | undefined;

  /** The one view per page, or null if this browser cannot draw it. */
  static get(r: Renderer): FirstPerson | null {
    if (FirstPerson.shared === undefined) {
      try { FirstPerson.shared = new FirstPerson(r); }
      catch (e) { console.warn('first-person view unavailable', e); FirstPerson.shared = null; }
    }
    return FirstPerson.shared;
  }

  /** Throws if the browser offers no WebGL 2. */
  private constructor(private r: Renderer) {
    this.gl = new WebGLRenderer({ canvas: this.view, antialias: prefs.quality !== 'low', powerPreference: 'high-performance' });
    this.gl.toneMapping = NeutralToneMapping;
    this.gl.shadowMap.enabled = true;
    this.h2d = this.hud.getContext('2d')!;
    this.view.className = 'view3d';
    this.hud.className = 'view3d marks';
    this.view.setAttribute('aria-hidden', 'true');
    this.hud.setAttribute('aria-hidden', 'true');
    r.canvas.after(this.view, this.hud);
    this.scene.background = new Color(MIST);
    this.scene.fog = new Fog(MIST, 300, 900);
    this.camera.rotation.order = 'YXZ';
    this.sun.castShadow = true;
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -430; cam.right = cam.top = 430; cam.near = 40; cam.far = 820;
    cam.updateProjectionMatrix();
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 1.6;
    this.torch.position.set(6, -4, -4);
    this.camera.add(this.torch);
    this.scene.add(this.hemi, this.sun, this.sun.target, this.camera);
    this.surroundings();
    this.view.addEventListener('webglcontextrestored', () => this.surroundings());
    this.show(false);
  }

  /** What glossy things mirror: a softly lit room. */
  private surroundings() {
    this.env?.dispose();
    const pmrem = new PMREMGenerator(this.gl);
    const room = new RoomEnvironment();
    this.env = pmrem.fromScene(room, 0.04);
    this.scene.environment = this.env.texture;
    room.dispose();
    pmrem.dispose();
  }

  /** (Re)build everything that depends on the language or the graphics setting. */
  private build() {
    const key = `${prefs.lang}.${prefs.quality}`;
    if (key === this.built) return;
    this.built = key;
    const q = QUALITY[prefs.quality];
    this.forget();
    if (this.station) {
      this.scene.remove(this.station.group);
      this.station.dispose();
      for (const m of Object.values(this.mats)) m.dispose();
    }
    this.mats = materials();
    this.station = new StationModel(this.mats, { floor: q.floor, anisotropy: q.anisotropy }, prefs.lang);
    this.scene.add(this.station.group);
    this.gl.shadowMap.type = prefs.quality === 'low' ? BasicShadowMap : PCFShadowMap;
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.sun.shadow.mapSize.set(q.shadow, q.shadow);
    this.sun.shadow.radius = 2.5;
    for (const l of this.lamps) { this.scene.remove(l); l.dispose(); }
    this.lamps = Array.from({ length: q.lamps }, () => new PointLight('#ffffff', 0, 330, 1));
    if (this.lamps.length) this.scene.add(...this.lamps);
    this.sharp = 1;
  }

  /** Let go of the figures; they are made again when next seen. */
  private forget() {
    for (const p of this.people.values()) p.model.dispose();
    this.people.clear();
    for (const b of this.bodies.values()) b.dispose();
    this.bodies.clear();
  }

  show(on: boolean) {
    this.view.hidden = this.hud.hidden = !on;
    if (on) {
      this.build();
      this.resize();
    } else this.forget();
  }

  resize() {
    this.dpr = Math.min(QUALITY[prefs.quality].ratio, window.devicePixelRatio || 1);
    this.w = this.view.clientWidth || window.innerWidth;
    this.h = this.view.clientHeight || window.innerHeight;
    this.gl.setPixelRatio(this.dpr * this.sharp);
    this.gl.setSize(this.w, this.h, false);
    this.hud.width = Math.round(this.w * this.dpr);
    this.hud.height = Math.round(this.h * this.dpr);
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

  private aim(x: number, y: number, z: number, yaw: number, pitch: number, far: number) {
    const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
    this.eye = [x, y, z];
    this.right = [cy, 0, sy];
    this.up = [-sy * sp, cp, cy * sp];
    this.fwd = [sy * cp, sp, -cy * cp];
    const aspect = this.w / this.h;
    // keep about 90 degrees side to side, without a fish-eye on tall screens
    const fy = Math.max(0.8, Math.min(1.2, 2 * Math.atan(1 / aspect)));
    this.focal = this.h / 2 / Math.tan(fy / 2);
    const cam = this.camera;
    cam.position.set(x, y, z);
    cam.rotation.set(pitch, -yaw, 0);
    cam.fov = (fy * 180) / Math.PI;
    cam.aspect = aspect;
    cam.far = far;
    cam.updateProjectionMatrix();
  }

  /** Lamps, sun and fog for this moment. */
  private light(f: Frame, px: number, pz: number, lightsOut: boolean, alarm: boolean, dt: number) {
    const me = f.view.you;
    this.lit += ((lightsOut ? 1 : 0) - this.lit) * (1 - Math.pow(0.02, dt));
    const dark = this.lit, pulse = 0.5 + 0.5 * Math.sin(f.time * 4);

    const fog = this.scene.fog as Fog;
    // walls and floor stay readable further than people do (the map is no secret)
    fog.far = Math.min(1500, this.vision * 2.5) * (1 - dark * 0.45);
    fog.near = Math.min(this.vision * 0.9, fog.far * 0.6);

    this.hemi.color.set(!me.alive ? '#b4d4ff' : alarm ? '#ff9aa4' : '#cfdcff');
    this.hemi.groundColor.set(alarm ? '#4a1420' : '#4d3f52');
    this.hemi.intensity = (alarm ? 0.6 + pulse * 0.3 : 0.68) * (1 - dark * 0.8);
    this.sun.color.set(alarm ? '#ffc0b0' : '#fff0dc');
    this.sun.intensity = (alarm ? 2.6 : 4.1) * (1 - dark * 0.93);
    this.scene.environmentIntensity = 0.26 * (1 - dark * 0.8);
    this.torch.intensity = dark * 170;
    this.torch.distance = Math.max(200, me.vision * 2);
    // lamp panels and light strips go out with the power
    (this.mats.glow as MeshBasicMaterial).color.setScalar(1 - dark * 0.8);

    // the sun's shadows follow you, in whole texels so that edges do not shimmer
    const texel = 860 / this.sun.shadow.mapSize.x;
    const sx = Math.round(px / texel) * texel, sz = Math.round(pz / texel) * texel;
    this.sun.position.set(sx - 235, 285, sz + 75);       // from the side, so shadows show
    this.sun.target.position.set(sx, 0, sz);

    // the few real lamps go to the ceiling fixtures closest ahead of you
    if (!this.lamps.length) return;
    const ax = px + Math.sin(this.yaw) * 70, az = pz - Math.cos(this.yaw) * 70;
    const near = this.station.lamps.map((l) => ({ l, d: Math.hypot(l.x - ax, l.z - az) })).sort((a, b) => a.d - b.d);
    const edge = near[this.lamps.length]?.d ?? 1e4;
    this.lamps.forEach((light, i) => {
      const n = near[i];
      if (!n) { light.intensity = 0; return; }
      light.position.set(n.l.x, 82, n.l.z);
      light.color.set(n.l.color).lerp(new Color('#ffffff'), 0.55);
      if (alarm) light.color.lerp(new Color('#ff3048'), 0.35 + pulse * 0.45);
      // fade out before handing over to another fixture
      light.intensity = 34 * Math.min(1, (edge - n.d) / 70) * (1 - dark * 0.92);
    });
  }

  /** A glowing circle on the floor, taken from a pool. */
  private ring(x: number, z: number, size: number, color: string, alpha = 1, y = 1.4) {
    let m = this.rings[this.used];
    if (!m) {
      m = new Mesh(this.ringGeo, new MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, side: DoubleSide }));
      m.renderOrder = 3;
      this.rings.push(m);
      this.scene.add(m);
    }
    this.used++;
    m.visible = true;
    m.position.set(x, y, z);
    m.scale.set(size / 2, 1, size / 2);
    m.material.color.set(color);
    m.material.opacity = Math.max(0, Math.min(1, alpha));
  }

  /** A faint column of light that marks a place from across the room. */
  private beam(i: number, x: number, z: number, color: string, alpha: number) {
    let m = this.beams[i];
    if (!m) {
      this.beamTex ??= painted(4, 64, (c) => {
        const g = c.createLinearGradient(0, 0, 0, 64);
        g.addColorStop(0, '#000'); g.addColorStop(1, '#fff');
        c.fillStyle = g; c.fillRect(0, 0, 4, 64);
      });
      m = new Mesh(this.beamGeo, new MeshBasicMaterial({ map: this.beamTex, transparent: true, depthWrite: false, toneMapped: false, side: DoubleSide, blending: AdditiveBlending }));
      this.beams[i] = m;
      this.scene.add(m);
    }
    m.visible = true;
    m.position.set(x, 32, z);
    m.scale.set(25, 64, 25);
    m.material.color.set(color);
    m.material.opacity = alpha;
  }

  private marks(f: Frame) {
    const v = f.view;
    this.used = 0;
    let beams = 0;
    for (const m of f.markers) {
      const color = m.kind === 'task' ? '#ffd45e' : '#ff4d5e';
      this.ring(m.x, m.y, 62, color, 0.6 + 0.3 * Math.sin(f.time * 4));
      this.beam(beams++, m.x, m.y, color, 0.2 + 0.07 * Math.sin(f.time * 4));
    }
    if (f.highlight) this.ring(f.highlight.x, f.highlight.y, Math.min(120, f.highlight.r * 2), f.highlight.color.startsWith('#') ? f.highlight.color : '#ffffff', 0.9, 1.8);
    if (v.you.vent) for (const q of VENTS.filter((o) => o.net === vent(v.you.vent!).net)) this.ring(q.x, q.y, 70, q.id === v.you.vent ? '#ffd45e' : '#ff7a88', 0.85, 3.6);
    for (const b of f.view.bombs) {
      const on = Math.sin(f.time * (6 + Math.max(0, 6 - b.left) * 4)) > 0;
      this.ring(b.x, b.y, BOMB_RADIUS * 2, '#ff5a46', on ? 0.75 : 0.3, 2.2);
      this.ring(b.x, b.y, 34, on ? '#ff4d3d' : '#7a2a2a', 1, 2.6);
      this.beam(beams++, b.x, b.y, '#ff5a46', on ? 0.45 : 0.12);
    }
    for (let i = beams; i < this.beams.length; i++) this.beams[i].visible = false;
    this.tricks(f);
  }

  /** What the hide and seek roles leave in the station: crates, snares, footprints. */
  private tricks(f: Frame) {
    const hd = f.view.hide;
    for (const q of hd?.tracks.slice(-90) ?? []) this.ring(q.x, q.y, 20, '#ff9a3d', 0.9 * (1 - q.age * 0.75), 1.7);
    for (const q of hd?.traps ?? []) {
      this.ring(q.x, q.y, 44, '#dfe4ee', 0.9, 2);
      this.ring(q.x, q.y, 28, '#8f97a8', 0.9, 2.2);
      this.ring(q.x, q.y, 9, Math.sin(f.time * 5) > 0 ? '#ff4d3d' : '#7a2a2a', 1, 2.4);
    }
    const crates = hd?.crates.filter((q) => !q.own) ?? [];
    crates.forEach((q, i) => {
      let m = this.crates[i];
      if (!m) {
        if (!this.crateMat) {
          const map = painted(64, 64, (c) => {
            c.fillStyle = '#b77f3f'; c.fillRect(0, 0, 64, 64);
            c.strokeStyle = '#6e451d'; c.lineWidth = 7; c.strokeRect(4, 4, 56, 56);
            c.beginPath(); c.moveTo(8, 8); c.lineTo(56, 56); c.stroke();
          });
          map.colorSpace = SRGBColorSpace;
          this.crateMat = new MeshStandardMaterial({ map, roughness: 0.85 });
        }
        m = new Mesh(this.crateGeo, this.crateMat);
        m.castShadow = m.receiveShadow = true;
        this.crates[i] = m;
        this.scene.add(m);
      }
      m.visible = true;
      m.position.set(q.x, 17, q.y);
      m.rotation.y = ((q.x * 7 + q.y * 13) % 157) / 100;
    });
    for (let i = crates.length; i < this.crates.length; i++) this.crates[i].visible = false;
  }

  /** Bring the figures up to date with who can be seen. */
  private cast(f: Frame, actors: ReturnType<Renderer['updateActors']>, px: number, pz: number, sight: number, dt: number) {
    const v = f.view, r = this.r, outline = QUALITY[prefs.quality].outline;
    this.stamp++;
    for (const { p, a, self, dead, moving } of actors) {
      if (self) continue;
      const kind = dead ? 'ghost' : 'alive';
      const key = `${p.color}.${p.look}.${kind}`;
      let q = this.people.get(p.id);
      if (!q || q.key !== key) {
        const before = q;
        before?.model.dispose();
        const model = new Crew(p.color, p.look ?? 0, kind, outline);
        model.root.scale.setScalar(PERSON);
        this.scene.add(model.root);
        const dx = before?.dx ?? BUTTON.x - a.x, dy = before?.dy ?? BUTTON.y - a.y + 1;
        this.people.set(p.id, (q = { model, key, x: a.x, y: a.y, dx, dy, turn: Math.atan2(dx, dy), seen: 0 }));
      }
      q.seen = this.stamp;
      const mx = a.x - q.x, my = a.y - q.y;
      if (Math.hypot(mx, my) > 1.5) { if (Math.hypot(mx, my) < 120) { q.dx = mx; q.dy = my; } q.x = a.x; q.y = a.y; }
      // turn smoothly towards where they are looking, or else going
      if (p.aim !== undefined) { q.dx = Math.cos(p.aim); q.dy = Math.sin(p.aim); }
      const want = Math.atan2(q.dx, q.dy);
      q.turn += Math.atan2(Math.sin(want - q.turn), Math.cos(want - q.turn)) * (1 - Math.pow(0.0006, dt));

      const len = Math.hypot(a.x - px, a.y - pz);
      // someone standing in your own shoes must not fill the screen
      const shown = len <= sight && len >= 16;
      const root = q.model.root;
      root.visible = shown && a.vis > 0.05;
      if (!root.visible) continue;
      root.position.set(a.x, 0, a.y);
      root.rotation.y = q.turn;
      q.model.fade(a.vis * Math.min(1, 0.4 + (len - 16) / 80) * (p.faded ? 0.3 : 1));
      q.model.pose(f.time, a.walk, moving, r.moodOf(v, p.id, a.x, a.y));

      if (f.targetId === p.id) this.ring(a.x, a.y, 58, '#ff4d5e', 1, 2);
      if (v.hide && p.id === v.hide.seeker) this.ring(a.x, a.y, 70 + Math.sin(f.time * 6) * 8, '#ff3c50', 0.9, 1.9);
      if (p.scanning) for (let k = 0; k < 3; k++) this.ring(a.x, a.y, 56, '#6fe3d0', 0.8 - k * 0.2, ((f.time * 70 + k * 11) % 80) + 3);
    }
    for (const [id, q] of this.people) if (q.seen !== this.stamp) { q.model.dispose(); this.people.delete(id); }

    const fallen = new Set<string>();
    for (const b of v.bodies) {
      const key = `${b.id}.${b.color}.${b.look}`;
      fallen.add(key);
      let model = this.bodies.get(key);
      if (!model) {
        this.bodies.set(key, (model = new Crew(b.color, b.look ?? 0, 'body', outline)));
        model.root.scale.setScalar(PERSON);
        model.root.position.set(b.x, 0, b.y);
        model.root.rotation.y = ((b.x * 7 + b.y * 13) % 628) / 100;
        this.scene.add(model.root);
      }
      model.pose(f.time, 0, false, 'dead');
    }
    for (const [key, model] of this.bodies) if (!fallen.has(key)) { model.dispose(); this.bodies.delete(key); }
  }

  /** Trade sharpness for smoothness when the device cannot keep up. */
  private pace(dt: number) {
    this.slow += Math.min(0.25, dt);
    if (++this.counted < 45) return;
    const each = this.slow / this.counted;
    this.slow = this.counted = 0;
    const next = each > 1 / 34 ? Math.max(0.55, this.sharp * 0.85) : each < 1 / 52 ? Math.min(1, this.sharp * 1.12) : this.sharp;
    if (Math.abs(next - this.sharp) < 0.01) return;
    this.sharp = next;
    this.resize();
  }

  render(f: Frame) {
    this.note();
    if (this.view.clientWidth !== this.w || this.view.clientHeight !== this.h) this.resize();
    this.build();
    const v = f.view, me = v.you, r = this.r;
    const dt = Math.min(0.05, f.dt);
    this.pace(f.dt);
    const actors = r.updateActors(f, dt);
    r.shakeAmp *= Math.pow(0.002, dt);
    const jitter = () => (r.shakeAmp > 0.2 ? (Math.random() - 0.5) * r.shakeAmp * 0.0016 : 0);

    const vented = me.vent ? vent(me.vent) : null;
    const px = vented ? vented.x : f.selfX, pz = vented ? vented.y : f.selfY;
    const bob = f.selfMoving && prefs.shake && me.alive ? Math.abs(Math.sin(f.time * 9)) * 1.6 : 0;
    const eyeY = vented ? 12 : me.alive ? EYE + bob : 60;

    // how far you can see is how far the authority lets you see
    this.vision += (me.vision - this.vision) * (1 - Math.pow(0.05, dt));
    const lightsOut = v.sabotage?.kind === 'lights' && me.alive && me.role !== 'imp';
    const alarm = v.sabotage?.kind === 'reactor' || v.sabotage?.kind === 'oxygen';
    const sight = Math.min(2400, this.vision * 1.18);

    this.light(f, px, pz, lightsOut, alarm, dt);
    const far = (this.scene.fog as Fog).far;
    this.aim(px, eyeY, pz, this.yaw + jitter(), this.pitch + jitter(), far + 120);
    this.station.floor(px, pz, far);
    this.station.update(f.time, dt, v, r);
    this.marks(f);
    this.cast(f, actors, px, pz, sight, dt);
    for (let i = this.used; i < this.rings.length; i++) this.rings[i].visible = false;
    this.gl.render(this.scene, this.camera);

    this.overlay(f, actors, sight, lightsOut, alarm, dt);
  }

  // ------------------------------------------------------------ on top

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
    // peeping out of your own crate
    if (v.hide?.crates.some((q) => q.own)) {
      c.fillStyle = 'rgba(74,45,18,.96)';
      c.fillRect(0, 0, W, H * 0.3); c.fillRect(0, H * 0.7, W, H * 0.3);
      c.fillRect(0, H * 0.3, W * 0.12, H * 0.4); c.fillRect(W * 0.88, H * 0.3, W * 0.12, H * 0.4);
      c.strokeStyle = '#2a1807'; c.lineWidth = 6;
      c.strokeRect(W * 0.12, H * 0.3, W * 0.76, H * 0.4);
      for (let i = 1; i < 5; i++) { c.beginPath(); c.moveTo(0, (H * 0.3 * i) / 5); c.lineTo(W, (H * 0.3 * i) / 5); c.moveTo(0, H * 0.7 + (H * 0.3 * i) / 5); c.lineTo(W, H * 0.7 + (H * 0.3 * i) / 5); c.stroke(); }
    }
    if (v.phase === 'play') {
      this.pointers(f);
      this.radar(f, actors);
      this.hud.dataset.map = f.aim == null ? 'circle' : 'cone';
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
      if (self || v.camo) continue;
      const hat = unpackLook(p.look).hat;
      const rise = hat ? Math.max(0, -hatInfo(hat).top - 74) : 0;
      const at = this.project(a.x, (80 + rise) * PERSON, a.y);
      if (!at || at.depth > far) continue;
      const size = Math.max(11, Math.min(18, (this.focal / at.depth) * 9));
      c.font = `700 ${size}px "Atkinson Hyperlegible", system-ui, sans-serif`;
      c.globalAlpha = a.vis * (dead ? 0.6 : p.faded ? 0.45 : 1) * Math.min(1, (far - at.depth) / (far * 0.25));
      c.lineWidth = 3.5;
      c.strokeStyle = 'rgba(5,8,18,.85)';
      const y = Math.max(14, at.y);
      c.strokeText(p.name, at.x, y);
      c.fillStyle = p.imp ? '#ff7a88' : '#fff';
      c.fillText(p.name, at.x, y);
      if (p.tag) {
        const [mark, color] = TAGS[p.tag];
        const tx = at.x - c.measureText(p.name).width / 2 - 10;
        c.strokeText(mark, tx, y);
        c.fillStyle = color;
        c.fillText(mark, tx, y);
      }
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
    // beacons show through walls and darkness
    for (const q of f.beacons ?? []) {
      const at = this.project(q.x, 40, q.y);
      const p = at && at.x > 30 && at.x < W - 30 && at.y > 30 && at.y < H - 30 ? at : this.around(q.x, q.y);
      const k = (f.time * 1.4) % 1;
      c.strokeStyle = q.color; c.globalAlpha = 1 - k; c.lineWidth = 4;
      c.beginPath(); c.arc(p.x, p.y, 8 + k * 30, 0, 7); c.stroke();
      c.globalAlpha = 1; c.fillStyle = q.color; c.strokeStyle = '#0b1020'; c.lineWidth = 2.5;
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
   * A round map that turns with you, showing everyone the view from above would
   * show: all around in a 2d match, only the lit cone ahead in a 3d one.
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
    // the flashlight, or else just what is on the screen right now
    const lit = f.aim != null;
    const half = lit ? CONE_HALF : Math.atan(this.w / 2 / this.focal);
    c.fillStyle = lit ? 'rgba(255,224,150,.22)' : 'rgba(94,234,212,.16)';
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
    for (const q of f.beacons ?? []) {
      const p = spot(q.x, q.y), t = (f.time * 1.4) % 1;
      c.strokeStyle = q.color; c.globalAlpha = 1 - t; c.lineWidth = 3;
      c.beginPath(); c.arc(p.x, p.y, 4 + t * 11, 0, Math.PI * 2); c.stroke();
    }
    c.globalAlpha = 1;
    c.fillStyle = '#fff'; c.strokeStyle = '#0b1020'; c.lineWidth = 1.4;
    c.beginPath(); c.moveTo(cx, cy - 7); c.lineTo(cx + 5, cy + 6); c.lineTo(cx, cy + 3); c.lineTo(cx - 5, cy + 6); c.closePath(); c.fill(); c.stroke();
    c.restore();
  }
}
