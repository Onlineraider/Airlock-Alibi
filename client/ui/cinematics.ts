// Full-screen moments: role reveal, takedown, meeting call, airlock ejection, end screen.
import type { GameEvent, View } from '../../shared/types';
import { COLORS } from '../../shared/constants';
import { roleDef, type RoleId } from '../../shared/roles';
import { lang, roleName, TEAM_KEY } from './rules';
import { audio } from '../audio';
import { prefs } from '../prefs';
import { t } from '../i18n';
import { drawChar, paintPortrait, type Mood } from '../render/chars';
import { button, h } from './dom';

type EjectInfo = Extract<GameEvent, { type: 'eject' }>;

function stage(cls: string, ...children: (Node | string | null)[]) {
  return h('div', { class: `cine ${cls}` }, ...children);
}

/** A row of animated technicians. Returns the element and a stop function. */
function lineup(members: { color: number; look?: number; name: string; mood: Mood; you?: boolean; dead?: boolean; role?: RoleId | null }[], size: number) {
  const faces: HTMLCanvasElement[] = [];
  const row = h('div', { class: 'lineup' }, ...members.map((m, i) => {
    const cv = h('canvas', { class: 'face' });
    cv.style.width = `${size}px`; cv.style.height = `${size * 1.3}px`;
    faces[i] = cv;
    let role: HTMLElement | null = null;
    if (m.role) {
      const r = roleDef(m.role);
      role = h('small', {}, `${r.icon} ${roleName(r)}`);
      role.style.color = r.color;
    }
    const fig = h('figure', { class: m.you ? 'you' : '' }, cv, h('figcaption', {}, m.name, role));
    fig.style.animationDelay = `${i * 0.08}s`;
    return fig;
  }));
  let timer = 0;
  const tick = () => {
    if (!row.isConnected) { if (timer) return; }
    members.forEach((m, i) => paintPortrait(faces[i], m.color, m.mood, performance.now() / 1000 + i, m.dead, m.look));
    timer = window.setTimeout(tick, 80);
  };
  requestAnimationFrame(tick);
  return { row, stop: () => clearTimeout(timer) };
}

export interface Cine { el: HTMLElement; dispose: () => void; }

function hideReveal(view: View): Cine {
  const me = view.you;
  const seeking = me.role === 'imp';
  const seeker = view.players.find((p) => p.id === view.hide!.seeker)!;
  const members = view.players
    .filter((p) => !p.left && (seeking ? p.id !== me.id : p.id === seeker.id || p.id === me.id))
    .map((p) => ({ color: p.color, look: p.look, name: p.name, mood: (p.id === seeker.id ? 'angry' : seeking ? 'idle' : 'shock') as Mood, you: p.id === me.id }));
  const line = lineup(members, members.length > 7 ? 48 : 76);
  audio.reveal(seeking);
  const def = me.perk ? roleDef(me.perk) : null;
  const title = h('h1', {}, def ? roleName(def) : seeking ? t('roleSeeker') : t('roleHider'));
  if (def) title.style.color = def.color;
  // the hiders are told what kind of seeker is after them
  const threat = !seeking && view.hide!.seekerRole ? roleDef(view.hide!.seekerRole) : null;
  const el = stage(seeking ? 'reveal imp' : 'reveal crew',
    h('p', { class: 'small-line' }, t('youAre')),
    def ? h('div', { class: 'role-mark', 'aria-hidden': 'true' }, def.icon) : null,
    title,
    def ? h('p', { class: 'team' }, seeking ? t('roleSeeker') : t('roleHider')) : null,
    h('p', {}, def ? def.about[lang()] : seeking ? t('revealSeeker') : t('revealHider')),
    line.row,
    seeking ? null : h('p', { class: 'dim' }, t('seekerIs', { p: seeker.name })),
    threat ? h('p', { class: 'love' }, `${threat.icon} ${t('seekerRole', { r: roleName(threat) })} ${threat.about[lang()]}`) : null);
  return { el, dispose: () => { line.stop(); el.remove(); } };
}

export function revealCine(view: View): Cine {
  if (view.hide) return hideReveal(view);
  const me = view.you;
  const imp = me.role === 'imp';
  const def = me.perk ? roleDef(me.perk) : null;
  const neutral = def?.team === 'neutral';
  const members = view.players
    .filter((p) => !p.left && (imp ? p.imp : true))
    .sort((a, b) => (a.id === me.id ? -1 : b.id === me.id ? 1 : 0))
    .map((p) => ({ color: p.color, look: p.look, name: p.name, mood: (imp ? 'angry' : 'idle') as Mood, you: p.id === me.id }));
  const line = lineup(members, members.length > 10 ? 40 : members.length > 7 ? 48 : 68);
  const impCount = view.players.filter((p) => p.imp).length;
  audio.reveal(imp || neutral);
  const title = h('h1', {}, def ? roleName(def) : imp ? t('imp') : t('crewmate'));
  if (def) title.style.color = def.color;
  const love = me.love === null ? null : view.players.find((p) => p.id === me.love);
  const el = stage(`reveal ${imp ? 'imp' : neutral ? 'neutral' : 'crew'}`,
    h('p', { class: 'small-line' }, t('youAre')),
    def ? h('div', { class: 'role-mark', 'aria-hidden': 'true' }, def.icon) : null,
    title,
    def ? h('p', { class: 'team' }, t(TEAM_KEY[def.team])) : null,
    h('p', {}, def ? def.about[lang()] : imp ? t('revealImp') : t('revealCrew')),
    love ? h('p', { class: 'love' }, `❤ ${t('loveWith', { p: love.name })}`) : null,
    line.row,
    imp && impCount > 1 ? h('p', { class: 'dim' }, t('amongYou', { n: impCount })) : null);
  return { el, dispose: () => { line.stop(); el.remove(); } };
}

export function meetingCine(view: View): Cine {
  const m = view.meeting!;
  const find = (id: number) => view.players.find((p) => p.id === id)!;
  const caller = find(m.caller);
  const members: { color: number; look?: number; name: string; mood: Mood; dead?: boolean }[] = [{ color: caller.color, look: caller.look, name: caller.name, mood: m.reason === 'body' ? 'shock' : 'angry' }];
  if (m.reason === 'body' && m.bodyId !== null) members.push({ color: find(m.bodyId).color, look: find(m.bodyId).look, name: find(m.bodyId).name, mood: 'dead', dead: true });
  const line = lineup(members, 96);
  if (m.reason === 'body') audio.report(); else audio.button();
  const el = stage(`alert ${m.reason}`,
    h('div', { class: 'hazard' }),
    h('h1', {}, m.reason === 'body' ? t('bodyReported') : t('emergencyMeeting')),
    line.row,
    h('div', { class: 'hazard' }));
  return { el, dispose: () => { line.stop(); el.remove(); } };
}

type Dressed = { color: number; look?: number };

/** How you went. Without a killer in sight, only the fall and a line about it. */
export function deathCine(killer: Dressed | null, victim: Dressed, caption = ''): Cine {
  const canvas = h('canvas');
  const el = stage('death', canvas, caption ? h('p', { class: 'death-note' }, caption) : null);
  let raf = 0;
  const start = performance.now();
  const draw = () => {
    const k = (performance.now() - start) / 1000;
    const w = (canvas.width = el.clientWidth || innerWidth), hh = (canvas.height = el.clientHeight || innerHeight);
    const c = canvas.getContext('2d')!;
    const s = Math.min(w / 360, hh / 200);
    c.translate(w / 2, hh / 2 + 70 * s);
    const jitter = k > 0.45 && k < 1.2 && prefs.shake ? () => (Math.random() - 0.5) * 5 * s : () => 0;
    if (killer) {
      c.save(); c.translate(-80 * s - Math.max(0, 0.45 - k) * 300 * s, 0); c.scale(s * 2, s * 2);
      drawChar(c, { color: killer.color, outfit: killer.look, t: k, facing: 1, mood: 'angry' }); c.restore();
    }
    c.save(); c.translate((killer ? 80 * s : 0) + jitter(), jitter());
    if (k > 1.2) { const f = Math.min(1, (k - 1.2) * 3); c.rotate(f * 1.35); c.translate(0, f * 14 * s); }
    c.scale(s * 2, s * 2);
    drawChar(c, { color: victim.color, outfit: victim.look, t: k, facing: -1, mood: k < 0.45 ? 'shock' : 'dead' }); c.restore();
    if (killer && k > 0.45 && k < 1.2) {
      for (let n = 0; n < 3; n++) {
        c.strokeStyle = n === 1 ? '#fff' : '#8fe8ff'; c.lineWidth = (n === 1 ? 2 : 4) * s;
        c.beginPath(); c.moveTo(-52 * s, -48 * s);
        for (let i = 1; i < 8; i++) c.lineTo((-52 + i * 16) * s, -48 * s + (Math.random() - 0.5) * 36 * s);
        c.lineTo(70 * s, -60 * s); c.stroke();
      }
    }
    if (k < 2.2) raf = requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
  window.setTimeout(() => audio.kill(), 420);
  const timer = window.setTimeout(() => el.remove(), caption ? 2900 : 2300);
  if (caption) el.style.animationDuration = '2.9s';
  return { el, dispose: () => { cancelAnimationFrame(raf); clearTimeout(timer); el.remove(); } };
}

export function ejectCine(view: View, info: EjectInfo): Cine {
  const p = info.id === null ? null : view.players.find((q) => q.id === info.id)!;
  const canvas = h('canvas');
  const line = h('h2');
  const sub = h('p');
  const el = stage('eject', canvas, h('div', { class: 'eject-text' }, line, sub));
  const text = !p ? t(info.tie ? 'tieEject' : 'noEject')
    : info.role === null ? t('wasEjected', { p: p.name })
    : t(info.role === 'imp' ? 'wasImp' : 'wasNot', { p: p.name });
  const left = info.remaining === null ? '' : info.remaining === 1 ? t('remain1') : info.remaining === 0 ? t('remain0') : t('remain', { n: info.remaining });
  const rest = info.perk ? `${t('ejectedRole', { r: roleName(roleDef(info.perk)) })}. ${left}` : left;
  const stars = Array.from({ length: 140 }, () => [Math.random(), Math.random(), 0.2 + Math.random()]);
  const start = performance.now();
  let raf = 0, typed = 0;
  if (p) audio.airlock();
  const draw = () => {
    const k = (performance.now() - start) / 1000;
    const dpr = Math.min(1.5, devicePixelRatio || 1);
    const w = el.clientWidth || innerWidth, hh = el.clientHeight || innerHeight;
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(hh * dpr); }
    const c = canvas.getContext('2d')!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = '#050917'; c.fillRect(0, 0, w, hh);
    for (const [x, y, z] of stars) {
      c.globalAlpha = 0.3 + z * 0.5;
      c.fillStyle = '#dbe7ff';
      c.fillRect((((x * w - k * 40 * z) % w) + w) % w, y * hh, z * 2.2, z * 2.2);
    }
    c.globalAlpha = 1;
    const s = Math.min(w, hh * 1.6) / 420;
    // station hull with an open airlock on the left
    const hull = Math.min(w * 0.16, 130);
    const open = Math.min(1, k * 2.2);
    c.fillStyle = '#2b3350'; c.fillRect(0, 0, hull, hh);
    c.fillStyle = '#454f78'; c.fillRect(hull - 14, 0, 14, hh);
    const gap = 130 * s;
    c.fillStyle = '#0a0f20'; c.fillRect(0, hh * 0.45 - gap / 2, hull, gap);
    c.fillStyle = '#ffb000';
    c.fillRect(0, hh * 0.45 - gap / 2 * open - 14, hull, 14);
    c.fillRect(0, hh * 0.45 + gap / 2 * open, hull, 14);
    c.fillStyle = '#8b96ba';
    c.fillRect(hull - 26, hh * 0.45 - gap / 2, 20, (gap / 2) * (1 - open));
    c.fillRect(hull - 26, hh * 0.45 + (gap / 2) * open, 20, (gap / 2) * (1 - open));
    if (p && k > 0.35) {
      const f = (k - 0.35) / 4.6;
      const x = hull * 0.4 + f * (w + 100 - hull * 0.4);
      const y = hh * 0.45 + Math.sin(f * 5) * 16 * s - f * 30;
      c.save(); c.translate(x, y); c.rotate(f * 9); c.scale(s * 1.8 * (1 - f * 0.25), s * 1.8 * (1 - f * 0.25)); c.translate(0, 35);
      drawChar(c, { color: p.color, outfit: p.look, t: k, shadow: false, mood: k < 1.6 ? 'shock' : 'closed' });
      c.restore();
      for (let i = 0; i < 26; i++) {
        const q = (k * 1.4 + i / 26) % 1;
        if (k > 2.2) break;
        c.fillStyle = `rgba(220,235,255,${(1 - q) * 0.6})`;
        c.fillRect(hull + q * w * 0.5, hh * 0.45 + Math.sin(i * 12.9) * gap * 0.45 * (1 + q), 16 * (1 - q), 2);
      }
    }
    const want = Math.min(text.length, Math.max(0, Math.floor((k - 1.3) * 30)));
    if (want !== typed) { typed = want; line.textContent = text.slice(0, want); if (want % 2) audio.tick(); }
    if (k > 2.8) sub.textContent = rest;
    raf = requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
  return { el, dispose: () => { cancelAnimationFrame(raf); el.remove(); } };
}

export function endCine(view: View, opts: { again: (() => void) | null; againLabel: string; quit: () => void }): Cine {
  const over = view.over!;
  const won = over.winners.includes(view.you.id);
  const team = view.players.filter((p) => over.winners.includes(p.id));
  const losers = view.players.filter((p) => !over.winners.includes(p.id));
  const figure = (mood: Mood) => (p: View['players'][number]) => ({ color: p.color, look: p.look, name: p.name, mood, you: p.id === view.you.id, role: over.perks[p.id] });
  const line = lineup(team.map(figure('happy')), team.length > 10 ? 44 : team.length > 6 ? 56 : 76);
  const other = lineup(losers.map(figure('shock')), 36);
  audio.stinger(won);
  const confetti = h('div', { class: 'confetti', 'aria-hidden': 'true' });
  if (won && prefs.shake) {
    for (let i = 0; i < 70; i++) {
      const bit = h('i');
      bit.style.cssText = `left:${Math.random() * 100}%;background:${COLORS[i % 8].hex};animation-delay:${Math.random() * 2.5}s;animation-duration:${2.6 + Math.random() * 2}s`;
      confetti.appendChild(bit);
    }
  }
  const headline = view.hide ? t(over.winner === 'crew' ? 'hidersWin' : 'seekerWins')
    : t(over.winner === 'crew' ? 'crewWins' : over.winner === 'imp' ? 'impWins' : `win_${over.winner}` as 'win_jester');
  const stat = (label: string, value: number) => h('div', {}, h('b', {}, String(value)), h('span', {}, label));
  const el = stage(`end ${over.winner} ${won ? 'won' : 'lost'}`,
    confetti,
    h('div', { class: 'end-scroll' },
      h('h1', {}, won ? t('victory') : t('defeat')),
      h('h3', {}, headline),
      h('p', {}, t(`why_${over.why}` as 'why_tasks')),
      line.row,
      losers.length ? h('div', { class: 'versus' }, h('span', { class: 'dim' },
        view.hide ? t(over.winner === 'crew' ? 'roleSeeker' : 'roleHider') : t('theRest')), other.row) : null,
      h('div', { class: 'stats' }, ...(view.hide
        ? [stat(t('sum_caught'), view.stats.kills), stat(t('sum_survivors'), view.players.filter((p) => p.alive && !p.left && over.roles[p.id] === 'crew').length), stat(t('sum_tasks'), view.stats.tasksDone)]
        : [stat(t('sum_kills'), view.stats.kills), stat(t('sum_meetings'), view.stats.meetings), stat(t('sum_tasks'), view.stats.tasksDone)])),
      h('div', { class: 'row end-actions' },
        opts.again ? button(opts.againLabel, opts.again, 'key primary') : h('p', { class: 'dim' }, t('waitAgain')),
        button(t('quit'), opts.quit, 'key'))));
  return { el, dispose: () => { line.stop(); other.stop(); el.remove(); } };
}
