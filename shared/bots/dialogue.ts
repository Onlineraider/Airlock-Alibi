// Turns structured statements into chat lines. The meaning always comes from the
// bot's memory; only the wording is chosen here, per language and personality.
import type { Lang, Personality } from '../types';
import type { Rng } from '../rng';
import { roomName } from '../map';
import { roleDef, type RoleId } from '../roles';

export type Why = 'powers' | 'sensed' | 'kill' | 'vent' | 'near_body' | 'left_room' | 'last_with' | 'fake_task' | 'lied' | 'false_claim' | 'quiet' | 'pushed' | 'gut' | 'heard' | 'rumor' | 'near_scene';

export type Stmt =
  | { k: 'found'; room: string; victim: number }
  | { k: 'called'; target: number | null }
  | { k: 'where'; room: string; withId?: number }
  | { k: 'sawKill'; target: number; victim?: number; room?: string }
  | { k: 'sawVent'; target: number; room?: string }
  | { k: 'sawPowers'; target: number; room?: string }
  | { k: 'knows'; target: number }
  | { k: 'claim'; role: RoleId }
  | { k: 'clue'; light: boolean; hat: boolean }
  | { k: 'sawAt'; target: number; room: string }
  | { k: 'lastWith'; target: number; victim: number; room: string }
  | { k: 'accuse'; target: number; why?: Why; room?: string }
  | { k: 'vouch'; target: number; room?: string }
  | { k: 'clear'; target: number }
  | { k: 'deny' }
  | { k: 'counter'; target: number }
  | { k: 'askWhere'; target: number | null }
  | { k: 'askWho' }
  | { k: 'askWhy'; target: number | null }
  | { k: 'why'; target: number; why: Why; room?: string }
  | { k: 'agree'; target: number }
  | { k: 'doubt'; target: number }
  | { k: 'lie'; target: number; room: string }
  | { k: 'skip' }
  | { k: 'noInfo' }
  | { k: 'voteCall'; target: number }
  | { k: 'greet' }
  | { k: 'sawVictim'; victim: number; room: string }
  | { k: 'confirm'; target: number; room: string }
  | { k: 'askNear'; room: string }
  | { k: 'askQuiet'; target: number };

type Bank = Record<string, string[]>;

// {p} player, {v} victim, {in} "in the reactor", {r} room name
const EN: Bank = {
  sawPowers: ['{p} just did something only an impostor can do, {in}', 'i saw {p} use a power {in}. it\'s them', '{p} is NOT crew, i watched the trick {in}', 'vote {p}. saw their power with my own eyes'],
  knows: ['i checked {p}. they are not one of us', '{p} is hostile. my ability says so', 'trust me on this, i know {p} is bad', 'i have proof: {p}'],
  claim: ['i\'m the {role}, that\'s allowed', 'relax, i\'m a {role}', 'yes, because i\'m the {role}'],
  clue: ['clue from the body: the culprit has a {light} suit and {hat}', 'detective here: {light} suit, {hat}'],
  'accuse.powers': ['{p} used impostor powers', 'i saw what {p} can do. not crew'],
  'accuse.sensed': ['i know {p} is hostile', '{p}. i checked'],
  'why.powers': ['because i SAW {p} use a power', '{p} did something crew can\'t do'],
  'why.sensed': ['my ability showed it. {p} is bad', 'i checked {p} myself'],
  found: ['body {in}', 'found {v} dead {in}', '{v} is down, {in}', 'i just found {v} {in}', 'dead body {in}. it\'s {v}'],
  'called.none': ['i called it because something feels off', 'just want to compare notes', 'who was where? let\'s sort this out'],
  'called.target': ['i called this because of {p}', 'listen, we need to talk about {p}', 'emergency because {p} is acting weird'],
  where: ['i was {in}', 'was {in} doing tasks', 'me? {in}', 'i\'ve been {in}', 'just came from {r}', '{in}, finishing a task'],
  'where.with': ['i was {in} with {p}', '{in}, {p} saw me', 'me and {p} were {in}'],
  sawKill: ['{p} KILLED {v}!! i saw it', 'it\'s {p}. i watched them kill {v} {in}', 'vote {p}, i saw the kill', '{p} just murdered {v} right in front of me'],
  sawVent: ['{p} vented!', 'i saw {p} jump in a vent {in}', '{p} came out of the vent {in}, 100%', 'vote {p}. they used a vent'],
  sawAt: ['i saw {p} {in}', '{p} was {in} btw', 'saw {p} {in} a bit ago'],
  lastWith: ['last time i saw {v} they were with {p} {in}', '{p} was with {v} {in} before this', '{v} and {p} were together {in}'],
  accuse: ['{p} is sus', 'i think it\'s {p}', 'something about {p} is off', 'my money is on {p}'],
  'accuse.near_body': ['{p} was right next to the body', '{p} was standing by the body and didn\'t report'],
  'accuse.left_room': ['{p} came out of {r} right before this', 'i saw {p} leaving {r}. suspicious timing'],
  'accuse.last_with': ['{p} was the last one with them', '{p} was with the victim {in}. explain?'],
  'accuse.fake_task': ['{p} stood at a task and the bar never moved', 'i think {p} is faking tasks'],
  'accuse.lied': ['{p} is lying about where they were', '{p}\'s story doesn\'t add up'],
  'accuse.false_claim': ['{p} is making stuff up', '{p} lied just now. that\'s enough for me'],
  'accuse.pushed': ['{p} pushed hard for an innocent last time', 'remember who got us to eject the wrong one? {p}'],
  'accuse.near_scene': ['{p} was around {r} at the time', '{p} was close to {r} when it happened'],
  'accuse.quiet': ['{p} is awfully quiet', 'why is {p} not saying anything'],
  vouch: ['{p} was with me {in}, they\'re fine', 'can\'t be {p}, we were together', 'i\'ll vouch for {p}', '{p} was with me the whole time'],
  clear: ['{p} is clear, i watched the med scan', 'not {p}. i saw their scan', '{p} is confirmed, scan was real'],
  deny: ['wasn\'t me', 'not me, i swear', 'you\'ve got the wrong one', 'i didn\'t do anything'],
  'deny.nervous': ['w-what? no!! not me', 'um why me?? i was just doing tasks', 'no no no, i didn\'t', 'i don\'t even know where that is... not me'],
  'deny.aggressive': ['are you serious? NOT me', 'wrong. think harder', 'lol no. you\'re desperate'],
  'deny.logical': ['that doesn\'t fit. i was nowhere near', 'check my route, it wasn\'t me', 'there\'s no actual evidence against me'],
  counter: ['funny, {p}. i think YOU\'re the one', '{p} is just deflecting', 'why are you so quick to blame me, {p}?', 'honestly {p} looks worse than me'],
  askWhere: ['where was everyone?', 'where is everybody coming from?', 'ok who was where', 'locations?'],
  'askWhere.target': ['{p} where were you?', 'what were you doing, {p}?', '{p}, location?'],
  askWho: ['who?', 'any ideas?', 'did anyone see anything?', 'so who do we think?'],
  askWhy: ['why?', 'proof?', 'what makes you say that?'],
  'askWhy.target': ['why {p}?', 'what did {p} do?', 'any proof on {p}?'],
  'why.kill': ['because i SAW {p} kill', 'i watched it happen. it\'s {p}'],
  'why.vent': ['i saw {p} use a vent', '{p} vented, that\'s why'],
  'why.near_body': ['{p} was right by the body', 'saw {p} next to it'],
  'why.left_room': ['{p} walked out of {r} just before', '{p} was leaving {r} when i got there'],
  'why.last_with': ['{p} was the last one with them', 'they were together when i last saw them'],
  'why.fake_task': ['the task bar didn\'t move when {p} "did" a task', '{p} was faking a task'],
  'why.lied': ['i saw {p} somewhere else than they claim', 'their location doesn\'t match what i saw'],
  'why.false_claim': ['{p} said something i know is false', '{p} is lying, i know that for sure'],
  'why.pushed': ['{p} led us to the wrong person before', 'last vote was {p}\'s idea'],
  'why.near_scene': ['{p} was near {r}', 'timing and location fit {p}'],
  'why.quiet': ['{p} isn\'t helping at all', 'just too quiet'],
  'why.gut': ['just a feeling', 'gut feeling, nothing solid', 'not sure, {p} just moves weird'],
  'why.heard': ['going off what others said', 'others seem sure, i\'m listening'],
  agree: ['yeah i think {p} too', '+1 on {p}', 'yeah, {p} would fit', 'agreed, {p} is sus', 'i can see it being {p}'],
  doubt: ['idk, not convinced it\'s {p}', 'that\'s thin. {p} could be fine', 'don\'t rush {p} without proof', 'i\'m not sure about {p}'],
  lie: ['{p} that\'s a lie, i saw you {in}', 'no {p}, you were {in}', 'cap. {p} was {in}, i saw'],
  skip: ['not enough to go on. skip', 'skip imo', 'let\'s skip and stick together', 'i\'d skip, no proof'],
  noInfo: ['didn\'t see anything', 'saw nothing, sorry', 'was just doing tasks, no info', 'nothing from me'],
  voteCall: ['vote {p}', 'voting {p}', 'i\'m going {p}', 'let\'s get {p} out'],
  greet: ['hey', 'ok i\'m listening', 'go on'],
  sawVictim: ['last saw {v} {in}', '{v} was {in} last time i looked', 'i passed {v} {in} earlier'],
  confirm: ['yeah i saw {p} {in}', 'can confirm, {p} was {in}', '{p} checks out, saw them {in}'],
  askNear: ['who was near {r}?', 'anyone around {r}?', 'who passed by {r}?'],
  askQuiet: ['{p} you\'ve been quiet', '{p}, anything from you?', 'what about you {p}?'],
};

const DE: Bank = {
  sawPowers: ['{p} hat gerade was gemacht, das nur Saboteure können, {in}', 'hab gesehen wie {p} {in} eine Fähigkeit benutzt hat', '{p} ist NICHT Crew, ich hab den Trick {in} gesehen', 'votet {p}, das hab ich mit eigenen Augen gesehen'],
  knows: ['ich hab {p} geprüft, die Person ist nicht sauber', '{p} ist böse, das sagt meine Fähigkeit', 'glaubt mir, {p} gehört nicht zu uns', 'ich hab Gewissheit: {p}'],
  claim: ['ich bin {role}, ich darf das', 'ganz ruhig, ich bin {role}', 'ja, weil ich {role} bin'],
  clue: ['Spur an der Leiche: Anzug {light}, {hat}', 'Ermittler hier: {light}er Anzug, {hat}'],
  'accuse.powers': ['{p} hat Saboteur-Fähigkeiten benutzt', 'ich hab gesehen was {p} kann. keine Crew'],
  'accuse.sensed': ['ich weiß, dass {p} böse ist', '{p}. hab ich geprüft'],
  'why.powers': ['weil ich GESEHEN habe, wie {p} eine Fähigkeit nutzt', '{p} hat was gemacht, das die Crew nicht kann'],
  'why.sensed': ['meine Fähigkeit hat es gezeigt. {p} ist böse', 'ich hab {p} selbst geprüft'],
  found: ['Leiche {in}', 'hab {v} tot {in} gefunden', '{v} liegt {in}', 'gerade {v} {in} gefunden', 'Leiche {in}, es ist {v}'],
  'called.none': ['ich hab gedrückt, irgendwas stimmt nicht', 'lasst uns mal kurz abgleichen', 'wer war wo? klären wir das'],
  'called.target': ['ich hab wegen {p} gedrückt', 'leute, wir müssen über {p} reden', 'Notfall, {p} verhält sich komisch'],
  where: ['ich war {in}', 'war {in} Aufgaben machen', 'ich? {in}', 'bin die ganze Zeit {in} gewesen', 'komme gerade aus Richtung {r}', '{in}, hatte da eine Aufgabe'],
  'where.with': ['ich war mit {p} {in}', '{in}, {p} hat mich gesehen', '{p} und ich waren {in}'],
  sawKill: ['{p} HAT {v} GEKILLT!! hab es gesehen', 'es ist {p}. hab den Kill an {v} {in} gesehen', 'votet {p}, ich hab den Mord gesehen', '{p} hat {v} direkt vor mir umgebracht'],
  sawVent: ['{p} ist gevented!', 'hab {p} {in} in den Schacht springen sehen', '{p} kam {in} aus dem Vent, 100%', 'votet {p}, hat einen Vent benutzt'],
  sawAt: ['hab {p} {in} gesehen', '{p} war übrigens {in}', 'vorhin war {p} {in}'],
  lastWith: ['zuletzt war {v} mit {p} {in}', '{p} war vorher mit {v} {in}', '{v} und {p} waren zusammen {in}'],
  accuse: ['{p} ist sus', 'ich glaub es ist {p}', 'irgendwas stimmt mit {p} nicht', 'ich tippe auf {p}'],
  'accuse.near_body': ['{p} stand direkt an der Leiche', '{p} war neben der Leiche und hat nicht gemeldet'],
  'accuse.left_room': ['{p} kam kurz davor aus Richtung {r}', 'hab {p} aus Richtung {r} kommen sehen. komisches Timing'],
  'accuse.last_with': ['{p} war zuletzt bei dem Opfer', '{p} war {in} mit dem Opfer. erklär mal'],
  'accuse.fake_task': ['{p} stand an einer Aufgabe und der Balken blieb stehen', 'ich glaub {p} faked Aufgaben'],
  'accuse.lied': ['{p} lügt beim Standort', 'die Story von {p} passt nicht'],
  'accuse.false_claim': ['{p} denkt sich Sachen aus', '{p} hat gerade gelogen, das reicht mir'],
  'accuse.pushed': ['{p} hat letztes Mal einen Unschuldigen rausgedrückt', 'wer hat uns zum falschen Vote gebracht? {p}'],
  'accuse.near_scene': ['{p} war zu der Zeit bei {r}', '{p} war da ganz in der Nähe ({r})'],
  'accuse.quiet': ['{p} ist ganz schön still', 'warum sagt {p} nichts'],
  vouch: ['{p} war {in} bei mir, passt', 'kann nicht {p} sein, wir waren zusammen', 'ich bürge für {p}', '{p} war die ganze Zeit bei mir'],
  clear: ['{p} ist sicher, hab den Scan gesehen', 'nicht {p}, der Scan war echt', '{p} ist bestätigt, Scan gesehen'],
  deny: ['ich wars nicht', 'ich nicht, echt', 'falsche Person', 'ich hab nichts gemacht'],
  'deny.nervous': ['h-hä? nein!! ich nicht', 'äh wieso ich?? ich hab nur Aufgaben gemacht', 'nein nein, ich wars nicht', 'ich weiß nicht mal wo das ist... ich nicht'],
  'deny.aggressive': ['ernsthaft? ich NICHT', 'falsch. denk nochmal nach', 'lol nein, ganz schön verzweifelt'],
  'deny.logical': ['das passt nicht, ich war nicht mal in der Nähe', 'prüft meinen Weg, ich war es nicht', 'gegen mich gibt es keinen einzigen Beweis'],
  counter: ['witzig, {p}. ich glaub eher DU bist es', '{p} lenkt nur ab', 'warum beschuldigst du mich so schnell, {p}?', 'ehrlich gesagt wirkt {p} verdächtiger als ich'],
  askWhere: ['wo wart ihr alle?', 'wo kommt ihr her?', 'ok wer war wo', 'Standorte?'],
  'askWhere.target': ['{p} wo warst du?', 'was hast du gemacht, {p}?', '{p}, wo?'],
  askWho: ['wer?', 'Ideen?', 'hat jemand was gesehen?', 'und wen verdächtigen wir?'],
  askWhy: ['warum?', 'Beweis?', 'wie kommst du darauf?'],
  'askWhy.target': ['warum {p}?', 'was hat {p} gemacht?', 'gibts Beweise gegen {p}?'],
  'why.kill': ['weil ich den Kill von {p} GESEHEN habe', 'ich hab zugeschaut. es ist {p}'],
  'why.vent': ['hab {p} venten sehen', '{p} hat einen Vent benutzt, darum'],
  'why.near_body': ['{p} war direkt bei der Leiche', 'hab {p} daneben gesehen'],
  'why.left_room': ['{p} kam kurz vorher aus Richtung {r}', '{p} ging gerade aus Richtung {r}, als ich kam'],
  'why.last_with': ['{p} war als letztes dabei', 'die waren zusammen, als ich sie zuletzt sah'],
  'why.fake_task': ['der Balken blieb stehen, als {p} die Aufgabe "gemacht" hat', '{p} hat eine Aufgabe gefaked'],
  'why.lied': ['ich hab {p} woanders gesehen als behauptet', 'der Standort passt nicht zu dem, was ich sah'],
  'why.false_claim': ['{p} hat etwas Falsches behauptet', '{p} lügt, das weiß ich sicher'],
  'why.pushed': ['{p} hat uns schon mal zum Falschen geführt', 'der letzte Vote war die Idee von {p}'],
  'why.near_scene': ['{p} war nah dran ({r})', 'Zeit und Ort passen zu {p}'],
  'why.quiet': ['{p} hilft überhaupt nicht mit', 'einfach zu still'],
  'why.gut': ['nur ein Gefühl', 'Bauchgefühl, nichts Festes', 'keine Ahnung, {p} läuft komisch'],
  'why.heard': ['nach dem, was die anderen sagen', 'die anderen wirken sicher, ich hör drauf'],
  agree: ['ja denk auch {p}', '+1 für {p}', 'ja, {p} passt ins Bild', 'seh ich auch so, {p} ist sus', 'kann gut {p} sein'],
  doubt: ['weiß nicht, {p} überzeugt mich nicht', 'das ist dünn, {p} kann auch unschuldig sein', 'nicht ohne Beweis auf {p}', 'bei {p} bin ich unsicher'],
  lie: ['{p} das ist gelogen, du warst {in}', 'nein {p}, du warst {in}', '{p} war {in}, hab ich gesehen'],
  skip: ['zu wenig Infos, skip', 'ich würd skippen', 'skip und zusammenbleiben', 'ohne Beweis lieber skip'],
  noInfo: ['nichts gesehen', 'hab nix mitbekommen, sorry', 'nur Aufgaben gemacht, keine Infos', 'von mir nichts'],
  voteCall: ['votet {p}', 'ich vote {p}', 'ich geh auf {p}', '{p} muss raus'],
  greet: ['hey', 'ok ich hör zu', 'sprecht'],
  sawVictim: ['hab {v} zuletzt {in} gesehen', '{v} war vorhin noch {in}', 'bin vorher {in} an {v} vorbei'],
  confirm: ['ja, hab {p} {in} gesehen', 'kann ich bestätigen, {p} war {in}', 'bei {p} passt das, war {in}'],
  askNear: ['wer war {in} oder in der Nähe?', 'war jemand {in}?', 'ist jemand {in} vorbeigekommen?'],
  askQuiet: ['{p} du bist so still', '{p}, was sagst du?', 'und du, {p}?'],
};

const LOC_EN: Record<string, string> = {
  atrium: 'in the atrium', medbay: 'in medbay', engine: 'in the engine bay', reactor: 'in reactor', workshop: 'in the workshop',
  security: 'in security', power: 'in the power room', cargo: 'in cargo', lab: 'in the lab', garden: 'in hydroponics',
  oxygen: 'in life support', observatory: 'in the observatory', bridge: 'on the bridge', quarters: 'in quarters', comms: 'in comms', hall: 'in the hallway',
};
const LOC_DE: Record<string, string> = {
  atrium: 'im Atrium', medbay: 'in der Krankenstation', engine: 'im Maschinenraum', reactor: 'im Reaktor', workshop: 'in der Werkstatt',
  security: 'im Sicherheitsraum', power: 'in der Stromzentrale', cargo: 'im Frachtraum', lab: 'im Labor', garden: 'im Gewächshaus',
  oxygen: 'bei der Lebenserhaltung', observatory: 'im Observatorium', bridge: 'auf der Brücke', quarters: 'in den Quartieren', comms: 'im Funkraum', hall: 'im Flur',
};

export function locative(room: string, lang: Lang): string {
  return (lang === 'de' ? LOC_DE : LOC_EN)[room] ?? (lang === 'de' ? LOC_DE.hall : LOC_EN.hall);
}

function keyFor(s: Stmt, bank: Bank, personality: Personality): string {
  if (s.k === 'called') return s.target === null ? 'called.none' : 'called.target';
  if (s.k === 'where') return s.withId !== undefined ? 'where.with' : 'where';
  if (s.k === 'accuse') return s.why && bank[`accuse.${s.why}`] ? `accuse.${s.why}` : 'accuse';
  if (s.k === 'deny') return bank[`deny.${personality}`] ? `deny.${personality}` : 'deny';
  if (s.k === 'askWhere') return s.target === null ? 'askWhere' : 'askWhere.target';
  if (s.k === 'askWhy') return s.target === null ? 'askWhy' : 'askWhy.target';
  if (s.k === 'why') return `why.${s.why}`;
  return s.k;
}

export interface SayContext {
  lang: Lang;
  personality: Personality;
  casual: boolean;          // types in lowercase without punctuation
  name: (id: number) => string;
  rng: Rng;
  used: Set<string>;
}

export function render(s: Stmt, ctx: SayContext): string {
  const bank = ctx.lang === 'de' ? DE : EN;
  const pool = bank[keyFor(s, bank, ctx.personality)] ?? bank.noInfo;
  const fresh = pool.filter((t) => !ctx.used.has(t));
  let tpl = ctx.rng.pick(fresh.length ? fresh : pool);
  // quiet players keep it short
  if (ctx.personality === 'quiet' && fresh.length > 1) tpl = [...fresh].sort((a, b) => a.length - b.length)[ctx.rng.int(0, 1)];
  ctx.used.add(tpl);
  const anyS = s as { target?: number | null; victim?: number; room?: string; withId?: number };
  const who = anyS.withId ?? anyS.target;
  let text = tpl
    .replaceAll('{p}', who === null || who === undefined ? '?' : ctx.name(who))
    .replaceAll('{v}', anyS.victim === undefined ? (ctx.lang === 'de' ? 'jemanden' : 'someone') : ctx.name(anyS.victim))
    .replaceAll('{in}', locative(anyS.room ?? 'hall', ctx.lang))
    .replaceAll('{r}', roomName(anyS.room ?? 'hall', ctx.lang));
  if (s.k === 'claim') text = text.replaceAll('{role}', roleDef(s.role)[ctx.lang]);
  if (s.k === 'clue') {
    const de = ctx.lang === 'de';
    // "heller Anzug" but "Anzug hell": German needs the stem in one place and the ending in the other
    text = text.replaceAll('{light}er', s.light ? (de ? 'heller' : 'light') : de ? 'dunkler' : 'dark')
      .replaceAll('{light}', s.light ? (de ? 'hell' : 'light') : de ? 'dunkel' : 'dark')
      .replaceAll('{hat}', s.hat ? (de ? 'mit Kopfbedeckung' : 'something on their head') : de ? 'ohne Kopfbedeckung' : 'nothing on their head');
  }

  const urgent = s.k === 'sawKill' || s.k === 'sawVent' || s.k === 'sawPowers';
  if (ctx.personality === 'aggressive' && (urgent || s.k === 'accuse' || s.k === 'voteCall') && ctx.rng.chance(0.4)) text += '!!';
  if (ctx.personality === 'nervous' && !urgent && ctx.rng.chance(0.3)) text = (ctx.lang === 'de' ? 'äh, ' : 'um, ') + text;
  if (ctx.personality === 'friendly' && s.k === 'askWhere' && ctx.rng.chance(0.4)) text = (ctx.lang === 'de' ? 'ok ruhig, ' : 'ok calm, ') + text;
  if (ctx.personality === 'veteran' && s.k === 'skip' && ctx.rng.chance(0.5)) text += ctx.lang === 'de' ? ' und niemand läuft allein' : ' and nobody walks alone';
  if (!ctx.casual) {
    text = text.charAt(0).toUpperCase() + text.slice(1);
    if (!/[.!?]$/.test(text)) text += '.';
    if (ctx.lang === 'en') text = text.replace(/\bi\b/g, 'I');
  }
  return text;
}
