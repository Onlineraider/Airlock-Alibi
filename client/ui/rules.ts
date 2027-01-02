// The host's rule book: tabs of settings, ready-made sets and the role list.
// Shared between the singleplayer setup and the multiplayer lobby.
import { DEFAULT_SETTINGS, sanitizeSettings } from '../../shared/constants';
import { HIDE_PRESETS, ROLES, ROLE_PRESETS, isHideRole, maxCount, type RoleDef, type RoleId, type RoleRules, type Team } from '../../shared/roles';
import type { Settings } from '../../shared/types';
import { prefs } from '../prefs';
import { t, type Key } from '../i18n';
import { button, h, segmented, stepper } from './dom';

type Set = (p: Partial<Settings>) => void;

export const lang = () => (prefs.lang === 'de' ? 1 : 0);
export const roleName = (r: RoleDef) => (lang() ? r.de : r.en);
export const TEAM_KEY: Record<Team, Key> = { crew: 'team_crew', imp: 'team_imp', neutral: 'team_neutral', extra: 'team_extra', hider: 'team_hider', seeker: 'team_seeker' };

const sec = (v: number) => `${v}s`;
const times = (v: number) => `${v}×`;
const onOff = (): [boolean, string][] => [[true, t('on')], [false, t('off')]];

const same = (a: RoleRules, b: RoleRules) => ROLES.every((r) => String(a[r.id] ?? '') === String(b[r.id] ?? ''));

/** The same for hide and seek, which has roles of its own. */
export function hidePresetField(s: Settings, set: Set) {
  const now = HIDE_PRESETS.find((p) => same(s.hideRoles ?? {}, p.roles))?.id ?? 'custom';
  const options: [string, string][] = HIDE_PRESETS.map((p) => [p.id, lang() ? p.de : p.en]);
  if (now === 'custom') options.push(['custom', t('custom')]);
  return segmented<string>(t('rolesLabel'), options, now, (id) => {
    const p = HIDE_PRESETS.find((q) => q.id === id);
    if (p) set({ hideRoles: p.roles });
  });
}

/** Which ready-made role mix is switched on, if any. */
export function rolePresetOf(s: Settings): string {
  return ROLE_PRESETS.find((p) => same(s.roles ?? {}, p.roles) && (!Object.keys(p.roles).length || p.neutrals === s.maxNeutrals))?.id ?? 'custom';
}

export function rolePresetField(s: Settings, set: Set) {
  const now = rolePresetOf(s);
  const options: [string, string][] = ROLE_PRESETS.map((p) => [p.id, lang() ? p.de : p.en]);
  if (now === 'custom') options.push(['custom', t('custom')]);
  return segmented<string>(t('rolesLabel'), options, now, (id) => {
    const p = ROLE_PRESETS.find((q) => q.id === id);
    if (p) set({ roles: p.roles, maxNeutrals: p.neutrals });
  });
}

/** The roles that are switched on, as one line of text. */
export function activeRoles(s: Settings): string {
  const rules = (s.mode === 'hide' ? s.hideRoles : s.roles) ?? {};
  const names = ROLES.filter((r) => rules[r.id]).map((r) => `${roleName(r)}${rules[r.id]![0] > 1 ? ` ×${rules[r.id]![0]}` : ''}`);
  return names.length ? names.join(', ') : t('off');
}

/** Everything a guest should know before the match. */
export function rulesSummary(s: Settings): [string, string | number][] {
  const view: [string, string] = [t('sightMode'), t(s.view === '3d' ? 'sight3d' : 'sight2d')];
  const tasks = s.commonTasks + s.longTasks + s.shortTasks;
  if (s.mode === 'hide') {
    return [[t('gameMode'), t('modeHide')], view, [t('difficulty'), t(s.difficulty)], [t('hideTime'), sec(s.hideTime)], [t('headStart'), sec(s.headStart)],
      [t('seekerSpeed'), times(s.seekerSpeed)], [t('hideVents'), s.hideVents], [t('tasks'), tasks], [t('rolesLabel'), activeRoles(s)]];
  }
  return [[t('gameMode'), t('modeClassic')], view, [t('impostors'), s.impostors], [t('difficulty'), t(s.difficulty)], [t('killcd'), sec(s.killCooldown)],
    [t('tasks'), tasks], [t('discuss'), sec(s.discussionTime)], [t('votetime'), sec(s.votingTime)], [t('confirm'), t(s.confirmEjects ? 'on' : 'off')], [t('rolesLabel'), activeRoles(s)]];
}

/** Rule fields only: who plays, where and in which mode stays as it is. */
const RULE_KEYS = [
  'playerSpeed', 'crewVision', 'impVision', 'killCooldown', 'killDistance', 'commonTasks', 'longTasks', 'shortTasks', 'taskBar', 'visualTasks',
  'discussionTime', 'votingTime', 'anonymousVotes', 'emergencyMeetings', 'emergencyCooldown', 'confirmEjects', 'sabotage', 'vents', 'matchLimit',
  'abilityCooldown', 'hideTime', 'hideVents', 'hideVentTime', 'headStart', 'finalHunt', 'seekerSpeed', 'finalSpeed', 'catchCooldown', 'pingEvery', 'dangerMeter', 'taskCut', 'hideRoles',
] as const;

const standard = () => Object.fromEntries(RULE_KEYS.map((k) => [k, DEFAULT_SETTINGS[k]])) as Partial<Settings>;
const preset = (id: string) => ROLE_PRESETS.find((p) => p.id === id)!;

const PRESETS: { id: Key; rules: () => Partial<Settings> }[] = [
  { id: 'preset_standard', rules: standard },
  { id: 'preset_relaxed', rules: () => ({ ...standard(), killCooldown: 45, shortTasks: 2, longTasks: 1, discussionTime: 30, votingTime: 150, emergencyMeetings: 2, seekerSpeed: 0.9, hideVents: 4 }) },
  { id: 'preset_hardcore', rules: () => ({ ...standard(), confirmEjects: false, anonymousVotes: true, taskBar: 'meetings', visualTasks: false, killCooldown: 20, killDistance: 'short', crewVision: 0.75, impVision: 1.25, discussionTime: 10, votingTime: 45, dangerMeter: false, seekerSpeed: 1.15, hideVents: 1, pingEvery: 6 }) },
  { id: 'preset_chaos', rules: () => ({ ...standard(), killCooldown: 15, killDistance: 'long', playerSpeed: 1.25, emergencyMeetings: 2, abilityCooldown: 0.5, hideVents: 4, roles: preset('chaos').roles, maxNeutrals: preset('chaos').neutrals, hideRoles: HIDE_PRESETS.find((p) => p.id === 'chaos')!.roles }) },
  { id: 'preset_big', rules: () => ({ ...standard(), maxPlayers: 15, botCount: 14, impostors: 3, killCooldown: 25 }) },
];

export interface RulesHost {
  settings: Settings;
  set: Set;
  /** multiplayer lobbies have a size, singleplayer picks a number of bots */
  online: boolean;
  open: (title: string, ...children: Node[]) => void;
}

export function openRules({ settings, set, online, open }: RulesHost) {
  let cur = { ...settings };
  let tab: Key = 'tab_general';
  const box = h('div', { class: 'rules' });
  const change = (p: Partial<Settings>) => {
    cur = sanitizeSettings(p, cur);
    set(p);
  };
  /** for choices that change what else is shown */
  const redraw = (p: Partial<Settings>) => { change(p); paint(); };

  const step = (label: Key, key: keyof Settings, min: number, max: number, by: number, format: (v: number) => string = String) =>
    stepper(t(label), cur[key] as number, min, max, by, (v) => change({ [key]: v } as Partial<Settings>), format);
  const flag = (label: Key, key: keyof Settings) =>
    segmented<boolean>(t(label), onOff(), cur[key] as boolean, (v) => change({ [key]: v } as Partial<Settings>));
  const hint = (key: Key) => h('p', { class: 'dim hint' }, t(key));

  const general = () => {
    const hide = cur.mode === 'hide';
    return [
      h('div', { class: 'field' }, h('span', {}, t('presets')),
        h('div', { class: 'seg' }, ...PRESETS.map((p) => button(t(p.id), () => redraw(p.rules()), 'chip')))),
      online ? step('maxPlayers', 'maxPlayers', 4, 15, 1) : null,
      online ? flag('replaceLeavers', 'botsReplaceLeavers') : null,
      step('speed', 'playerSpeed', 0.5, 2, 0.25, times),
      step(hide ? 'visionHider' : 'visionCrew', 'crewVision', 0.5, 2, 0.25, times),
      step(hide ? 'visionSeeker' : 'visionImp', 'impVision', 0.5, 2, 0.25, times),
      hide ? null : step('limit', 'matchLimit', 0, 30, 5, (v) => (v ? `${v} min` : t('off'))),
    ];
  };
  const tasks = () => [
    step('commonTasks', 'commonTasks', 0, 2, 1),
    step('longTasks', 'longTasks', 0, 3, 1),
    step('shortTasks', 'shortTasks', 0, 6, 1),
    cur.mode === 'hide'
      ? step('taskCut', 'taskCut', 0, 2, 0.25, (v) => (v ? times(v) : t('off')))
      : segmented<Settings['taskBar']>(t('taskBar'), [['always', t('barAlways')], ['meetings', t('barMeetings')], ['never', t('barNever')]], cur.taskBar, (v) => change({ taskBar: v })),
    cur.mode === 'hide' ? null : flag('visualTasks', 'visualTasks'),
  ];
  const saboteurs = () => [
    step('impostors', 'impostors', 1, 3, 1),
    hint('impHint'),
    step('killcd', 'killCooldown', 10, 60, 5, sec),
    segmented<Settings['killDistance']>(t('killDistance'), [['short', t('dist_short')], ['medium', t('dist_medium')], ['long', t('dist_long')]], cur.killDistance, (v) => change({ killDistance: v })),
    flag('impVents', 'vents'),
    flag('sabotage', 'sabotage'),
  ];
  const meetings = () => [
    step('discuss', 'discussionTime', 0, 120, 5, sec),
    step('votetime', 'votingTime', 15, 300, 15, sec),
    step('meetings', 'emergencyMeetings', 0, 9, 1),
    step('meetcd', 'emergencyCooldown', 0, 60, 5, sec),
    flag('confirm', 'confirmEjects'),
    flag('anonymous', 'anonymousVotes'),
  ];
  const seeker = () => [
    step('hideTime', 'hideTime', 90, 420, 10, sec),
    step('headStart', 'headStart', 5, 30, 1, sec),
    step('finalHuntLen', 'finalHunt', 15, 90, 5, sec),
    step('seekerSpeed', 'seekerSpeed', 0.75, 1.5, 0.05, times),
    step('finalSpeed', 'finalSpeed', 1, 1.6, 0.02, times),
    step('catchCooldown', 'catchCooldown', 0, 20, 1, (v) => (v ? sec(v) : t('auto'))),
    step('pingEvery', 'pingEvery', 0, 20, 1, (v) => (v ? sec(v) : t('off'))),
    flag('dangerMeter', 'dangerMeter'),
    step('hideVents', 'hideVents', 0, 8, 1),
    step('hideVentTime', 'hideVentTime', 3, 20, 1, sec),
  ];

  const roleCard = (r: RoleDef) => {
    const max = maxCount(r);
    const key = isHideRole(r) ? 'hideRoles' : 'roles';
    const [count, chance] = cur[key][r.id] ?? [0, 100];
    const put = (n: number, c: number) => {
      const roles = { ...cur[key] };
      if (n) roles[r.id] = [n, c];
      else delete roles[r.id as RoleId];
      change({ [key]: roles });
    };
    const card = h('div', { class: `role-card${count ? ' on' : ''}` },
      h('i', { class: 'role-icon', 'aria-hidden': 'true' }, r.icon),
      h('div', { class: 'role-text' }, h('b', {}, roleName(r)), h('small', {}, r.about[lang()])),
      h('div', { class: 'role-dials' },
        stepper(t('roleCount'), count, 0, max, 1, (v) => { put(v, cur[key][r.id]?.[1] ?? 100); card.classList.toggle('on', v > 0); }),
        stepper(t('roleChance'), chance, 10, 100, 10, (v) => { const n = cur[key][r.id]?.[0]; if (n) put(n, v); }, (v) => `${v}%`)));
    card.style.setProperty('--c', r.color);
    return card;
  };
  const roles = () => [
    rolePresetField(cur, redraw),
    step('maxNeutrals', 'maxNeutrals', 0, 3, 1),
    step('abilityCooldown', 'abilityCooldown', 0.5, 2, 0.25, times),
    ...(['crew', 'imp', 'neutral', 'extra'] as Team[]).map((team) => h('section', {},
      h('h3', {}, t(TEAM_KEY[team])),
      h('div', { class: 'role-list' }, ...ROLES.filter((r) => r.team === team).map(roleCard)))),
  ];
  const hideRoles = () => [
    hidePresetField(cur, redraw),
    step('abilityCooldown', 'abilityCooldown', 0.5, 2, 0.25, times),
    ...(['hider', 'seeker'] as Team[]).map((team) => h('section', {},
      h('h3', {}, t(TEAM_KEY[team])),
      hint(team === 'seeker' ? 'seekerRoleHint' : 'hiderRoleHint'),
      h('div', { class: 'role-list' }, ...ROLES.filter((r) => r.team === team).map(roleCard)))),
  ];

  const paint = () => {
    const tabs: [Key, () => (Node | null)[]][] = cur.mode === 'hide'
      ? [['tab_general', general], ['tab_seeker', seeker], ['tab_roles', hideRoles], ['tab_tasks', tasks]]
      : [['tab_general', general], ['tab_roles', roles], ['tab_impostors', saboteurs], ['tab_tasks', tasks], ['tab_meetings', meetings]];
    const now = tabs.find(([id]) => id === tab) ?? tabs[0];
    box.replaceChildren(
      h('div', { class: 'seg tabs', role: 'tablist' }, ...tabs.map(([id]) =>
        button(t(id), () => { tab = id; paint(); box.parentElement!.scrollTop = 0; }, `chip${id === now[0] ? ' on' : ''}`, { role: 'tab', 'aria-selected': String(id === now[0]) }))),
      h('div', { class: `rules-page ${now[0]}` }, ...now[1]().filter((n): n is Node => !!n)));
  };
  paint();
  open(t('allRules'), box);
}
