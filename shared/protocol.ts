import type { Action, Difficulty, GameEvent, Lang, Settings, View } from './types';

export interface LobbyPlayer { id: number; name: string; color: number; look?: number; isBot: boolean; connected: boolean; host: boolean; }
export interface LobbyState { code: string; players: LobbyPlayer[]; settings: Settings; running: boolean; }
/** One line of the public lobby list. */
export interface LobbyListing { code: string; host: string; color: number; look?: number; lang: Lang; players: number; humans: number; max: number; running: boolean; mode?: 'classic' | 'hide'; view?: '2d' | '3d'; }

export type ClientMsg =
  | { t: 'hello'; name: string; color: number; look?: number; lang: Lang; token?: string; create?: boolean; open?: boolean; v?: number }
  | { t: 'profile'; name: string; color: number; look?: number }
  | { t: 'settings'; settings: Partial<Settings> }
  | { t: 'addBot'; difficulty?: Difficulty; fill?: boolean }
  | { t: 'remove'; id: number }
  | { t: 'start' }
  | { t: 'again' }
  | { t: 'act'; a: Action }
  | { t: 'ping'; ts: number }
  | { t: 'leave' };

export type ErrorCode = 'full' | 'notfound' | 'started' | 'kicked' | 'closed' | 'needPlayers' | 'outdated';

export type ServerMsg =
  | { t: 'welcome'; you: number; token: string; code: string }
  | { t: 'lobby'; state: LobbyState }
  | { t: 'view'; view: View; chatKept?: boolean }
  | { t: 'ev'; e: GameEvent }
  | { t: 'error'; code: ErrorCode }
  | { t: 'pong'; ts: number };

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
/** Raised when page and server stop understanding each other. */
export const PROTOCOL = 2;
