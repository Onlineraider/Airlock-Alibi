// Understands what human players type (English and German) well enough for bots
// to react to it.
import type { Stmt } from './dialogue';
import { COLORS } from '../constants';

export interface Who { id: number; name: string; color: number; }

const ROOM_WORDS: [string, string[]][] = [
  ['atrium', ['atrium', 'cafeteria', 'cafe', 'cafeteria', 'kantine', 'meeting room']],
  ['medbay', ['medbay', 'med bay', 'med', 'krankenstation', 'krankenzimmer', 'medizin']],
  ['engine', ['engine', 'engine bay', 'maschinenraum', 'maschine', 'antrieb', 'triebwerk']],
  ['reactor', ['reactor', 'reaktor']],
  ['workshop', ['workshop', 'werkstatt']],
  ['security', ['security', 'sicherheit', 'sicherheitsraum']],
  ['power', ['power', 'power room', 'electrical', 'elec', 'strom', 'stromzentrale', 'elektrik']],
  ['cargo', ['cargo', 'storage', 'fracht', 'frachtraum', 'lager']],
  ['lab', ['lab', 'laboratory', 'labor']],
  ['garden', ['hydroponics', 'hydro', 'garden', 'greenhouse', 'gewächshaus', 'garten', 'pflanzen']],
  ['oxygen', ['life support', 'oxygen', 'o2', 'lebenserhaltung', 'sauerstoff']],
  ['observatory', ['observatory', 'observatorium', 'teleskop', 'obs']],
  ['bridge', ['bridge', 'brücke', 'bruecke', 'cockpit', 'navigation', 'nav']],
  ['quarters', ['quarters', 'quartier', 'quartiere', 'schlafraum', 'betten', 'dorm']],
  ['comms', ['comms', 'communication', 'funk', 'funkraum']],
  ['hall', ['hall', 'hallway', 'corridor', 'flur', 'gang']],
];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const word = (w: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${esc(w)}(?=$|[^\\p{L}\\p{N}])`, 'u');

export function findPlayers(text: string, players: Who[]): number[] {
  const t = text.toLowerCase();
  const hits: { id: number; at: number }[] = [];
  for (const p of players) {
    const keys = new Set<string>([p.name.toLowerCase(), ...COLORS[p.color].words]);
    let best = -1;
    for (const k of keys) {
      if (!k) continue;
      const m = word(k).exec(t);
      if (m && (best < 0 || m.index < best)) best = m.index;
    }
    if (best >= 0) hits.push({ id: p.id, at: best });
  }
  return hits.sort((a, b) => a.at - b.at).map((h) => h.id);
}

export function findRoom(text: string): string | null {
  const t = text.toLowerCase();
  for (const [id, words] of ROOM_WORDS) if (words.some((w) => word(w).test(t))) return id;
  return null;
}

export function parseChat(text: string, speaker: number, players: Who[]): Stmt[] {
  const t = ' ' + text.toLowerCase().replace(/[’']/g, "'") + ' ';
  const has = (re: RegExp) => re.test(t);
  const mentioned = findPlayers(t, players).filter((id) => id !== speaker);
  const room = findRoom(t);
  const p = mentioned[0];
  const q = has(/\?/) || has(/^ (wo|where|who|wer|why|warum|wieso)\b/);
  const out: Stmt[] = [];

  if (has(/\b(i'?m|i am|im|ich bin)\b( the| an?| der| die| ein| eine)? ?(mechanic|engineer|mechaniker(in)?|ingenieur(in)?)\b/)) out.push({ k: 'claim', role: 'mechanic' });

  const vent = has(/vent|schacht|lüftung/);
  const kill = has(/kill|gekillt|getötet|tötet|ermordet|umgebracht|murder|stabbed/);
  const sawWord = has(/\b(saw|seen|watched|witnessed)\b|gesehen|beobachtet|hab's gesehen|i swear/);
  const accuse = has(/\bsus\b|suspicious|impost|verdächtig|verräter|\bvote\b|\bvotet\b|\braus\b|it'?s |ist es|war es|wars|\bfake|gefaked|lüg|lying|liar/);
  const negated = has(/\bnot\b|\bnicht\b|wasn'?t|isn'?t|\bkein\b/);

  if (has(/not me|wasn'?t me|i didn'?t|ich (wars?|war es) nicht|ich nicht|bin unschuldig|i'?m innocent|im innocent|i am innocent|ich bin es nicht|nicht ich\b/)) out.push({ k: 'deny' });

  if (has(/\bwhere\b|\bwo\b|location|standort/) && (q || !room)) {
    out.push({ k: 'askWhere', target: p ?? null });
    return out;
  }
  if (has(/\bwhy\b|\bwarum\b|\bwieso\b|\bproof\b|beweis/) ) {
    out.push({ k: 'askWhy', target: p ?? null });
    return out;
  }
  if (has(/^ (who|wer)\b|\bwho\?|\bwer\?|anyone see|jemand (was )?gesehen/)) {
    out.push({ k: 'askWho' });
    return out;
  }

  if (p !== undefined) {
    if (has(/with me|bei mir|mit mir|together|zusammen|\bclear\b|\bsafe\b|innocent|unschuldig|vouch/) && !has(/not with me|nicht bei mir/)) out.push({ k: 'vouch', target: p, room: room ?? undefined });
    else if (has(/scan/)) out.push({ k: 'clear', target: p });
    else if (vent && !negated) out.push({ k: 'sawVent', target: p, room: room ?? undefined });
    else if (kill && !negated) {
      const victim = mentioned[1];
      if (sawWord || has(/killed|gekillt|getötet|ermordet|umgebracht/)) out.push({ k: 'sawKill', target: p, victim, room: room ?? undefined });
      else out.push({ k: 'accuse', target: p });
    } else if (negated && !has(/lying|lüg/)) out.push({ k: 'vouch', target: p });
    else if (accuse) out.push({ k: 'accuse', target: p, why: 'gut' });
    else if (room) out.push({ k: 'sawAt', target: p, room });
    else if (has(/body|leiche/)) out.push({ k: 'accuse', target: p, why: 'near_body' });
  }

  if (room) {
    const self = has(/\b(i was|i am|i'?m|im|was in|ich war|ich bin|war im|war in|bin im|bin in|me)\b/) || t.trim().split(/\s+/).length <= 2;
    const found = has(/body|leiche|dead|tot\b/);
    if (self && !found && !out.some((s) => s.k === 'sawAt' || s.k === 'sawVent' || s.k === 'sawKill')) {
      out.push({ k: 'where', room, withId: has(/with|mit|bei/) && p !== undefined ? p : undefined });
    }
  }

  if (has(/\bskip\b|skippen|überspringen/)) out.push({ k: 'skip' });
  if (!out.length && p !== undefined && t.trim().split(/\s+/).length <= 2) out.push({ k: 'accuse', target: p, why: 'gut' });
  if (!out.length && has(/^ (hi|hey|hello|hallo|moin)\b/)) out.push({ k: 'greet' });
  return out;
}
