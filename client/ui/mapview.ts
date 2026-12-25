// Station map overlay. Saboteurs trigger sabotage and door locks from here.
import type { SabotageKind, View } from '../../shared/types';
import { CORRIDORS, DOOR_ROOMS, FIX_STATIONS, ROOMS, TILE, WORLD_H, WORLD_W, GRID_W, GRID_H, roomName, station } from '../../shared/map';
import { prefs } from '../prefs';
import { t } from '../i18n';
import { button, h } from './dom';

export class MapView {
  readonly el: HTMLElement;
  private canvas: HTMLCanvasElement;
  private sabButtons = new Map<SabotageKind, HTMLButtonElement>();
  private doorButtons = new Map<string, HTMLButtonElement>();

  constructor(imp: boolean, actions: { close: () => void; sabotage: (k: SabotageKind) => void; doors: (room: string) => void }) {
    this.canvas = h('canvas', { width: 1008, height: 672 });
    const frame = h('div', { class: 'map-frame' }, this.canvas);
    const place = (el: HTMLElement, x: number, y: number) => { el.style.left = `${(x / GRID_W) * 100}%`; el.style.top = `${(y / GRID_H) * 100}%`; frame.appendChild(el); };
    if (imp) {
      const spots: [SabotageKind, string, number, number, string][] = [
        ['lights', t('lights'), 23.5, 46.5, '💡'], ['reactor', t('reactor'), 8, 31, '☢'], ['oxygen', t('oxygen'), 59, 31, 'O₂'], ['comms', t('comms'), 59.5, 50, '📡'],
      ];
      for (const [kind, label, x, y, icon] of spots) {
        const b = button(icon, () => actions.sabotage(kind), 'key sab', { 'aria-label': label, title: label });
        this.sabButtons.set(kind, b);
        place(b, x, y);
      }
      for (const id of DOOR_ROOMS) {
        const r = ROOMS.find((q) => q.id === id)!;
        const b = button('🔒', () => actions.doors(id), 'key door', { 'aria-label': `${t('doors')}: ${roomName(id, prefs.lang)}` });
        this.doorButtons.set(id, b);
        place(b, r.x + r.w - 1, r.y);
      }
    }
    this.el = h('div', { class: `overlay map-layer${imp ? ' imp' : ''}`, onclick: (e: Event) => { if (e.target === this.el) actions.close(); } },
      h('div', { class: 'map-box' },
        h('header', {}, h('h2', {}, imp ? t('sabotage') : t('mapBtn')), button('✕', actions.close, 'key small', { 'aria-label': t('close') })),
        frame));
  }

  update(view: View, x: number, y: number, time: number) {
    const c = this.canvas.getContext('2d')!;
    const s = this.canvas.width / WORLD_W;
    c.clearRect(0, 0, WORLD_W, WORLD_H);
    c.fillStyle = view.you.role === 'imp' ? '#5a2b45' : '#2a4a78';
    for (const r of [...CORRIDORS, ...ROOMS]) c.fillRect(r.x * TILE * s - 1, r.y * TILE * s - 1, r.w * TILE * s + 2, r.h * TILE * s + 2);
    c.fillStyle = '#eef3ff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '600 19px Oxanium, system-ui, sans-serif';
    for (const r of ROOMS) c.fillText(roomName(r.id, prefs.lang), (r.x + r.w / 2) * TILE * s, (r.y + r.h / 2) * TILE * s - (r.id === 'reactor' || r.id === 'oxygen' ? 50 : 0), r.w * TILE * s + 30);
    const mark = (mx: number, my: number, color: string, glyph: string) => {
      c.fillStyle = color; c.beginPath(); c.arc(mx * s, my * s - 4, 13 + Math.sin(time * 5) * 2, 0, 7); c.fill();
      c.fillStyle = '#10172b'; c.font = '800 18px Oxanium, system-ui'; c.fillText(glyph, mx * s, my * s - 3);
    };
    if (!view.commsDown) for (const task of view.you.tasks) if (!task.done) { const st = station(task.steps[task.step].station); mark(st.x, st.y, '#ffd45e', '!'); }
    for (const f of FIX_STATIONS) if (view.sabotage?.kind === f.kind) mark(f.x, f.y, '#ff5a6a', '⚠');
    c.fillStyle = '#fff'; c.strokeStyle = '#10172b'; c.lineWidth = 4;
    c.beginPath(); c.arc(x * s, y * s, 10, 0, 7); c.fill(); c.stroke();

    const critical = view.sabotage?.kind === 'reactor' || view.sabotage?.kind === 'oxygen';
    for (const [kind, b] of this.sabButtons) {
      b.disabled = !!view.sabotage || view.you.sabCd > 0;
      b.classList.toggle('active', view.sabotage?.kind === kind);
      b.dataset.cd = !view.sabotage && view.you.sabCd > 0 ? String(Math.ceil(view.you.sabCd)) : '';
    }
    for (const [room, b] of this.doorButtons) {
      b.disabled = view.you.doorCd > 0 || critical;
      b.classList.toggle('active', view.closedDoors.includes(room));
    }
  }
}
