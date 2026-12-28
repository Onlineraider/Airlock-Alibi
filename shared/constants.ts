import type { Lang, Settings, Personality } from './types';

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

// hide and seek
export const HEAD_START = 10;             // the seeker waits this long
export const FINAL_HUNT = 30;             // length of the last phase
export const SEEKER_SPEED = 1.0;
export const SEEKER_FINAL_SPEED = 1.14;
export const SEEKER_VISION = 270;
export const HIDER_VISION = 380;
// more hiders, quicker hands: otherwise a big lobby could never be caught
export const catchCooldown = (hiders: number) => Math.min(11, Math.max(2.5, 44 / hiders - 0.5));
export const TASK_CUT_SHARE = 0.3;         // all tasks together can take this much off the clock
export const TASK_CUT_MAX = 5;            // seconds per task step
export const VENT_STAY = 7;
export const PING_EVERY = 8;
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
];

export function colorName(c: number, lang: Lang): string {
  return lang === 'de' ? COLORS[c].de : COLORS[c].en;
}

export const PERSONALITIES: Personality[] = ['aggressive', 'quiet', 'logical', 'nervous', 'veteran', 'manipulator', 'friendly'];

export const DEFAULT_SETTINGS: Settings = {
  mode: 'classic',
  view: '2d',
  hideTime: 160,
  hideVents: 2,
  maxPlayers: 10,
  impostors: 2,
  difficulty: 'normal',
  botCount: 7,
  rolePref: 'random',
  playerSpeed: 1,
  killCooldown: 30,
  taskCount: 5,
  discussionTime: 20,
  votingTime: 60,
  emergencyMeetings: 1,
  emergencyCooldown: 15,
  confirmEjects: true,
  matchLimit: 0,
  botsReplaceLeavers: true,
  isPublic: false,
  map: 'meridian',
};

/** Clamp untrusted settings into legal ranges. */
export function sanitizeSettings(input: Partial<Settings> | null | undefined, base: Settings = DEFAULT_SETTINGS): Settings {
  const s: Settings = { ...base };
  if (!input || typeof input !== 'object') return s;
  const num = (v: unknown, lo: number, hi: number, d: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
  };
  const int = (v: unknown, lo: number, hi: number, d: number) => Math.round(num(v, lo, hi, d));
  if (input.mode === 'classic' || input.mode === 'hide') s.mode = input.mode;
  if (input.view === '2d' || input.view === '3d') s.view = input.view;
  s.hideTime = int(input.hideTime, 90, 300, s.hideTime);
  s.hideVents = int(input.hideVents, 0, 5, s.hideVents);
  s.maxPlayers = int(input.maxPlayers, 4, 12, s.maxPlayers);
  s.impostors = int(input.impostors, 1, 3, s.impostors);
  if (input.difficulty === 'easy' || input.difficulty === 'normal' || input.difficulty === 'hard') s.difficulty = input.difficulty;
  s.botCount = int(input.botCount, 3, 11, s.botCount);
  if (input.rolePref === 'random' || input.rolePref === 'crew' || input.rolePref === 'imp') s.rolePref = input.rolePref;
  s.playerSpeed = num(input.playerSpeed, 0.75, 1.5, s.playerSpeed);
  s.killCooldown = int(input.killCooldown, 10, 60, s.killCooldown);
  s.taskCount = int(input.taskCount, 2, 8, s.taskCount);
  s.discussionTime = int(input.discussionTime, 5, 90, s.discussionTime);
  s.votingTime = int(input.votingTime, 20, 180, s.votingTime);
  s.emergencyMeetings = int(input.emergencyMeetings, 0, 3, s.emergencyMeetings);
  s.emergencyCooldown = int(input.emergencyCooldown, 0, 60, s.emergencyCooldown);
  if (typeof input.confirmEjects === 'boolean') s.confirmEjects = input.confirmEjects;
  s.matchLimit = int(input.matchLimit, 0, 30, s.matchLimit);
  if (typeof input.botsReplaceLeavers === 'boolean') s.botsReplaceLeavers = input.botsReplaceLeavers;
  if (typeof input.isPublic === 'boolean') s.isPublic = input.isPublic;
  return s;
}

/** Highest legal impostor count for a lobby of n players. */
export function maxImpostorsFor(n: number): number {
  return n >= 9 ? 3 : n >= 6 ? 2 : 1;
}

export function cleanName(raw: unknown): string {
  return String(raw ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 12);
}
