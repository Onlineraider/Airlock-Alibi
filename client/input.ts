// Keyboard plus a floating virtual joystick for touch screens.

export type Key = 'use' | 'kill' | 'report' | 'vent' | 'sabotage' | 'map' | 'menu' | 'view';

const KEYS: Record<string, Key> = { KeyE: 'use', Space: 'use', KeyQ: 'kill', KeyR: 'report', KeyV: 'vent', KeyF: 'sabotage', Tab: 'map', KeyM: 'map', Escape: 'menu', KeyC: 'view' };

export class Input {
  private held = new Set<string>();
  private stick: { id: number; ox: number; oy: number; dx: number; dy: number } | null = null;
  private joy: HTMLElement | null = null;
  private knob: HTMLElement | null = null;
  touch = matchMedia('(pointer: coarse)').matches;
  onKey: (k: Key) => void = () => {};
  onTouchMode: (touch: boolean) => void = () => {};
  enabled = false;
  /** First person: dragging looks around, and the left and right arrows turn. */
  firstPerson = false;
  /** False while a panel is open over the station. */
  lookable = true;
  private looks = new Map<number, { x: number; y: number }>();
  private lookX = 0;
  private lookY = 0;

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
    window.addEventListener('blur', () => { this.held.clear(); this.looks.clear(); this.release(); });
    // with the pointer locked the mouse looks around without a button held
    document.addEventListener('mousemove', (e) => {
      if (!document.pointerLockElement || !this.firstPerson || !this.enabled || !this.lookable) return;
      // some browsers report one enormous jump when they capture the pointer
      if (Math.abs(e.movementX) > 250 || Math.abs(e.movementY) > 250) return;
      this.lookX += e.movementX * 0.6;
      this.lookY += e.movementY * 0.6;
    });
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
      if (!this.enabled) return;
      const walks = e.pointerType !== 'mouse' && !this.stick && e.clientX <= window.innerWidth * (this.firstPerson ? 0.45 : 0.55);
      if (!walks) {
        if (this.firstPerson && this.lookable) this.startLook(area, e);
        return;
      }
      e.preventDefault();
      this.stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, dx: 0, dy: 0 };
      try { area.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      joy.style.left = `${e.clientX}px`;
      joy.style.top = `${e.clientY}px`;
      joy.classList.add('live');
    });
    area.addEventListener('pointermove', (e) => {
      const look = this.looks.get(e.pointerId);
      if (look) {
        // a captured mouse is read above; counting it here too would double it
        if (this.lookable && !(e.pointerType === 'mouse' && document.pointerLockElement)) { this.lookX += e.clientX - look.x; this.lookY += e.clientY - look.y; }
        look.x = e.clientX; look.y = e.clientY;
        return;
      }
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
    const end = (e: PointerEvent) => { this.looks.delete(e.pointerId); if (this.stick?.id === e.pointerId) this.release(); };
    area.addEventListener('pointerup', end);
    area.addEventListener('pointercancel', end);
  }

  private startLook(area: HTMLElement, e: PointerEvent) {
    e.preventDefault();
    if (e.pointerType === 'mouse') {
      // capture the mouse if the browser lets us; dragging works either way
      if (document.pointerLockElement) return;
      try { void Promise.resolve(area.requestPointerLock()).catch(() => {}); } catch { /* not available */ }
    }
    this.looks.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { area.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  }

  /** How far the view was dragged since the last call, in pixels. */
  takeLook() {
    const out = { x: this.lookX, y: this.lookY };
    this.lookX = this.lookY = 0;
    return out;
  }

  /** -1..1 from the arrow keys while in first person. */
  turnKeys() {
    if (!this.enabled || !this.firstPerson || !this.lookable) return 0;
    return (this.held.has('ArrowRight') ? 1 : 0) - (this.held.has('ArrowLeft') ? 1 : 0);
  }

  release() {
    this.stick = null;
    if (this.joy) { this.joy.classList.remove('live'); this.joy.style.left = ''; this.joy.style.top = ''; }
    if (this.knob) this.knob.style.transform = '';
  }

  clear() { this.held.clear(); this.looks.clear(); this.lookX = this.lookY = 0; this.release(); }

  /** Movement vector with length 0..1. */
  axis(): { x: number; y: number } {
    if (!this.enabled) return { x: 0, y: 0 };
    if (this.stick && (this.stick.dx || this.stick.dy)) return { x: this.stick.dx, y: this.stick.dy };
    const arrows = this.firstPerson ? 0 : 1;
    const h = (this.held.has('KeyD') || (arrows && this.held.has('ArrowRight')) ? 1 : 0) - (this.held.has('KeyA') || (arrows && this.held.has('ArrowLeft')) ? 1 : 0);
    const v = (this.held.has('KeyS') || this.held.has('ArrowDown') ? 1 : 0) - (this.held.has('KeyW') || this.held.has('ArrowUp') ? 1 : 0);
    const len = Math.hypot(h, v) || 1;
    return { x: h / len, y: v / len };
  }
}
