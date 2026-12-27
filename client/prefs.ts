import type { Lang, Settings } from '../shared/types';

export interface Prefs {
  lang: Lang;
  name: string;
  color: number;
  look: number;
  music: number;
  sfx: number;
  ambience: number;
  quality: 'low' | 'medium' | 'high';
  shake: boolean;
  voices: boolean;
  view: 'top' | 'first';            // how every match starts
  sight: 'circle' | 'front';        // in 3D: a radar all around, or only what is ahead
  server: string;
  lanAddress: string;
  setup: Partial<Settings>;
}

const KEY = 'airlock-alibi:prefs';
const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

const defaults: Prefs = {
  lang: typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('de') ? 'de' : 'en',
  name: '',
  color: 0,
  look: 0,
  music: 0.55,
  sfx: 0.8,
  ambience: 0.6,
  quality: coarse ? 'medium' : 'high',
  shake: !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches),
  voices: true,
  view: 'top',
  sight: 'circle',
  server: '',
  lanAddress: '',
  setup: {},
};

function load(): Prefs {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...defaults };
  }
}

export const prefs: Prefs = load();

export function savePrefs() {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch { /* private mode: keep in memory */ }
}
