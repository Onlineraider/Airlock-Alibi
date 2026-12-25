// Keyboard plus a floating virtual joystick for touch screens.

export type Key = 'use' | 'kill' | 'report' | 'vent' | 'sabotage' | 'map' | 'menu';

const KEYS: Record<string, Key> = { KeyE: 'use', Space: 'use', KeyQ: 'kill', KeyR: 'report', KeyV: 'vent', KeyF: 'sabotage', Tab: 'map', KeyM: 'map', Escape: 'menu' };

export class Input {
  private held = new Set<string>();
  private stick: { id: number; ox: number; oy: number; dx: number; dy: number } | null = null;
  private joy: HTMLElement | null = null;
  private knob: HTMLElement | null = null;
  touch = matchMedia('(pointer: coarse)').matches;
  onKey: (k: Key) => void = () => {};
  onTouchMode: (touch: boolean) => void = () => {};
  enabled = false;

  constructor() {
    window.addEventListener('keydown', (e) => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      if (typing && e.code !== 'Escape') return;
      if (!this.enabled) return;
      this.setTouch(false);
      const k = KEYS[e.code];
      if (k) { e.preventDefault(); if (!e.repeat) this.onKey(k); }
      else if (/^(Key[WASD]|Arrow)/.test(e.code)) { e.preventDefault(); this.held.add(e.code); }
    });
    window.addEventListener('keyup', (e) => this.held.delete(e.code));
    window.addEventListener('blur', () => { this.held.clear(); this.release(); });
    window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') this.setTouch(true); }, true);
  }

  private setTouch(v: boolean) {
    if (this.touch === v) return;
    this.touch = v;
    this.onTouchMode(v);
  }

  /** The area that starts the joystick (the game canvas). */
  attach(area: HTMLElement, joy: HTMLElement) {
    this.joy = joy;
    this.knob = joy.firstElementChild as HTMLElement;
    area.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' || this.stick || !this.enabled) return;
      if (e.clientX > window.innerWidth * 0.55) return;
      e.preventDefault();
      this.stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, dx: 0, dy: 0 };
      try { area.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      joy.style.left = `${e.clientX}px`;
      joy.style.top = `${e.clientY}px`;
      joy.classList.add('live');
    });
    area.addEventListener('pointermove', (e) => {
      const s = this.stick;
      if (!s || e.pointerId !== s.id) return;
      const dx = e.clientX - s.ox, dy = e.clientY - s.oy;
      const len = Math.hypot(dx, dy), max = 52;
      const k = len > max ? max / len : 1;
      this.knob!.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
      const mag = len < 8 ? 0 : Math.min(1, len / (max * 0.8));
      s.dx = len ? (dx / len) * mag : 0;
      s.dy = len ? (dy / len) * mag : 0;
    });
    const end = (e: PointerEvent) => { if (this.stick?.id === e.pointerId) this.release(); };
    area.addEventListener('pointerup', end);
    area.addEventListener('pointercancel', end);
  }

  release() {
    this.stick = null;
    if (this.joy) { this.joy.classList.remove('live'); this.joy.style.left = ''; this.joy.style.top = ''; }
    if (this.knob) this.knob.style.transform = '';
  }

  clear() { this.held.clear(); this.release(); }

  /** Movement vector with length 0..1. */
  axis(): { x: number; y: number } {
    if (!this.enabled) return { x: 0, y: 0 };
    if (this.stick && (this.stick.dx || this.stick.dy)) return { x: this.stick.dx, y: this.stick.dy };
    const h = (this.held.has('KeyD') || this.held.has('ArrowRight') ? 1 : 0) - (this.held.has('KeyA') || this.held.has('ArrowLeft') ? 1 : 0);
    const v = (this.held.has('KeyS') || this.held.has('ArrowDown') ? 1 : 0) - (this.held.has('KeyW') || this.held.has('ArrowUp') ? 1 : 0);
    const len = Math.hypot(h, v) || 1;
    return { x: h / len, y: v / len };
  }
}
