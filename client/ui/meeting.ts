// The meeting screen: player cards, chat with quick phrases, voting and results.
import type { PlayerView, View } from '../../shared/types';
import { COLORS } from '../../shared/constants';
import { ROOMS, roomName } from '../../shared/map';
import { locative } from '../../shared/bots/dialogue';
import { audio } from '../audio';
import { prefs } from '../prefs';
import { t, type Key } from '../i18n';
import { paintPortrait, type Mood } from '../render/chars';
import { TAGS } from '../render/renderer';
import { button, h } from './dom';

interface Card { el: HTMLElement; face: HTMLCanvasElement; vote: HTMLElement; votes: HTMLElement; badge: HTMLElement; tag: HTMLElement; talk: number; accused: number; lastMood: string; }

/** People this player has silenced; lasts until they leave the lobby. */
const muted = new Set<number>();
export const clearMutes = () => muted.clear();

export class MeetingUI {
  readonly el: HTMLElement;
  private cards = new Map<number, Card>();
  private title: HTMLElement;
  private phaseLabel: HTMLElement;
  private timer: HTMLElement;
  private timerBar: HTMLElement;
  private log: HTMLElement;
  private input: HTMLInputElement;
  private picker: HTMLElement;
  private skip: HTMLButtonElement;
  private skipVotes: HTMLElement;
  private seenChat = new Set<number>();
  private picked: number | null = null;
  private phase = '';
  private lastSecond = -1;
  private anim = 0;
  private view: View;
  private voters = new Set<number>();

  constructor(view: View, private send: (a: { t: 'chat'; text: string } | { t: 'vote'; target: number }) => void) {
    this.view = view;
    const m = view.meeting!;
    this.title = h('h2');
    this.phaseLabel = h('span', { class: 'phase' });
    this.timer = h('span', { class: 'secs' });
    this.timerBar = h('i');
    this.log = h('div', { class: 'chat-log', role: 'log', 'aria-live': 'polite' });
    this.input = h('input', { type: 'text', maxLength: 140, placeholder: t('typeHere'), autocomplete: 'off', enterKeyHint: 'send' });
    this.picker = h('div', { class: 'picker', hidden: true });
    this.skip = button(t('skipVote'), () => this.pick(-1), 'key skip');
    this.skipVotes = h('div', { class: 'chips' });
    // a full station has 15 seats: smaller cards then
    const grid = h('div', { class: `cards${view.players.filter((p) => !p.left).length > 10 ? ' many' : ''}` });

    for (const p of view.players) {
      if (p.left) continue;
      const face = h('canvas', { class: 'face' });
      face.dataset.size = '46';
      const votes = h('div', { class: 'chips' });
      const vote = h('div', { class: 'confirm', hidden: true });
      const badge = h('span', { class: 'badge' });
      const tag = h('i', { class: 'tag', 'aria-hidden': 'true' });
      const you = p.id === view.you.id;
      const el = h('div', {
        class: `card${p.alive ? '' : ' dead'}${you ? ' you' : ''}${p.imp ? ' imp' : ''}`,
        role: 'button', tabIndex: 0,
        onclick: () => this.pick(p.id),
        onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') this.pick(p.id); },
      }, face,
        h('div', { class: 'who' },
          h('b', {}, tag, p.name),
          h('small', {}, [you ? t('you') : p.isBot ? t('bot') : t('human'), !p.alive ? t('dead') : '', m.caller === p.id ? '📣' : ''].filter(Boolean).join(' '))),
        badge, votes, vote);
      if (!you && !p.isBot) el.appendChild(this.muteButton(p));
      el.style.setProperty('--c', COLORS[p.color].hex);
      grid.appendChild(el);
      this.cards.set(p.id, { el, face, vote, votes, badge, tag, talk: 0, accused: 0, lastMood: '' });
    }

    const quick = h('div', { class: 'quick' });
    const q = (label: Key, fn: () => void) => quick.appendChild(button(t(label), fn, 'chip'));
    const living = () => this.view.players.filter((p) => p.alive && !p.left && p.id !== this.view.you.id);
    const players = (title: string, make: (p: PlayerView) => string) =>
      this.openPicker(title, living().map((p) => ({ label: p.name, color: COLORS[p.color].hex, run: () => this.say(make(p)) })));
    q('quick_where', () => this.say(t('quick_where')));
    q('quick_iwas', () => this.openPicker(t('quick_iwas'), ROOMS.map((r) => ({ label: roomName(r.id, prefs.lang), run: () => this.say(t('q_iwas', { in: locative(r.id, prefs.lang) })) }))));
    q('quick_sus', () => players(t('quick_sus'), (p) => t('q_sus', { p: p.name })));
    q('quick_saw', () => this.openPicker(t('quick_saw'), living().flatMap((p) => ([
      { label: t('sawVentShort', { p: p.name }), color: COLORS[p.color].hex, run: () => this.say(t('q_vent', { p: p.name })) },
      { label: t('sawKillShort', { p: p.name }), color: COLORS[p.color].hex, run: () => this.say(t('q_kill', { p: p.name })) },
      { label: t('wasWithMe', { p: p.name }), color: COLORS[p.color].hex, run: () => this.say(t('q_vouch', { p: p.name })) },
      { label: t('askPlayer', { p: p.name }), color: COLORS[p.color].hex, run: () => this.say(t('q_ask', { p: p.name })) },
    ]))));
    q('quick_notme', () => this.say(t('quick_notme')));
    q('quick_skip', () => this.say(t('quick_skip')));

    const form = h('form', { class: 'chat-form', onsubmit: (e: Event) => { e.preventDefault(); this.say(this.input.value); this.input.value = ''; } },
      this.input, h('button', { class: 'key small', type: 'submit' }, t('send')));

    // somebody stuffed a sock in your suit radio
    if (view.you.gagged && view.you.alive) {
      this.input.disabled = true;
      this.input.placeholder = '🤐';
      quick.hidden = true;
      form.querySelector('button')!.disabled = true;
      this.log.appendChild(h('p', { class: 'gag-note' }, t('gaggedNote')));
    }

    this.el = h('div', { class: `meeting${view.you.alive ? '' : ' ghost'}` },
      h('header', {}, this.title, h('div', { class: 'clock' }, this.phaseLabel, this.timer, h('div', { class: 'timebar' }, this.timerBar))),
      h('div', { class: 'body' },
        h('section', { class: 'vote-side' }, grid, h('div', { class: 'skip-row' }, this.skip, this.skipVotes)),
        h('section', { class: 'chat-side' }, this.log, this.picker, quick, form)));

    const name = (id: number) => view.players.find((p) => p.id === id)?.name ?? '?';
    this.title.textContent = m.reason === 'body'
      ? `${t('foundBy', { a: name(m.caller), b: name(m.bodyId ?? -1) })} (${roomName(m.bodyRoom, prefs.lang)})`
      : t('calledBy', { a: name(m.caller) });
    this.update(view);
    this.animate();
  }

  /** Strangers can be silenced: their messages disappear for you only. */
  private muteButton(p: PlayerView): HTMLButtonElement {
    const label = () => t(muted.has(p.id) ? 'unmute' : 'mute', { p: p.name });
    const b = h('button', { type: 'button', class: 'mute', 'aria-label': label(), title: label(), 'aria-pressed': String(muted.has(p.id)) }, muted.has(p.id) ? '🔇' : '🔊');
    b.onkeydown = (e) => e.stopPropagation();
    b.onclick = (e) => {
      e.stopPropagation();
      if (muted.has(p.id)) muted.delete(p.id);
      else muted.add(p.id);
      b.textContent = muted.has(p.id) ? '🔇' : '🔊';
      b.title = label();
      b.setAttribute('aria-label', label());
      b.setAttribute('aria-pressed', String(muted.has(p.id)));
      for (const row of this.log.querySelectorAll<HTMLElement>(`[data-from="${p.id}"]`)) row.hidden = muted.has(p.id);
    };
    return b;
  }

  private openPicker(title: string, items: { label: string; color?: string; run: () => void }[]) {
    this.picker.replaceChildren(
      h('div', { class: 'picker-head' }, h('b', {}, title), button('✕', () => (this.picker.hidden = true), 'chip', { 'aria-label': t('close') })),
      h('div', { class: 'picker-items' }, ...items.map((it) => {
        const b = button(it.label, () => { this.picker.hidden = true; it.run(); }, 'chip');
        if (it.color) b.style.setProperty('--c', it.color);
        return b;
      })));
    this.picker.hidden = false;
  }

  private say(text: string) {
    if (text.trim()) this.send({ t: 'chat', text: text.trim() });
  }

  private canVote() {
    return this.view.phase === 'vote' && this.view.you.alive && !(this.view.you.id in this.view.meeting!.votes);
  }

  private pick(target: number) {
    if (!this.canVote()) return;
    if (target >= 0 && !this.view.players.find((p) => p.id === target)?.alive) return;
    if (this.picked === target) return;
    this.picked = target;
    audio.click();
    for (const [id, c] of this.cards) {
      c.vote.hidden = id !== target;
      c.el.classList.toggle('picked', id === target);
      if (id === target) {
        c.vote.replaceChildren(
          button('✓', () => this.cast(target), 'key ok', { 'aria-label': t('voteFor'), onpointerdown: (e: Event) => e.stopPropagation() }),
          button('✕', () => this.unpick(), 'key no', { 'aria-label': t('close') }));
        c.vote.onclick = (e) => e.stopPropagation();
      }
    }
    this.skip.classList.toggle('armed', target === -1);
    this.skip.textContent = target === -1 ? `✓ ${t('skipVote')}?` : t('skipVote');
    if (target === -1) this.skip.onclick = () => { if (this.picked === -1) this.cast(-1); };
  }

  private unpick() {
    this.picked = null;
    for (const c of this.cards.values()) { c.vote.hidden = true; c.el.classList.remove('picked'); }
    this.skip.classList.remove('armed');
    this.skip.textContent = t('skipVote');
  }

  private cast(target: number) {
    this.send({ t: 'vote', target });
    audio.voteCast();
    this.unpick();
  }

  update(view: View) {
    this.view = view;
    const m = view.meeting;
    if (!m) return;
    if (view.phase !== this.phase) {
      this.phase = view.phase;
      this.el.dataset.phase = view.phase;
      this.phaseLabel.textContent = view.phase === 'discuss' ? t('discussion') : view.phase === 'vote' ? t('voting') : t('results');
      this.unpick();
      if (view.phase === 'result') this.showResult();
    }
    const secs = Math.ceil(view.phaseTime);
    if (secs !== this.lastSecond) {
      this.lastSecond = secs;
      this.timer.textContent = `${secs}s`;
      if (view.phase === 'vote' && secs <= 8 && secs > 0) audio.tick(secs <= 3);
    }
    this.skip.disabled = !this.canVote();
    for (const [id, c] of this.cards) {
      const voted = id in m.votes;
      if (voted && !this.voters.has(id) && view.phase === 'vote') { this.voters.add(id); audio.voteCast(); }
      c.badge.textContent = voted && view.phase !== 'result' ? t('voted') : '';
      const p = view.players.find((q) => q.id === id);
      c.el.classList.toggle('dead', !p?.alive);
      const [mark, color] = p?.tag ? TAGS[p.tag] : ['', ''];
      if (c.tag.textContent !== mark) { c.tag.textContent = mark; c.tag.style.color = color; }
    }
    for (const msg of m.chat) {
      if (this.seenChat.has(msg.id)) continue;
      this.seenChat.add(msg.id);
      const p = view.players.find((q) => q.id === msg.from);
      if (!p) continue;
      const stick = this.log.scrollHeight - this.log.scrollTop - this.log.clientHeight < 80;
      const face = h('canvas', { class: 'face' });
      face.dataset.size = '28';
      const row = h('div', { class: `msg${msg.ghost ? ' ghost' : ''}${p.id === view.you.id ? ' mine' : ''}` }, face, h('div', {}, h('b', {}, p.name), h('span', {}, msg.text)));
      row.style.setProperty('--c', COLORS[p.color].hex);
      row.dataset.from = String(msg.from);
      const silenced = muted.has(msg.from);
      row.hidden = silenced;
      this.log.appendChild(row);
      paintPortrait(face, p.color, 'idle', 0, msg.ghost, p.look);
      if (stick) this.log.scrollTop = this.log.scrollHeight;
      if (silenced) continue;
      const card = this.cards.get(msg.from);
      if (card) card.talk = performance.now() + 1400;
      // cards of mentioned players look uneasy for a moment
      const low = msg.text.toLowerCase();
      for (const other of view.players) {
        if (other.id !== msg.from && low.includes(other.name.toLowerCase())) {
          const oc = this.cards.get(other.id);
          if (oc) oc.accused = performance.now() + 1800;
        }
      }
      if (p.id !== view.you.id) audio.babble(p.color, msg.text);
    }
  }

  private showResult() {
    const m = this.view.meeting!;
    let delay = 0;
    const drop = (target: number, title: string, color: string, extra = '') => {
      const chip = h('span', { class: `vchip${extra}`, title });
      chip.style.background = color;
      chip.style.animationDelay = `${(delay += 0.14)}s`;
      (target === -1 ? this.skipVotes : this.cards.get(target)?.votes)?.appendChild(chip);
      window.setTimeout(() => audio.blip(Math.floor(delay * 3) % 6), delay * 1000);
    };
    if (m.tally) {
      // secret ballot: only how many, never who
      for (const [target, n] of Object.entries(m.tally)) {
        for (let i = 0; i < n; i++) drop(Number(target), t('anonTally', { n }), '#aab3cc');
      }
    } else {
      for (const [voter, target] of Object.entries(m.votes)) {
        const p = this.view.players.find((q) => q.id === Number(voter));
        if (!p) continue;
        drop(target, p.name, COLORS[p.color].hex);
        if (m.heavy?.includes(p.id)) drop(target, `${p.name} (${t('double')})`, COLORS[p.color].hex, ' double');
      }
    }
    if (m.ejected !== null) this.cards.get(m.ejected)?.el.classList.add('out');
  }

  /** Faces react: talking bobs, being named looks shocked, others watch. */
  private animate = () => {
    const now = performance.now(), time = now / 1000;
    for (const [id, c] of this.cards) {
      const p = this.view.players.find((q) => q.id === id);
      if (!p) continue;
      const mood: Mood = !p.alive ? 'dead' : c.accused > now ? 'shock' : c.talk > now ? (Math.floor(time * 7) % 2 ? 'happy' : 'idle') : c.el.classList.contains('picked') ? 'sus' : 'idle';
      c.el.classList.toggle('talking', c.talk > now);
      const key = mood === 'idle' && p.alive ? `${mood}${Math.floor(time * 12)}` : mood;
      if (c.lastMood !== key) { c.lastMood = key; paintPortrait(c.face, p.color, mood, time, !p.alive, p.look); }
    }
    this.anim = window.setTimeout(this.animate, 90);
  };

  dispose() {
    clearTimeout(this.anim);
    this.el.remove();
  }
}
