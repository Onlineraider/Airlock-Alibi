import { audio } from '../audio';
import { paintPortrait, type Mood } from '../render/chars';

/** Tiny element builder. Text children are inserted as text, never as HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'html') el.innerHTML = String(v);
    else if (k in el && k !== 'list') (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export function button(label: string | Node, onClick: () => void, cls = 'key', props: Record<string, unknown> = {}) {
  return h('button', {
    class: cls, type: 'button', ...props,
    onclick: () => { audio.unlock(); audio.click(); onClick(); },
    onpointerenter: (e: PointerEvent) => { if (e.pointerType === 'mouse') audio.hover(); },
  }, label);
}

/**
 * A button for use while walking. Browsers send no click for a second finger
 * (the first one holds the joystick), so this reacts the moment it is touched.
 */
export function quickButton(run: () => void, cls: string, label: string, ...children: Node[]) {
  const fire = () => { audio.unlock(); audio.click(); run(); };
  return h('button', {
    class: cls, type: 'button', 'aria-label': label,
    onpointerdown: (e: PointerEvent) => { if (e.button === 0) { e.preventDefault(); fire(); } },
    ontouchend: (e: Event) => e.preventDefault(),            // no late click on whatever the tap opened
    onclick: (e: MouseEvent) => { if (e.detail === 0) fire(); },   // keyboard and screen readers
    onpointerenter: (e: PointerEvent) => { if (e.pointerType === 'mouse') audio.hover(); },
  }, ...children);
}

export function portrait(color: number, size = 52, mood: Mood = 'idle', dead = false, look = 0): HTMLCanvasElement {
  const cv = h('canvas', { class: 'face' });
  cv.dataset.size = String(size);
  cv.style.width = `${size}px`;
  cv.style.height = `${Math.round(size * 1.2)}px`;
  paintPortrait(cv, color, mood, 0, dead, look);
  return cv;
}

export function toast(msg: string, ms = 2200) {
  const el = h('div', { class: 'toast', role: 'status' }, msg);
  document.getElementById('app')!.appendChild(el);
  setTimeout(() => el.classList.add('out'), ms);
  setTimeout(() => el.remove(), ms + 500);
}

/** A labelled row of choices, exactly one of them on. */
export function segmented<T extends string | number | boolean>(label: string, options: [T, string][], value: T, set: (v: T) => void) {
  const row = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label });
  const paint = (val: T) => row.replaceChildren(...options.map(([v, text]) =>
    button(text, () => { set(v); paint(v); }, `chip${v === val ? ' on' : ''}`, { role: 'radio', 'aria-checked': String(v === val) })));
  paint(value);
  return h('div', { class: 'field' }, h('span', {}, label), row);
}

/** A labelled number with a button on either side. */
export function stepper(label: string, value: number, min: number, max: number, step: number, set: (v: number) => void, format: (v: number) => string = String) {
  const out = h('output', {}, format(value));
  const change = (d: number) => { value = Math.round(Math.max(min, Math.min(max, value + d)) * 100) / 100; out.textContent = format(value); set(value); };
  return h('div', { class: 'field' }, h('span', {}, label),
    h('div', { class: 'stepper' }, button('−', () => change(-step), 'key small', { 'aria-label': `${label} −` }), out, button('+', () => change(step), 'key small', { 'aria-label': `${label} +` })));
}
