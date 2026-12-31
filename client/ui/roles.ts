// The special-role parts of the match screen: the role card with its notes, the
// scientist's vitals and the doppelganger's picker.
import type { Intel, PlayerView, View } from '../../shared/types';
import { COLORS } from '../../shared/constants';
import { roleDef, type RoleDef } from '../../shared/roles';
import { t } from '../i18n';
import { lang, roleName, TEAM_KEY } from './rules';
import { button, h, portrait } from './dom';

export { lang };
export const roleAbout = (r: RoleDef) => r.about[lang()];
export const playerName = (v: View, id: number | null | undefined) => v.players.find((p) => p.id === id)?.name ?? '?';

/** A private finding in words. */
export function intelText(v: View, i: Intel): string {
  const p = playerName(v, i.p);
  switch (i.k) {
    case 'clue':
      return t('intel_clue', { shade: t(i.light ? 'shade_light' : 'shade_dark'), hat: t(i.hat ? 'hat_yes' : 'hat_no'), s: i.age ?? 0 });
    case 'snitch':
      return t(v.you.role === 'imp' ? 'intel_warned' : 'intel_snitch', { p });
    default:
      return t(`intel_${i.k}` as 'intel_blocked', { p });
  }
}

/** What the card says about your role right now, besides the description. */
function facts(v: View): string[] {
  const me = v.you, out: string[] = [];
  const def = me.perk ? roleDef(me.perk) : null;
  if (def?.charges) out.push(t('chargesLeft', { n: me.charges }));
  if ((me.perk === 'bounty' || me.perk === 'hangman') && me.mark !== null) out.push(t('targetIs', { p: playerName(v, me.mark) }));
  if (me.love !== null) out.push(`❤ ${t('loveWith', { p: playerName(v, me.love) })}`);
  return out;
}

export class RoleHud {
  readonly el: HTMLElement;
  private head: HTMLButtonElement;
  private body: HTMLElement;
  private vitals: HTMLElement;
  private open = false;
  private seen = 0;
  private sig = '';
  private vitalSig = '';
  /** Findings are put into words once, while the names in them are still right. */
  private words = new Map<string, string>();

  constructor() {
    this.head = button(h('span'), () => { this.open = !this.open; this.sig = ''; }, 'role-head', { 'aria-expanded': 'false' });
    this.body = h('div', { class: 'role-body', hidden: true });
    this.el = h('div', { class: 'role-hud', hidden: true }, this.head, this.body);
    this.vitals = h('div', { class: 'vitals', hidden: true, role: 'status' });
  }

  get panel() { return this.vitals; }

  note(v: View, i: Intel): string {
    const key = `${i.k}.${i.p}.${i.at}`;
    let text = this.words.get(key);
    if (text === undefined) this.words.set(key, (text = intelText(v, i)));
    return text;
  }

  update(v: View) {
    const me = v.you;
    const def = me.perk ? roleDef(me.perk) : null;
    const show = !v.hide && v.phase === 'play' && (!!def || me.love !== null || me.intel.length > 0);
    this.el.hidden = !show;
    if (show) {
      const info = facts(v);
      if (this.open) this.seen = me.intel.length;
      const sig = `${me.perk}|${this.open}|${info.join()}|${me.intel.length}|${this.seen}`;
      if (sig !== this.sig) {
        this.sig = sig;
        const fresh = Math.max(0, me.intel.length - this.seen);
        this.el.style.setProperty('--c', def?.color ?? '#ff8fd0');
        this.head.replaceChildren(
          h('i', { 'aria-hidden': 'true' }, def?.icon ?? (me.love !== null ? '❤' : '✉')),
          h('span', {}, def ? roleName(def) : me.love !== null ? roleName(roleDef('lovers')) : t('notes')),
          ...(fresh ? [h('em', {}, String(fresh))] : []));
        this.head.setAttribute('aria-expanded', String(this.open));
        this.body.hidden = !this.open;
        this.body.replaceChildren(
          ...(def ? [h('small', {}, t(TEAM_KEY[def.team])), h('p', {}, roleAbout(def))] : []),
          ...info.map((line) => h('p', { class: 'fact' }, line)),
          ...(me.intel.length ? [h('ul', {}, ...me.intel.slice(-5).reverse().map((i) => h('li', {}, this.note(v, i))))] : []));
      }
    }

    const readings = v.phase === 'play' ? me.vitals : null;
    const vitalSig = readings ? Object.values(readings).join() : '';
    if (vitalSig !== this.vitalSig) {
      this.vitalSig = vitalSig;
      this.vitals.hidden = !readings;
      if (readings) {
        this.vitals.replaceChildren(h('b', {}, t('vitals')), h('ul', {}, ...v.players.filter((p) => !p.left).map((p) => {
          const li = h('li', { class: readings[p.id] ? '' : 'gone' }, h('i', { 'aria-hidden': 'true' }, readings[p.id] ? '♥' : '✕'), p.name);
          li.style.setProperty('--c', COLORS[p.color].hex);
          return li;
        })));
      }
    }
  }
}

/** Who the doppelganger wants to look like. */
export function disguisePicker(v: View, pick: (id: number) => void, close: () => void): HTMLElement {
  const choice = (p: PlayerView) => {
    const b = button(h('span', {}, portrait(p.color, 44, 'idle', false, p.look), h('b', {}, p.name)), () => pick(p.id), 'morph');
    b.style.setProperty('--c', COLORS[p.color].hex);
    return b;
  };
  return h('div', { class: 'morph-box', role: 'dialog', 'aria-label': t('pickDisguise') },
    h('header', {}, h('b', {}, t('pickDisguise')), button('✕', close, 'chip', { 'aria-label': t('close') })),
    h('div', {}, ...v.players.filter((p) => p.id !== v.you.id && !p.left && p.alive).map(choice)));
}
