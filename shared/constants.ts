import type { Lang, Settings, Personality } from './types';
import { cleanRoles, HIDE_PRESETS } from './roles';

export const PLAYER_RADIUS = 15;
export const BASE_SPEED = 205;          // world units per second
export const KILL_RANGE = 72;
export const REPORT_RANGE = 120;
export const USE_RANGE = 66;
export const VENT_RANGE = 58;
export const VISION_CREW = 330;
export const VISION_IMP = 440;
export const VISION_LIGHTS_OUT = 105;
export const VOTE_RESULT_TIME = 5;
export const EJECT_TIME = 6;
export const REVEAL_TIME = 4.5;
export const MEETING_INTRO_TIME = 2.8;
export const CRITICAL_TIME = { reactor: 40, oxygen: 45 };
export const SABOTAGE_COOLDOWN = 28;
export const DOOR_COOLDOWN = 25;
export const DOOR_TIME = 10;
export const KILL_RANGES = { short: 56, medium: 72, long: 104 } as const;
export const ABILITY_RANGE = 96;          // shield, tag, sense, clean up
export const BOMB_RADIUS = 125;
export const SPRINT_SPEED = 1.45;

// hide and seek: distances of the danger meter (walls do not count)
export const DANGER_FAR = 900;            // beyond this the meter is empty
export const DANGER_NEAR = 150;           // closer than this it is full
export const SEEKER_VISION = 270;
export const HIDER_VISION = 380;
// more hiders, quicker hands: otherwise a big lobby could never be caught
export const catchCooldown = (hiders: number) => Math.min(11, Math.max(2.5, 44 / hiders - 0.5));
export const TASK_CUT_SHARE = 0.3;         // all tasks together can take this much off the clock
export const TASK_CUT_MAX = 5;            // seconds per task step
export const PING_SHOWN = 2.2;

export interface ColorDef { hex: string; shade: string; en: string; de: string; words: string[]; }

export const COLORS: ColorDef[] = [
  { hex: '#e5484d', shade: '#9f2a35', en: 'Red', de: 'Rot', words: ['red', 'rot', 'rote', 'roten', 'roter'] },
  { hex: '#3b6fe8', shade: '#2546a0', en: 'Blue', de: 'Blau', words: ['blue', 'blau', 'blaue', 'blauen', 'blauer'] },
  { hex: '#35b35c', shade: '#1f7a3f', en: 'Green', de: 'Grün', words: ['green', 'grün', 'gruen', 'grüne', 'grünen'] },
  { hex: '#f4c531', shade: '#b98710', en: 'Yellow', de: 'Gelb', words: ['yellow', 'gelb', 'gelbe', 'gelben', 'yello'] },
  { hex: '#9457d6', shade: '#62359a', en: 'Purple', de: 'Lila', words: ['purple', 'lila', 'violett', 'violet'] },
  { hex: '#27c3c9', shade: '#14818c', en: 'Cyan', de: 'Türkis', words: ['cyan', 'türkis', 'tuerkis', 'teal', 'türkise'] },
  { hex: '#f4812f', shade: '#b35412', en: 'Orange', de: 'Orange', words: ['orange', 'orangen', 'orangene'] },
  { hex: '#f27ab8', shade: '#b4477f', en: 'Pink', de: 'Pink', words: ['pink', 'rosa', 'pinke', 'pinken'] },
  { hex: '#e8edf4', shade: '#9aa6b8', en: 'White', de: 'Weiß', words: ['white', 'weiß', 'weiss', 'weiße', 'weißen'] },
  { hex: '#4a5266', shade: '#272c3a', en: 'Black', de: 'Schwarz', words: ['black', 'schwarz', 'schwarze', 'schwarzen'] },
  { hex: '#8d6140', shade: '#5a3b25', en: 'Brown', de: 'Braun', words: ['brown', 'braun', 'braune', 'braunen'] },
  { hex: '#a5e65a', shade: '#6ea52e', en: 'Lime', de: 'Limette', words: ['lime', 'limette', 'hellgrün', 'limettengrün'] },
  { hex: '#8a2846', shade: '#571730', en: 'Maroon', de: 'Weinrot', words: ['maroon', 'weinrot', 'bordeaux', 'weinrote', 'weinroten'] },
  { hex: '#e2c79c', shade: '#ab8d61', en: 'Sand', de: 'Sand', words: ['sand', 'tan', 'beige', 'sandfarben'] },
  { hex: '#8b95a5', shade: '#596273', en: 'Grey', de: 'Grau', words: ['grey', 'gray', 'grau', 'graue', 'grauen'] },
];

/** What everybody looks like while somebody jams their suits. */
export const CAMO_COLOR = COLORS.length - 1;
export const MAX_PLAYERS = 15;

export function colorName(c: number, lang: Lang): string {
  return lang === 'de' ? COLORS[c].de : COLORS[c].en;
}

export const PERSONALITIES: Personality[] = ['aggressive', 'quiet', 'logical', 'nervous', 'veteran', 'manipulator', 'friendly'];

// the special roles of hide and seek
export const CRATE_BUMP = 34;       // a seeker walking this close bursts a crate
export const FLASH_RANGE = 190;
export const FLASH_TIME = 2;
export const CATCH_DAZE = 1.6;      // after grabbing a double
export const SLIP_DAZE = 0.8;       // after a cat with nine lives got away
export const HAUNT_RANGE = 180;
export const HAUNT_SLOW = 0.75;
export const TRAP_LIMIT = 4;
export const TRAP_RADIUS = 30;
export const TRAP_SIGHT = 140;      // hiders spot a snare this close
export const TRAP_TIME = 4;
export const TRACK_TIME = 10;       // how long footprints can be sniffed
export const SONAR_WARN = 1.5;      // time to freeze before an echo

export const DEFAULT_SETTINGS: Settings = {
  mode: 'classic',
  view: '2d',
  hideTime: 160,
  hideVents: 2,
  hideVentTime: 7,
  headStart: 10,
  finalHunt: 30,
  seekerSpeed: 1,
  finalSpeed: 1.14,
  catchCooldown: 0,
  pingEvery: 8,
  dangerMeter: true,
  taskCut: 1,
  maxPlayers: 10,
  impostors: 2,
  difficulty: 'normal',
  botCount: 7,
  rolePref: 'random',
  playerSpeed: 1,
  crewVision: 1,
  impVision: 1,
  killCooldown: 30,
  killDistance: 'medium',
  commonTasks: 1,
  longTasks: 2,
  shortTasks: 2,
  taskBar: 'always',
  visualTasks: true,
  discussionTime: 20,
  votingTime: 60,
  anonymousVotes: false,
  emergencyMeetings: 1,
  emergencyCooldown: 15,
  confirmEjects: true,
  sabotage: true,
  vents: true,
  matchLimit: 0,
  botsReplaceLeavers: true,
  isPublic: false,
  map: 'meridian',
  roles: {},
  maxNeutrals: 1,
  abilityCooldown: 1,
  hideRoles: HIDE_PRESETS.find((p) => p.id === 'mix')!.roles,
};

/** Clamp untrusted settings into legal ranges. */
export function sanitizeSettings(input: Partial<Settings> | null | undefined, base: Settings = DEFAULT_SETTINGS): Settings {
  const s: Settings = { ...base };
  if (!input || typeof input !== 'object') return s;
  const num = (v: unknown, lo: number, hi: number, d: number) => {
    const n = v === null || v === undefined ? NaN : Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
  };
  const int = (v: unknown, lo: number, hi: number, d: number) => Math.round(num(v, lo, hi, d));
  const pick = <T extends string>(v: unknown, options: readonly T[], d: T) => (options.includes(v as T) ? (v as T) : d);
  const flag = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
  s.mode = pick(input.mode, ['classic', 'hide'], s.mode);
  s.view = pick(input.view, ['2d', '3d'], s.view);
  s.hideTime = int(input.hideTime, 90, 420, s.hideTime);
  s.hideVents = int(input.hideVents, 0, 8, s.hideVents);
  s.hideVentTime = int(input.hideVentTime, 3, 20, s.hideVentTime);
  s.headStart = int(input.headStart, 5, 30, s.headStart);
  s.finalHunt = int(input.finalHunt, 15, 90, s.finalHunt);
  s.seekerSpeed = num(input.seekerSpeed, 0.75, 1.5, s.seekerSpeed);
  s.finalSpeed = num(input.finalSpeed, 1, 1.6, s.finalSpeed);
  s.catchCooldown = int(input.catchCooldown, 0, 20, s.catchCooldown);
  s.pingEvery = int(input.pingEvery, 0, 20, s.pingEvery);
  s.dangerMeter = flag(input.dangerMeter, s.dangerMeter);
  s.taskCut = num(input.taskCut, 0, 2, s.taskCut);
  s.maxPlayers = int(input.maxPlayers, 4, MAX_PLAYERS, s.maxPlayers);
  s.impostors = int(input.impostors, 1, 3, s.impostors);
  s.difficulty = pick(input.difficulty, ['easy', 'normal', 'hard'], s.difficulty);
  s.botCount = int(input.botCount, 3, MAX_PLAYERS - 1, s.botCount);
  s.rolePref = pick(input.rolePref, ['random', 'crew', 'imp'], s.rolePref);
  s.playerSpeed = num(input.playerSpeed, 0.5, 2, s.playerSpeed);
  s.crewVision = num(input.crewVision, 0.5, 2, s.crewVision);
  s.impVision = num(input.impVision, 0.5, 2, s.impVision);
  s.killCooldown = int(input.killCooldown, 10, 60, s.killCooldown);
  s.killDistance = pick(input.killDistance, ['short', 'medium', 'long'], s.killDistance);
  s.commonTasks = int(input.commonTasks, 0, 2, s.commonTasks);
  s.longTasks = int(input.longTasks, 0, 3, s.longTasks);
  s.shortTasks = int(input.shortTasks, 0, 6, s.shortTasks);
  if (s.commonTasks + s.longTasks + s.shortTasks === 0) s.shortTasks = 1;
  s.taskBar = pick(input.taskBar, ['always', 'meetings', 'never'], s.taskBar);
  s.visualTasks = flag(input.visualTasks, s.visualTasks);
  s.discussionTime = int(input.discussionTime, 0, 120, s.discussionTime);
  s.votingTime = int(input.votingTime, 15, 300, s.votingTime);
  s.anonymousVotes = flag(input.anonymousVotes, s.anonymousVotes);
  s.emergencyMeetings = int(input.emergencyMeetings, 0, 9, s.emergencyMeetings);
  s.emergencyCooldown = int(input.emergencyCooldown, 0, 60, s.emergencyCooldown);
  s.confirmEjects = flag(input.confirmEjects, s.confirmEjects);
  s.sabotage = flag(input.sabotage, s.sabotage);
  s.vents = flag(input.vents, s.vents);
  s.matchLimit = int(input.matchLimit, 0, 30, s.matchLimit);
  s.botsReplaceLeavers = flag(input.botsReplaceLeavers, s.botsReplaceLeavers);
  s.isPublic = flag(input.isPublic, s.isPublic);
  s.roles = input.roles === undefined ? s.roles : cleanRoles(input.roles, s.roles);
  s.hideRoles = input.hideRoles === undefined ? s.hideRoles : cleanRoles(input.hideRoles, s.hideRoles, true);
  s.maxNeutrals = int(input.maxNeutrals, 0, 3, s.maxNeutrals);
  s.abilityCooldown = num(input.abilityCooldown, 0.5, 2, s.abilityCooldown);
  return s;
}

/** Highest legal impostor count for a lobby of n players. */
export function maxImpostorsFor(n: number): number {
  return n >= 9 ? 3 : n >= 6 ? 2 : 1;
}

export function cleanName(raw: unknown): string {
  return String(raw ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 12);
}
