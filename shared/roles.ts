// Every special role: what it is called, what it can do and its numbers.
// A player without a role is plain crew or a plain saboteur. Only ever append
// ids: the host's choice is stored under these names.

/** 'hider' and 'seeker' roles exist in hide and seek only, the others in classic matches only. */
export type Team = 'crew' | 'imp' | 'neutral' | 'extra' | 'hider' | 'seeker';

export type RoleId =
  | 'mechanic' | 'medic' | 'sheriff' | 'detective' | 'tracker' | 'scientist' | 'siren' | 'mayor' | 'seer' | 'angel' | 'snitch' | 'lighter' | 'sprinter' | 'bait'
  | 'shifter' | 'phantom' | 'vampire' | 'cleaner' | 'camo' | 'bomber' | 'gagger' | 'bounty'
  | 'jester' | 'hangman' | 'survivor' | 'wolf'
  | 'lovers'
  | 'crate' | 'decoy' | 'flash' | 'ventriloquist' | 'ninelives' | 'poltergeist' | 'clockmaker'
  | 'trapper' | 'hound' | 'sonar' | 'shade';

/** What the role's extra button works on. 'kill' roles use the zap button instead. */
export type Aim = 'player' | 'body' | 'self' | 'pick' | 'kill';

export interface RoleDef {
  id: RoleId;
  team: Team;
  icon: string;
  color: string;
  en: string;
  de: string;
  about: [en: string, de: string];
  button?: [en: string, de: string];
  aim?: Aim;
  cooldown?: number;      // seconds, scaled by the host's cooldown factor
  duration?: number;      // how long the effect lasts
  charges?: number;       // uses per match
}

const CREW = '#4fd8ff', IMP = '#ff5a6a', NEUTRAL = '#c9a2ff', EXTRA = '#ff8fd0', HIDER = '#7ee8a8', SEEKER = '#ff7a59';

export const ROLES: RoleDef[] = [
  // crew
  { id: 'mechanic', team: 'crew', icon: '🔧', color: CREW, en: 'Mechanic', de: 'Mechaniker',
    about: ['You can use the vents, a few seconds at a time.', 'Du darfst durch die Schächte, immer nur ein paar Sekunden.'], cooldown: 20, duration: 12 },
  { id: 'medic', team: 'crew', icon: '✚', color: CREW, en: 'Medic', de: 'Sanitäter',
    about: ['Shield one person. The shield stops one attack.', 'Schütze eine Person. Der Schild hält einen Angriff ab.'], button: ['Shield', 'Schild'], aim: 'player', charges: 1 },
  { id: 'sheriff', team: 'crew', icon: '★', color: CREW, en: 'Sheriff', de: 'Sheriff',
    about: ['You may zap. Hit a saboteur or a loner and they are gone. Hit crew and you are.', 'Du darfst zappen. Triffst du Saboteur oder Einzelgänger, sind sie raus. Triffst du die Crew, bist du es.'], aim: 'kill' },
  { id: 'detective', team: 'crew', icon: '🔍', color: CREW, en: 'Detective', de: 'Ermittler',
    about: ['When you report a body, you get clues about the culprit.', 'Meldest du eine Leiche, bekommst du Hinweise auf den Täter.'] },
  { id: 'tracker', team: 'crew', icon: '⌖', color: CREW, en: 'Tracker', de: 'Peiler',
    about: ['Tag someone and see where they are for a while.', 'Markiere jemanden und sieh eine Weile, wo die Person ist.'], button: ['Tag', 'Peilen'], aim: 'player', cooldown: 25, duration: 20 },
  { id: 'scientist', team: 'crew', icon: '♥', color: CREW, en: 'Scientist', de: 'Forscher',
    about: ['Check from anywhere who is still alive.', 'Prüfe von überall, wer noch lebt.'], button: ['Vitals', 'Vitalwerte'], aim: 'self', cooldown: 30, duration: 6 },
  { id: 'siren', team: 'crew', icon: '📢', color: CREW, en: 'Siren', de: 'Sirene',
    about: ['If you are taken out, an alarm shows everybody the place.', 'Wirst du ausgeschaltet, zeigt ein Alarm allen den Ort.'] },
  { id: 'mayor', team: 'crew', icon: '🎖', color: CREW, en: 'Mayor', de: 'Bürgermeister',
    about: ['Your vote counts twice.', 'Deine Stimme zählt doppelt.'] },
  { id: 'seer', team: 'crew', icon: '👁', color: CREW, en: 'Seer', de: 'Hellseher',
    about: ['Twice per match, learn whether someone near you means harm.', 'Zweimal pro Runde erfährst du, ob jemand neben dir Böses will.'], button: ['Sense', 'Prüfen'], aim: 'player', cooldown: 20, charges: 2 },
  { id: 'angel', team: 'crew', icon: '✧', color: CREW, en: 'Guardian angel', de: 'Schutzengel',
    about: ['Once you are out, you can shield the living for a moment.', 'Bist du raus, kannst du Lebende kurz beschützen.'], button: ['Protect', 'Beschützen'], aim: 'player', cooldown: 35, duration: 10 },
  { id: 'snitch', team: 'crew', icon: '✎', color: CREW, en: 'Snitch', de: 'Petze',
    about: ['Finish all your tasks and you learn who the saboteurs are. They are warned just before.', 'Erledige alle Aufgaben, dann erfährst du die Saboteure. Kurz davor werden sie gewarnt.'] },
  { id: 'lighter', team: 'crew', icon: '☀', color: CREW, en: 'Lamp bearer', de: 'Lampenträger',
    about: ['You see further, and still a fair bit when the lights are out.', 'Du siehst weiter und auch bei Stromausfall noch ordentlich.'] },
  { id: 'sprinter', team: 'crew', icon: '»', color: CREW, en: 'Sprinter', de: 'Sprinter',
    about: ['Put on a burst of speed.', 'Leg einen Sprint ein.'], button: ['Sprint', 'Sprint'], aim: 'self', cooldown: 25, duration: 5 },
  { id: 'bait', team: 'crew', icon: '⚓', color: CREW, en: 'Bait', de: 'Köder',
    about: ['Whoever takes you out reports your body at once.', 'Wer dich ausschaltet, meldet sofort deine Leiche.'] },
  // saboteurs
  { id: 'shifter', team: 'imp', icon: '⇄', color: IMP, en: 'Doppelganger', de: 'Doppelgänger',
    about: ['Take on someone else’s looks and name for a while.', 'Nimm eine Weile Aussehen und Namen einer anderen Person an.'], button: ['Disguise', 'Verwandeln'], aim: 'pick', cooldown: 25, duration: 18 },
  { id: 'phantom', team: 'imp', icon: '◌', color: IMP, en: 'Phantom', de: 'Phantom',
    about: ['Turn invisible. You cannot zap while you are, but you can reappear whenever you like.', 'Werde unsichtbar. So lange kannst du nicht zappen, aber jederzeit wieder auftauchen.'], button: ['Vanish', 'Unsichtbar'], aim: 'self', cooldown: 30, duration: 9 },
  { id: 'vampire', team: 'imp', icon: '☾', color: IMP, en: 'Vampire', de: 'Blutsauger',
    about: ['Your victim falls only a while later, when you are long gone.', 'Dein Opfer fällt erst etwas später um, wenn du längst weg bist.'], aim: 'kill', duration: 8 },
  { id: 'cleaner', team: 'imp', icon: '✦', color: IMP, en: 'Cleaner', de: 'Putzkraft',
    about: ['Make a body disappear before it is found.', 'Lass eine Leiche verschwinden, bevor man sie findet.'], button: ['Clean up', 'Beseitigen'], aim: 'body', cooldown: 30 },
  { id: 'camo', team: 'imp', icon: '▒', color: IMP, en: 'Camouflager', de: 'Tarner',
    about: ['For a few seconds everybody looks the same.', 'Für ein paar Sekunden sehen alle gleich aus.'], button: ['Camouflage', 'Tarnen'], aim: 'self', cooldown: 40, duration: 12 },
  { id: 'bomber', team: 'imp', icon: '●', color: IMP, en: 'Bomber', de: 'Sprengmeister',
    about: ['Drop a charge. It goes off after a few seconds. Get away.', 'Leg eine Ladung. Sie zündet nach ein paar Sekunden. Nichts wie weg.'], button: ['Bomb', 'Bombe'], aim: 'self', cooldown: 40, duration: 6 },
  { id: 'gagger', team: 'imp', icon: '⊘', color: IMP, en: 'Silencer', de: 'Knebler',
    about: ['Mark someone: they cannot speak in the next meeting.', 'Markiere jemanden: Die Person kann in der nächsten Sitzung nicht reden.'], button: ['Silence', 'Knebeln'], aim: 'player', cooldown: 20 },
  { id: 'bounty', team: 'imp', icon: '◎', color: IMP, en: 'Bounty hunter', de: 'Kopfgeldjäger',
    about: ['You have a mark. Take out that one and your cooldown is tiny, anyone else and it is long.', 'Du hast ein Ziel. Triffst du es, ist die Abklingzeit winzig, bei anderen lang.'] },
  // on their own
  { id: 'jester', team: 'neutral', icon: '🃏', color: NEUTRAL, en: 'Jester', de: 'Narr',
    about: ['Get yourself ejected. Then you win alone.', 'Lass dich rauswerfen. Dann gewinnst nur du.'] },
  { id: 'hangman', team: 'neutral', icon: '⚖', color: NEUTRAL, en: 'Hangman', de: 'Henker',
    about: ['Get your target ejected and you win alone. If they die otherwise, you become a jester.', 'Bring dein Ziel zum Rauswurf, dann gewinnst nur du. Stirbt es anders, wirst du zum Narren.'] },
  { id: 'survivor', team: 'neutral', icon: '⛨', color: NEUTRAL, en: 'Survivor', de: 'Überlebenskünstler',
    about: ['Be alive at the end and you win along with whoever wins. Your vest protects you briefly.', 'Lebst du am Ende, gewinnst du mit, egal wer siegt. Deine Weste schützt dich kurz.'], button: ['Vest', 'Weste'], aim: 'self', cooldown: 30, duration: 8, charges: 3 },
  { id: 'wolf', team: 'neutral', icon: '🐺', color: '#ffa24a', en: 'Lone wolf', de: 'Einzeltäter',
    about: ['Everybody is your enemy. Be one of the last two and you win.', 'Alle sind deine Gegner. Bleib unter den letzten zwei, dann gewinnst du.'], aim: 'kill' },
  // on top of any role
  { id: 'lovers', team: 'extra', icon: '❤', color: EXTRA, en: 'Lovers', de: 'Liebespaar',
    about: ['Two people are bound together. If one dies, so does the other. Both alive among the last three: you win.', 'Zwei gehören zusammen. Stirbt einer, stirbt auch der andere. Unter den letzten drei gewinnt ihr zu zweit.'] },
  // hide and seek: hiders
  { id: 'crate', team: 'hider', icon: '📦', color: HIDER, en: 'Cargo crate', de: 'Frachtkiste',
    about: ['Turn into a crate. Moving ends it, and so does a seeker who walks into you.', 'Werde zur Kiste. Bewegst du dich, ist es vorbei, auch wenn der Sucher dagegenläuft.'], button: ['Crate', 'Kiste'], aim: 'self', cooldown: 20, duration: 10 },
  { id: 'decoy', team: 'hider', icon: '👯', color: HIDER, en: 'Illusionist', de: 'Illusionist',
    about: ['Send a double of yourself running the way you are facing. A seeker who catches it is dazed.', 'Schick ein Doppel von dir in deine Blickrichtung los. Fängt der Sucher es, ist er benommen.'], button: ['Double', 'Doppel'], aim: 'self', cooldown: 28, duration: 7 },
  { id: 'flash', team: 'hider', icon: '⚡', color: HIDER, en: 'Flasher', de: 'Blitzer',
    about: ['Blind a nearby seeker for two seconds. Once per round.', 'Blende den Sucher in deiner Nähe für zwei Sekunden. Einmal pro Runde.'], button: ['Flash', 'Blitz'], aim: 'self', charges: 1 },
  { id: 'ventriloquist', team: 'hider', icon: '📣', color: HIDER, en: 'Ventriloquist', de: 'Bauchredner',
    about: ['Throw your voice: the seeker hears someone far away from you.', 'Verstell deine Stimme: Der Sucher hört jemanden, weit weg von dir.'], button: ['Throw voice', 'Rufen'], aim: 'self', cooldown: 22 },
  { id: 'ninelives', team: 'hider', icon: '🐈', color: HIDER, en: 'Nine lives', de: 'Neun Leben',
    about: ['Before the final hunt, the first catch slips off you. Run!', 'Vor der Endjagd rutscht der erste Fang an dir ab. Lauf!'], duration: 2, charges: 1 },
  { id: 'poltergeist', team: 'hider', icon: '👻', color: HIDER, en: 'Poltergeist', de: 'Poltergeist',
    about: ['Once you are caught, haunt the seeker from close by to slow them down.', 'Bist du gefangen, spuk den Sucher aus der Nähe an. Dann wird er langsam.'], button: ['Haunt', 'Spuken'], aim: 'self', cooldown: 35, duration: 3, charges: 2 },
  { id: 'clockmaker', team: 'hider', icon: '⏳', color: HIDER, en: 'Clockmaker', de: 'Uhrmacher',
    about: ['Your tasks take twice as much off the clock.', 'Deine Aufgaben verkürzen die Zeit doppelt so stark.'] },
  // hide and seek: the seeker
  { id: 'trapper', team: 'seeker', icon: '🪤', color: SEEKER, en: 'Trapper', de: 'Fallensteller',
    about: ['Lay up to four snares. Whoever steps into one is stuck, and you hear it.', 'Leg bis zu vier Fallen. Wer hineintritt, hängt fest, und du hörst es.'], button: ['Trap', 'Falle'], aim: 'self', cooldown: 10 },
  { id: 'hound', team: 'seeker', icon: '🐾', color: SEEKER, en: 'Bloodhound', de: 'Spürnase',
    about: ['Sniff out where the others have just been walking.', 'Wittere, wo die anderen gerade entlanggelaufen sind.'], button: ['Sniff', 'Wittern'], aim: 'self', cooldown: 28, duration: 5 },
  { id: 'sonar', team: 'seeker', icon: '📡', color: SEEKER, en: 'Sonar', de: 'Echolot',
    about: ['A ping finds everyone who is moving. They are warned first: whoever freezes stays hidden.', 'Ein Echo findet alle, die sich bewegen. Sie werden vorher gewarnt: Wer stillhält, bleibt unentdeckt.'], button: ['Ping', 'Echo'], aim: 'self', cooldown: 20 },
  { id: 'shade', team: 'seeker', icon: '🌘', color: SEEKER, en: 'Shade', de: 'Schatten',
    about: ['Stalk unseen and silent: no heartbeat warns them. You have to reappear to catch.', 'Schleich unsichtbar und lautlos, kein Herzklopfen warnt sie. Zum Fangen musst du auftauchen.'], button: ['Stalk', 'Schleichen'], aim: 'self', cooldown: 20, duration: 7 },
];

export const isHideRole = (r: RoleDef) => r.team === 'hider' || r.team === 'seeker';
export const ROLE_IDS: RoleId[] = ROLES.map((r) => r.id);
const CLASSIC_IDS = ROLES.filter((r) => !isHideRole(r)).map((r) => r.id);
const HIDE_IDS = ROLES.filter(isHideRole).map((r) => r.id);
const byId = new Map(ROLES.map((r) => [r.id, r]));
export const roleDef = (id: RoleId) => byId.get(id)!;

/** [how many at most, chance in percent for each]. */
export type RoleRule = [count: number, chance: number];
export type RoleRules = Partial<Record<RoleId, RoleRule>>;

/** How many of one role a match can have. */
export const maxCount = (r: RoleDef) => (r.id === 'lovers' || r.team === 'neutral' || r.team === 'seeker' ? 1 : 3);

/** Clamp whatever a client sends into something the game can use. */
export function cleanRoles(input: unknown, base: RoleRules = {}, hide = false): RoleRules {
  if (!input || typeof input !== 'object') return { ...base };
  const out: RoleRules = {};
  for (const r of ROLES) {
    if (isHideRole(r) !== hide) continue;
    const v = (input as Record<string, unknown>)[r.id];
    if (!Array.isArray(v)) continue;
    const max = maxCount(r);
    const count = Math.round(Math.max(0, Math.min(max, Number(v[0]) || 0)));
    const chance = Math.round(Math.max(10, Math.min(100, Number(v[1]) || 100)));
    if (count) out[r.id] = [count, chance];
  }
  return out;
}

const all = (ids: RoleId[], chance = 100): RoleRules => Object.fromEntries(ids.map((id) => [id, [1, chance]])) as RoleRules;

/** Ready-made mixes for the host. */
export const ROLE_PRESETS: { id: string; en: string; de: string; roles: RoleRules; neutrals: number }[] = [
  { id: 'none', en: 'No roles', de: 'Ohne Rollen', roles: {}, neutrals: 0 },
  { id: 'station', en: 'Well rounded', de: 'Ausgewogen', roles: all(['mechanic', 'medic', 'detective', 'tracker', 'scientist', 'siren', 'angel', 'shifter', 'phantom']), neutrals: 0 },
  { id: 'drama', en: 'Drama', de: 'Drama', roles: { ...all(['sheriff', 'seer', 'mayor', 'snitch', 'jester', 'hangman', 'vampire', 'gagger']), ...all(['lovers'], 70) }, neutrals: 2 },
  { id: 'chaos', en: 'Everything at once', de: 'Alles auf einmal', roles: all(CLASSIC_IDS, 60), neutrals: 3 },
];

/** Mixes for hide and seek. There is one seeker, so one of the seeker roles that come up is drawn. */
export const HIDE_PRESETS: { id: string; en: string; de: string; roles: RoleRules }[] = [
  { id: 'none', en: 'No roles', de: 'Ohne Rollen', roles: {} },
  { id: 'mix', en: 'Mixed', de: 'Gemischt', roles: { ...all(['crate', 'decoy', 'flash', 'ventriloquist', 'poltergeist'], 60), ...all(['ninelives', 'clockmaker'], 40), ...all(['trapper', 'hound', 'sonar', 'shade']) } },
  { id: 'chaos', en: 'Everything at once', de: 'Alles auf einmal', roles: all(HIDE_IDS) },
];
