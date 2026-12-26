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

export function portrait(color: number, size = 52, mood: Mood = 'idle', dead = false, look = 0): HTMLCanvasElement {
  const cv = h('canvas', { class: 'face' });
  cv.dataset.size = String(size);
  cv.style.width = `${size}px`;
  cv.style.height = `${Math.round(size * 1.2)}px`;
  paintPortrait(cv, color, mood, 0, dead, look);
  return cv;
}

export function toast(msg: string) {
  const el = h('div', { class: 'toast', role: 'status' }, msg);
  document.getElementById('app')!.appendChild(el);
  setTimeout(() => el.classList.add('out'), 2200);
  setTimeout(() => el.remove(), 2700);
}
