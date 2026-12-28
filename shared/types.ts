// Shared types for the simulation, the bots, the server and the client.

export type Lang = 'en' | 'de';
export type Role = 'crew' | 'imp';
export type RolePref = 'random' | 'crew' | 'imp';
export type Difficulty = 'easy' | 'normal' | 'hard';
export type Personality = 'aggressive' | 'quiet' | 'logical' | 'nervous' | 'veteran' | 'manipulator' | 'friendly';
export type SabotageKind = 'lights' | 'reactor' | 'oxygen' | 'comms';
export type Phase = 'reveal' | 'play' | 'meetingIntro' | 'discuss' | 'vote' | 'result' | 'eject' | 'over';

/** classic: sabotage and meetings. hide: one known seeker, everybody else hides. */
export type GameMode = 'classic' | 'hide';
/** 2d: seen from above, all-round sight. 3d: first person, and a flashlight cone in every view. */
export type ViewMode = '2d' | '3d';

export interface Settings {
  mode: GameMode;
  view: ViewMode;           // the host's choice, see ViewMode
  hideTime: number;         // hide and seek: length of a round in seconds
  hideVents: number;        // hide and seek: times each hider may slip into a vent
  maxPlayers: number;       // lobby size, 4..12
  impostors: number;        // 1..3
  difficulty: Difficulty;
  botCount: number;         // singleplayer only
  rolePref: RolePref;       // singleplayer only
  playerSpeed: number;      // multiplier 0.75..1.5
  killCooldown: number;     // seconds
  taskCount: number;        // tasks per player
  discussionTime: number;   // seconds
  votingTime: number;       // seconds
  emergencyMeetings: number;
  emergencyCooldown: number;
  confirmEjects: boolean;
  matchLimit: number;       // minutes, 0 = none
  botsReplaceLeavers: boolean;
  isPublic: boolean;        // multiplayer: shown in the public lobby list
  map: 'meridian';
}

export interface PlayerSpec {
  id: number;
  name: string;
  color: number;
  look?: number;           // packed outfit, see looks.ts
  isBot: boolean;
  personality?: Personality;
  rolePref?: RolePref;
}

export interface TaskStep { station: string; }
export interface TaskInst {
  uid: number;
  type: string;
  steps: TaskStep[];
  step: number;
  done: boolean;
}

export interface Player {
  id: number;
  name: string;
  color: number;
  look?: number;
  isBot: boolean;          // true for lobby bots
  botControlled: boolean;  // true while AI drives this player (bots and disconnected humans)
  left: boolean;           // permanently gone
  personality: Personality;
  x: number;
  y: number;
  moving: boolean;
  facing: 1 | -1;
  aim: number;             // where they look, radians in map coordinates (0 = right, PI/2 = down)
  alive: boolean;
  ejected: boolean;
  role: Role;
  tasks: TaskInst[];
  killCd: number;
  vent: string | null;
  ventCd: number;
  emergencies: number;
  activeTask: { uid: number; started: number } | null;
  scanning: number;        // seconds left of visible med scan
}

export interface Body { id: number; x: number; y: number; room: string; time: number; color: number; look?: number; }

export interface SabotageState {
  kind: SabotageKind;
  timeLeft: number;                 // only counts for reactor / oxygen
  lights?: boolean[];               // lights panel switches, all true = fixed
  pads?: Record<number, number>;    // reactor: playerId -> pad index currently held
  codes?: boolean[];                // oxygen: panels entered
  code?: string;                    // oxygen code shown to players
  comms?: number;                   // comms target frequency
}

export interface ChatMsg {
  id: number;
  from: number;
  text: string;
  time: number;
  ghost: boolean;
  system?: boolean;
}

export interface MeetingState {
  caller: number;
  reason: 'body' | 'emergency';
  bodyId: number | null;
  bodyRoom: string | null;
  timeLeft: number;
  votes: Record<number, number>;   // voter -> target (-1 = skip)
  chat: ChatMsg[];
  ejected: number | null;
  tie: boolean;
  number: number;
}

export type Action =
  | { t: 'move'; x: number; y: number; seq?: number; a?: number }
  | { t: 'aim'; a: number }                 // turning on the spot (3d matches)
  | { t: 'kill'; target: number }
  | { t: 'report'; body: number }
  | { t: 'meeting' }
  | { t: 'vent'; op: 'enter' | 'exit' | 'move'; vent?: string }
  | { t: 'sabotage'; kind: SabotageKind }
  | { t: 'doors'; room: string }
  | { t: 'taskStart'; uid: number }
  | { t: 'taskDone'; uid: number }
  | { t: 'taskCancel' }
  | { t: 'fix'; station: string; value?: number }
  | { t: 'chat'; text: string }
  | { t: 'vote'; target: number };

export type GameEvent =
  | { type: 'kill'; killer: number; victim: number; x: number; y: number }
  | { type: 'vent'; who: number; vent: string; enter: boolean; x: number; y: number }
  | { type: 'meeting'; caller: number; reason: 'body' | 'emergency'; bodyId: number | null; bodyRoom: string | null }
  | { type: 'eject'; id: number | null; tie: boolean; role: Role | null; remaining: number | null }
  | { type: 'sabotage'; kind: SabotageKind }
  | { type: 'fixed'; kind: SabotageKind }
  | { type: 'doors'; room: string }
  | { type: 'taskDone'; uid: number }
  | { type: 'taskStep'; uid: number }
  | { type: 'scan'; who: number }
  | { type: 'chat'; msg: ChatMsg }
  | { type: 'voted'; voter: number }
  | { type: 'over'; winner: Role; why: string }
  | { type: 'caught'; victim: number; left: number }   // hide and seek: everybody hears about it
  | { type: 'timeCut'; seconds: number }               // hide and seek: a task shortened the round
  | { type: 'final' };                                 // hide and seek: the final hunt begins

/** Extra state of a hide-and-seek round, as one viewer may know it. */
export interface HideView {
  seeker: number;
  timeLeft: number;
  total: number;
  headStart: number;      // seconds until the seeker may move
  final: boolean;         // the last stretch: faster seeker, position pings, no vents
  danger: number;         // hiders: 0 calm .. 3 the seeker is right there
  ventUses: number;
  ventLeft: number;       // seconds you can still stay inside
  pings: { x: number; y: number }[];   // seeker only, during the final hunt
}

/** Player as seen by one particular viewer. Position fields are only present if visible. */
export interface PlayerView {
  id: number;
  name: string;
  color: number;
  look?: number;
  isBot: boolean;
  botControlled: boolean;
  left: boolean;
  alive: boolean;          // as far as the viewer knows
  visible: boolean;
  x: number;
  y: number;
  moving: boolean;
  facing: 1 | -1;
  aim?: number;            // 3d matches: where they look
  scanning: boolean;
  imp: boolean;            // only true if the viewer is allowed to know
  inVent: boolean;
}

export interface View {
  time: number;
  flashlight: boolean;     // the host chose 3d
  hide?: HideView;
  phase: Phase;
  you: {
    id: number;
    role: Role;
    alive: boolean;
    x: number;
    y: number;
    tasks: TaskInst[];
    killCd: number;
    vent: string | null;
    ventCd: number;
    emergencies: number;
    emergencyCd: number;
    sabCd: number;
    doorCd: number;
    vision: number;
    speed: number;        // world units per second
    posSeq: number;       // increments when the server overrides your position
  };
  players: PlayerView[];
  bodies: Body[];
  taskProgress: number;   // 0..1, frozen during comms sabotage
  commsDown: boolean;
  sabotage: SabotageState | null;
  closedDoors: string[];
  meeting: MeetingState | null;
  phaseTime: number;
  over: { winner: Role; why: string; roles: Record<number, Role> } | null;
  stats: { kills: number; meetings: number; tasksDone: number };
  timeLimit: number | null;
}
