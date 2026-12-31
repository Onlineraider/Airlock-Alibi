// Meridian Station: the playable map, defined on a tile grid.
import type { Lang } from './types';

export const TILE = 40;
export const GRID_W = 84;
export const GRID_H = 56;
export const WORLD_W = GRID_W * TILE;
export const WORLD_H = GRID_H * TILE;

export interface Rect { x: number; y: number; w: number; h: number; }
export interface Room extends Rect { id: string; en: string; de: string; floor: string; accent: string; style: 'plate' | 'grid' | 'wood' | 'hex' | 'clean' | 'grate' | 'soil'; }
export interface Prop extends Rect { kind: string; solid: boolean; }
export interface Station { id: string; type: string; x: number; y: number; room: string; }
export interface Vent { id: string; x: number; y: number; room: string; net: number; }
export interface Door { id: string; room: string; tiles: [number, number][]; vertical: boolean; }
export interface FixStation { id: string; kind: 'lights' | 'reactor' | 'oxygen' | 'comms'; x: number; y: number; room: string; index: number; }

export const ROOMS: Room[] = [
  { id: 'atrium', en: 'Atrium', de: 'Atrium', x: 34, y: 4, w: 16, h: 14, floor: '#3a4666', accent: '#7fb2ff', style: 'plate' },
  { id: 'medbay', en: 'Medbay', de: 'Krankenstation', x: 20, y: 7, w: 9, h: 10, floor: '#3d5c66', accent: '#6fe3d0', style: 'clean' },
  { id: 'engine', en: 'Engine Bay', de: 'Maschinenraum', x: 8, y: 5, w: 10, h: 10, floor: '#4a3f48', accent: '#ff9e5e', style: 'grate' },
  { id: 'reactor', en: 'Reactor', de: 'Reaktor', x: 3, y: 21, w: 10, h: 14, floor: '#33384f', accent: '#5fd0ff', style: 'hex' },
  { id: 'workshop', en: 'Workshop', de: 'Werkstatt', x: 8, y: 40, w: 10, h: 11, floor: '#4d4638', accent: '#ffd166', style: 'grate' },
  { id: 'security', en: 'Security', de: 'Sicherheit', x: 19, y: 23, w: 9, h: 9, floor: '#3b3f4d', accent: '#ff6b6b', style: 'grid' },
  { id: 'power', en: 'Power Room', de: 'Stromzentrale', x: 21, y: 38, w: 9, h: 10, floor: '#43414f', accent: '#ffe45e', style: 'grid' },
  { id: 'cargo', en: 'Cargo Hold', de: 'Frachtraum', x: 34, y: 38, w: 14, h: 14, floor: '#46423f', accent: '#e0a96d', style: 'plate' },
  { id: 'lab', en: 'Lab', de: 'Labor', x: 37, y: 23, w: 11, h: 8, floor: '#44405e', accent: '#c59bff', style: 'clean' },
  { id: 'garden', en: 'Hydroponics', de: 'Gewächshaus', x: 56, y: 4, w: 12, h: 11, floor: '#35503f', accent: '#8be06a', style: 'soil' },
  { id: 'oxygen', en: 'Life Support', de: 'Lebenserhaltung', x: 55, y: 22, w: 8, h: 9, floor: '#34495c', accent: '#9be7ff', style: 'hex' },
  { id: 'observatory', en: 'Observatory', de: 'Observatorium', x: 72, y: 5, w: 9, h: 10, floor: '#2e3559', accent: '#b7a4ff', style: 'hex' },
  { id: 'bridge', en: 'Bridge', de: 'Brücke', x: 67, y: 21, w: 14, h: 14, floor: '#2f4260', accent: '#63c7ff', style: 'plate' },
  { id: 'quarters', en: 'Quarters', de: 'Quartiere', x: 70, y: 40, w: 10, h: 11, floor: '#4f4038', accent: '#ffb38a', style: 'wood' },
  { id: 'comms', en: 'Comms', de: 'Funkraum', x: 55, y: 41, w: 9, h: 10, floor: '#38495a', accent: '#7dffb2', style: 'grid' },
];

export const CORRIDORS: Rect[] = [
  { x: 29, y: 10, w: 5, h: 4 },   // medbay - atrium
  { x: 18, y: 10, w: 2, h: 4 },   // engine - medbay
  { x: 9, y: 15, w: 4, h: 6 },    // engine - reactor
  { x: 9, y: 35, w: 4, h: 5 },    // reactor - workshop
  { x: 13, y: 26, w: 6, h: 4 },   // reactor - security
  { x: 22, y: 32, w: 4, h: 6 },   // security - power
  { x: 18, y: 43, w: 3, h: 4 },   // workshop - power
  { x: 30, y: 42, w: 4, h: 4 },   // power - cargo
  { x: 50, y: 9, w: 6, h: 4 },    // atrium - hydroponics
  { x: 68, y: 8, w: 4, h: 4 },    // hydroponics - observatory
  { x: 74, y: 15, w: 4, h: 6 },   // observatory - bridge
  { x: 74, y: 35, w: 4, h: 5 },   // bridge - quarters
  { x: 64, y: 44, w: 6, h: 4 },   // comms - quarters
  { x: 48, y: 44, w: 7, h: 4 },   // cargo - comms
  { x: 40, y: 18, w: 4, h: 5 },   // atrium - lab
  { x: 40, y: 31, w: 4, h: 7 },   // lab - cargo
  { x: 48, y: 25, w: 7, h: 4 },   // lab - life support
  { x: 63, y: 25, w: 4, h: 4 },   // life support - bridge
  { x: 58, y: 15, w: 4, h: 7 },   // hydroponics - life support
];

const P = (kind: string, x: number, y: number, w: number, h: number, solid = true): Prop => ({ kind, x, y, w, h, solid });

export const PROPS: Prop[] = [
  // atrium
  P('table', 40, 9, 4, 4), P('smalltable', 36, 6, 2, 2), P('smalltable', 46, 6, 2, 2), P('smalltable', 36, 14, 2, 2), P('smalltable', 46, 14, 2, 2),
  P('planter', 34, 4, 2, 1), P('planter', 48, 4, 2, 1),
  // medbay
  P('bed', 20, 8, 3, 2), P('bed', 20, 15, 3, 2), P('scanner', 25, 12, 2, 2, false), P('cabinet', 26, 7, 3, 1),
  // engine
  P('turbine', 10, 7, 4, 3), P('turbine', 10, 12, 4, 2), P('pipes', 17, 5, 1, 4),
  // reactor
  P('core', 6, 26, 3, 4), P('coil', 3, 22, 2, 2), P('coil', 3, 32, 2, 2),
  // workshop
  P('bench', 8, 49, 5, 2), P('crate', 16, 40, 2, 2), P('lathe', 12, 44, 2, 3),
  // security
  P('desk', 20, 23, 5, 1), P('chair', 22, 25, 1, 1, false), P('locker', 27, 29, 1, 3),
  // power
  P('generator', 21, 46, 3, 2), P('generator', 27, 46, 3, 2), P('cables', 24, 42, 3, 2, false),
  // cargo
  P('crate', 36, 40, 3, 3), P('crate', 43, 41, 2, 2), P('barrel', 45, 49, 2, 2), P('crate', 37, 48, 2, 2), P('crate', 39, 49, 2, 2),
  // lab
  P('labbench', 39, 26, 3, 2), P('tank', 45, 23, 2, 2), P('tank', 37, 29, 2, 2),
  // hydroponics
  P('bed_plants', 58, 6, 2, 6), P('bed_plants', 62, 6, 2, 6), P('bed_plants', 65, 8, 2, 5),
  // life support
  P('o2tank', 55, 22, 2, 2), P('o2tank', 61, 29, 2, 2), P('fan', 57, 29, 2, 2),
  // observatory
  P('telescope', 75, 8, 3, 3), P('desk', 79, 12, 2, 3),
  // bridge
  P('helm', 77, 25, 2, 6), P('captain', 74, 27, 1, 2), P('console', 69, 21, 4, 1), P('console', 69, 34, 4, 1),
  // quarters
  P('bunk', 70, 49, 3, 2), P('bunk', 74, 49, 3, 2), P('bunk', 78, 41, 2, 3), P('sofa', 72, 44, 3, 1),
  // comms
  P('antenna', 57, 44, 2, 2), P('rack', 63, 48, 1, 3), P('rack', 55, 48, 1, 3),
];

const S = (id: string, type: string, room: string, tx: number, ty: number): Station => ({ id, type, room, x: tx * TILE, y: ty * TILE });

export const STATIONS: Station[] = [
  S('wires-power', 'wires', 'power', 29.3, 40), S('wires-security', 'wires', 'security', 27.2, 25), S('wires-atrium', 'wires', 'atrium', 34.7, 7.5),
  S('wires-lab', 'wires', 'lab', 47.2, 29.5), S('wires-bridge', 'wires', 'bridge', 67.7, 24), S('wires-quarters', 'wires', 'quarters', 70.7, 41.5),
  S('download-comms', 'download', 'comms', 60.5, 41.7), S('download-observatory', 'download', 'observatory', 73, 5.7), S('download-lab', 'download', 'lab', 38, 23.7),
  S('download-atrium', 'download', 'atrium', 48.8, 14.5), S('upload-bridge', 'upload', 'bridge', 75, 21.8),
  S('keypad-security', 'keypad', 'security', 19.8, 29), S('keypad-quarters', 'keypad', 'quarters', 75, 40.7),
  S('filter-oxygen', 'filter', 'oxygen', 59.5, 22.7), S('filter-garden', 'filter', 'garden', 56.7, 13.5),
  S('calibrate-engine', 'calibrate', 'engine', 15.5, 14), S('calibrate-workshop', 'calibrate', 'workshop', 17.2, 49),
  S('sort-lab', 'sort', 'lab', 43, 23.7), S('sort-cargo', 'sort', 'cargo', 47.2, 40),
  S('switches-power', 'switches', 'power', 21.7, 40), S('switches-workshop', 'switches', 'workshop', 9, 41),
  S('fuelfill-cargo', 'fuelfill', 'cargo', 35, 45), S('fuelpour-engine', 'fuelpour', 'engine', 9, 10.7),
  S('align-observatory', 'align', 'observatory', 73, 13.8), S('align-comms', 'align', 'comms', 55.8, 43),
  S('asteroids-bridge', 'asteroids', 'bridge', 79.5, 33),
  S('scan-medbay', 'scan', 'medbay', 26, 13),
  S('swipe-quarters', 'swipe', 'quarters', 79.2, 47), S('swipe-atrium', 'swipe', 'atrium', 49.2, 7.5),
  S('sequence-reactor', 'sequence', 'reactor', 11.8, 23),
  S('water-garden', 'water', 'garden', 64.5, 14),
  S('samples-medbay', 'samples', 'medbay', 23.5, 7.8),
];

export interface TaskType { id: string; en: string; de: string; long: boolean; visual?: boolean; duration: number; chain: string[][]; }

/** chain: for each step, the pool of station types/ids to pick from. */
export const TASK_TYPES: TaskType[] = [
  { id: 'wires', en: 'Fix wiring', de: 'Kabel verbinden', long: true, duration: 4, chain: [['wires'], ['wires'], ['wires']] },
  { id: 'data', en: 'Transfer data', de: 'Daten übertragen', long: true, duration: 6, chain: [['download'], ['upload']] },
  { id: 'fuel', en: 'Refuel engine', de: 'Triebwerk betanken', long: true, duration: 5, chain: [['fuelfill'], ['fuelpour']] },
  { id: 'keypad', en: 'Enter access code', de: 'Zugangscode eingeben', long: false, duration: 4, chain: [['keypad']] },
  { id: 'filter', en: 'Clean air filter', de: 'Luftfilter reinigen', long: false, duration: 5, chain: [['filter']] },
  { id: 'calibrate', en: 'Calibrate drive', de: 'Antrieb kalibrieren', long: false, duration: 5, chain: [['calibrate']] },
  { id: 'sort', en: 'Sort samples', de: 'Proben sortieren', long: false, duration: 6, chain: [['sort']] },
  { id: 'switches', en: 'Set breakers', de: 'Schalter einstellen', long: false, duration: 4, chain: [['switches']] },
  { id: 'align', en: 'Align antenna', de: 'Antenne ausrichten', long: false, duration: 4, chain: [['align']] },
  { id: 'asteroids', en: 'Clear debris', de: 'Trümmer abschießen', long: true, duration: 9, chain: [['asteroids']] },
  { id: 'scan', en: 'Med scan', de: 'Medizin-Scan', long: true, visual: true, duration: 8, chain: [['scan']] },
  { id: 'swipe', en: 'Swipe ID card', de: 'Ausweis durchziehen', long: false, duration: 3, chain: [['swipe']] },
  { id: 'sequence', en: 'Start reactor', de: 'Reaktor hochfahren', long: false, duration: 7, chain: [['sequence']] },
  { id: 'water', en: 'Water plants', de: 'Pflanzen gießen', long: false, duration: 5, chain: [['water']] },
  { id: 'samples', en: 'Analyse blood', de: 'Blutprobe analysieren', long: false, duration: 5, chain: [['samples']] },
];

export const taskType = (id: string) => TASK_TYPES.find((t) => t.id === id)!;
export const station = (id: string) => STATIONS.find((s) => s.id === id)!;

const V = (id: string, net: number, room: string, tx: number, ty: number): Vent => ({ id, net, room, x: tx * TILE, y: ty * TILE });
export const VENTS: Vent[] = [
  V('v-reactor', 0, 'reactor', 11.5, 33), V('v-engine', 0, 'engine', 16.2, 11.5), V('v-workshop', 0, 'workshop', 9.5, 46),
  V('v-medbay', 1, 'medbay', 27.3, 15.5), V('v-security', 1, 'security', 20.5, 30.7), V('v-power', 1, 'power', 28.5, 44),
  V('v-observatory', 2, 'observatory', 79.5, 6.5), V('v-bridge', 2, 'bridge', 68.5, 31.5), V('v-quarters', 2, 'quarters', 71.2, 47),
  V('v-atrium', 3, 'atrium', 35.5, 16.5), V('v-oxygen', 3, 'oxygen', 56, 26), V('v-garden', 3, 'garden', 66.8, 5.2),
  V('v-comms', 4, 'comms', 62.5, 45), V('v-cargo', 4, 'cargo', 46.5, 46),
];
export const vent = (id: string) => VENTS.find((v) => v.id === id)!;

const F = (id: string, kind: FixStation['kind'], index: number, room: string, tx: number, ty: number): FixStation => ({ id, kind, index, room, x: tx * TILE, y: ty * TILE });
export const FIX_STATIONS: FixStation[] = [
  F('fix-lights', 'lights', 0, 'power', 25.5, 38.7),
  F('fix-reactor-a', 'reactor', 0, 'reactor', 4, 24.5),
  F('fix-reactor-b', 'reactor', 1, 'reactor', 4, 30.5),
  F('fix-oxygen-a', 'oxygen', 0, 'oxygen', 62.2, 24),
  F('fix-oxygen-b', 'oxygen', 1, 'atrium', 42, 4.7),
  F('fix-comms', 'comms', 0, 'comms', 56, 46.5),
];

export const BUTTON = { x: 42 * TILE, y: 11 * TILE, range: 122 };
export const SPAWNS: { x: number; y: number }[] = Array.from({ length: 16 }, (_, i) => {
  const a = (i / 16) * Math.PI * 2 - Math.PI / 2;
  return { x: 42 * TILE + Math.cos(a) * 140, y: 11 * TILE + Math.sin(a) * 135 };
});

const doorTiles = (x: number, y: number, w: number, h: number): [number, number][] => {
  const out: [number, number][] = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out.push([x + i, y + j]);
  return out;
};
const D = (id: string, room: string, x: number, y: number, w: number, h: number): Door => ({ id, room, tiles: doorTiles(x, y, w, h), vertical: w === 1 });

export const DOORS: Door[] = [
  D('d-atrium-w', 'atrium', 33, 10, 1, 4), D('d-atrium-e', 'atrium', 50, 9, 1, 4), D('d-atrium-s', 'atrium', 40, 18, 4, 1),
  D('d-medbay-w', 'medbay', 19, 10, 1, 4), D('d-medbay-e', 'medbay', 29, 10, 1, 4),
  D('d-security-w', 'security', 18, 26, 1, 4), D('d-security-s', 'security', 22, 32, 4, 1),
  D('d-power-n', 'power', 22, 37, 4, 1), D('d-power-w', 'power', 20, 43, 1, 4), D('d-power-e', 'power', 30, 42, 1, 4),
  D('d-cargo-w', 'cargo', 33, 42, 1, 4), D('d-cargo-n', 'cargo', 40, 37, 4, 1), D('d-cargo-e', 'cargo', 48, 44, 1, 4),
];
export const DOOR_ROOMS = ['atrium', 'medbay', 'security', 'power', 'cargo'];

export function roomAt(x: number, y: number): string {
  const tx = x / TILE, ty = y / TILE;
  for (const r of ROOMS) if (tx >= r.x && tx < r.x + r.w && ty >= r.y && ty < r.y + r.h) return r.id;
  return 'hall';
}

/** Room, or for hallways the closest room, for talking about places. */
export function placeAt(x: number, y: number): { room: string; near: boolean } {
  const r = roomAt(x, y);
  if (r !== 'hall') return { room: r, near: false };
  let best = ROOMS[0].id, bd = Infinity;
  for (const room of ROOMS) {
    const cx = Math.max(room.x * TILE, Math.min(x, (room.x + room.w) * TILE));
    const cy = Math.max(room.y * TILE, Math.min(y, (room.y + room.h) * TILE));
    const d = Math.hypot(x - cx, y - cy);
    if (d < bd) { bd = d; best = room.id; }
  }
  return { room: best, near: true };
}

export function roomName(id: string | null, lang: Lang): string {
  const r = ROOMS.find((q) => q.id === id);
  if (!r) return lang === 'de' ? 'Flur' : 'hallway';
  return lang === 'de' ? r.de : r.en;
}

export function roomCenter(id: string): { x: number; y: number } {
  const r = ROOMS.find((q) => q.id === id)!;
  return { x: (r.x + r.w / 2) * TILE, y: (r.y + r.h / 2) * TILE };
}
