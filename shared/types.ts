// Shared types for the simulation, the bots, the server and the client.
import type { RoleId, RoleRules } from './roles';

export type Lang = 'en' | 'de';
export type Role = 'crew' | 'imp';
/** Who can win a match: a team, or somebody playing for themselves. */
export type Winner = Role | 'jester' | 'hangman' | 'wolf' | 'lovers';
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
  // hide and seek
  hideTime: number;         // length of a round in seconds
  hideVents: number;        // times each hider may slip into a vent
  hideVentTime: number;     // seconds they may stay
  headStart: number;        // seconds the seeker waits
  finalHunt: number;        // length of the last phase
  seekerSpeed: number;
  finalSpeed: number;       // the seeker's speed in the last phase
  catchCooldown: number;    // seconds, 0 = depends on the number of hiders
  pingEvery: number;        // final hunt: seconds between position pings, 0 = none
  dangerMeter: boolean;
  taskCut: number;          // how much finished tasks shorten the clock, 1 = normal
  maxPlayers: number;       // lobby size, 4..15
  impostors: number;        // 1..3
  difficulty: Difficulty;
  botCount: number;         // singleplayer only
  rolePref: RolePref;       // singleplayer only
  playerSpeed: number;      // multiplier
  crewVision: number;       // multiplier
  impVision: number;        // multiplier
  killCooldown: number;     // seconds
  killDistance: 'short' | 'medium' | 'long';
  commonTasks: number;      // the same for everybody
  longTasks: number;
  shortTasks: number;
  taskBar: 'always' | 'meetings' | 'never';
  visualTasks: boolean;
  discussionTime: number;   // seconds
  votingTime: number;       // seconds
  anonymousVotes: boolean;
  emergencyMeetings: number;
  emergencyCooldown: number;
  confirmEjects: boolean;
  sabotage: boolean;
  vents: boolean;           // saboteurs may use them
  matchLimit: number;       // minutes, 0 = none
  botsReplaceLeavers: boolean;
  isPublic: boolean;        // multiplayer: shown in the public lobby list
  map: 'meridian';
  roles: RoleRules;         // which special roles can turn up
  maxNeutrals: number;
  abilityCooldown: number;  // multiplier for special abilities
  hideRoles: RoleRules;     // the special roles of hide and seek
}

export interface PlayerSpec {
  id: number;
  name: string;
  color: number;
  look?: number;           // packed outfit, see looks.ts
  isBot: boolean;
  personality?: Personality;
  rolePref?: RolePref;
  wish?: RoleId;           // singleplayer: the special role you would like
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
  // special roles
  perk: RoleId | null;
  love: number | null;     // the other half of a pair
  abilityCd: number;
  abilityLeft: number;     // seconds the effect still lasts
  charges: number;
  mark: number | null;     // tagged, hunted, bound or shielded player, by role
  disguise: number | null; // whose looks a doppelganger wears
  shield: number | null;   // the medic who shields this player
  guard: number;           // seconds an angel or a vest still protects
  gagged: boolean;
  bitten: number;          // seconds until a bite takes effect, 0 = not bitten
  biter: number;
  intel: Intel[];          // private findings
}

/** Something only one player learned. The words are chosen by the client. */
export interface Intel {
  k: 'sensedEvil' | 'sensedGood' | 'clue' | 'shieldHeld' | 'snitch' | 'misfire' | 'blocked' | 'jesterNow';
  p?: number;              // a player
  light?: boolean;         // clue: the culprit's suit colour is light
  hat?: boolean;           // clue: the culprit wears something on the head
  age?: number;            // clue: seconds since the deed
  at: number;              // game time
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
  /** Result of anonymous votes: how many each target got. */
  tally?: Record<number, number>;
  /** Voters whose vote counts twice, known once the result is shown. */
  heavy?: number[];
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
  | { t: 'vote'; target: number }
  | { t: 'ability'; target?: number };

export type GameEvent =
  | { type: 'kill'; killer: number; victim: number; x: number; y: number }
  | { type: 'vent'; who: number; vent: string; enter: boolean; x: number; y: number }
  | { type: 'meeting'; caller: number; reason: 'body' | 'emergency'; bodyId: number | null; bodyRoom: string | null }
  | { type: 'eject'; id: number | null; tie: boolean; role: Role | null; perk?: RoleId | null; remaining: number | null }
  | { type: 'sabotage'; kind: SabotageKind }
  | { type: 'fixed'; kind: SabotageKind }
  | { type: 'doors'; room: string }
  | { type: 'taskDone'; uid: number }
  | { type: 'taskStep'; uid: number }
  | { type: 'scan'; who: number }
  | { type: 'chat'; msg: ChatMsg }
  | { type: 'voted'; voter: number }
  | { type: 'over'; winner: Winner; why: string }
  | { type: 'ability'; who: number; role: RoleId; x: number; y: number; on: boolean }   // for those who see it happen
  | { type: 'intel'; intel: Intel }
  | { type: 'hidefx'; fx: HideFx; x: number; y: number }       // hide and seek roles, only for those who may notice
  | { type: 'blocked'; victim: number; x: number; y: number }
  | { type: 'boom'; x: number; y: number }
  | { type: 'alert'; x: number; y: number }               // a siren went off
  | { type: 'caught'; victim: number; left: number }   // hide and seek: everybody hears about it
  | { type: 'timeCut'; seconds: number }               // hide and seek: a task shortened the round
  | { type: 'final' };                                 // hide and seek: the final hunt begins

/** Extra state of a hide-and-seek round, as one viewer may know it. */
export type HideFx = 'crate' | 'burst' | 'decoy' | 'flash' | 'noise' | 'saved' | 'haunt' | 'trap' | 'snap' | 'sonarWarn' | 'sonar' | 'stalk' | 'appear' | 'sniff' | 'fooled';

export interface HideView {
  seeker: number;
  timeLeft: number;
  total: number;
  headStart: number;      // seconds until the seeker may move
  final: boolean;         // the last stretch: faster seeker, position pings, no vents
  danger: number;         // hiders: 0 the seeker is far away .. 1 right there
  meter: boolean;         // the host allows a danger meter
  ventUses: number;
  ventLeft: number;       // seconds you can still stay inside
  pings: { x: number; y: number }[];   // seeker only, during the final hunt or after an echo
  seekerRole: RoleId | null;           // everybody knows what they are up against
  rooted: number;                      // seconds you cannot walk (trapped, dazed)
  dazed: number;                       // seeker: seconds of not seeing anything
  stuck: number;                       // hider: seconds in a snare
  slowed: boolean;                     // seeker: a poltergeist is at work
  sonar: number;                       // seconds until an echo goes out, 0 = none coming
  crates: { x: number; y: number; own: boolean }[];   // hiders who are pretending to be cargo
  traps: { x: number; y: number }[];   // the snares you know of
  tracks: { x: number; y: number; age: number }[];    // seeker sniffing: footprints, age 0..1
  noises: { x: number; y: number }[];  // seeker only: something was heard there
}

/** Player as seen by one particular viewer. Position fields are only present if visible. */
export interface PlayerView {
  id: number;
  copy?: boolean;          // an illusionist's double, not a player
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
  /** Something the viewer knows about this player, shown next to the name. */
  tag?: 'love' | 'target' | 'shield' | 'snitch' | 'mark' | 'gag';
  faded?: boolean;         // invisible to others, shown faintly to those in the know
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
    perk: RoleId | null;
    love: number | null;
    abilityCd: number;
    abilityLeft: number;
    charges: number;
    mark: number | null;
    disguise: number | null;
    gagged: boolean;
    intel: Intel[];
    killRange: number;
    /** A tracked player's position, or null. */
    track: { id: number; x: number; y: number } | null;
    /** Scientist, while the panel is open: who is alive. */
    vitals: Record<number, boolean> | null;
  };
  bombs: { x: number; y: number; left: number }[];
  alerts: { x: number; y: number; left: number }[];
  camo: boolean;
  players: PlayerView[];
  bodies: Body[];
  taskProgress: number;   // 0..1, frozen during comms sabotage
  commsDown: boolean;
  sabotage: SabotageState | null;
  closedDoors: string[];
  meeting: MeetingState | null;
  phaseTime: number;
  over: { winner: Winner; why: string; roles: Record<number, Role>; perks: Record<number, RoleId | null>; winners: number[] } | null;
  stats: { kills: number; meetings: number; tasksDone: number };
  timeLimit: number | null;
}
