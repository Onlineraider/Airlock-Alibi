// Task and repair minigames. All share one canvas of 520 x 360 logical units so
// they behave the same with mouse, finger and pen.
import type { SabotageState } from '../../shared/types';
import { audio } from '../audio';
import { t, type Key } from '../i18n';

const W = 520, H = 360;
type C = CanvasRenderingContext2D;

export interface Api {
  finish: () => void;                 // task solved
  sabotage: () => SabotageState | null;
  fix: (value?: number) => void;
  myId: number;
}

interface Game {
  draw: (c: C, dt: number, time: number) => void;
  down?: (x: number, y: number) => void;
  move?: (x: number, y: number) => void;
  up?: (x: number, y: number) => void;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const irand = (a: number, b: number) => Math.floor(rand(a, b + 1));
const shuffle = <T,>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = irand(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const inside = (x: number, y: number, rx: number, ry: number, rw: number, rh: number) => x >= rx && x <= rx + rw && y >= ry && y <= ry + rh;

function rr(c: C, x: number, y: number, w: number, h: number, r: number, fill: string, stroke?: string, lw = 3) {
  c.beginPath(); c.roundRect(x, y, w, h, r); c.fillStyle = fill; c.fill();
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); }
}
function dot(c: C, x: number, y: number, r: number, fill: string) { c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = fill; c.fill(); }
function text(c: C, s: string, x: number, y: number, size = 20, color = '#eef3ff', weight = 700) {
  c.font = `${weight} ${size}px Oxanium, system-ui, sans-serif`; c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s, x, y);
}
function bar(c: C, x: number, y: number, w: number, h: number, k: number, color = '#5fe1ff') {
  rr(c, x, y, w, h, h / 2, '#0a1122', '#3a4a75');
  if (k > 0.01) rr(c, x + 4, y + 4, Math.max(h - 8, (w - 8) * Math.min(1, k)), h - 8, (h - 8) / 2, color);
}

function symbol(c: C, i: number, x: number, y: number, r: number, color: string) {
  c.fillStyle = color; c.beginPath();
  if (i === 0) c.arc(x, y, r, 0, 7);
  else if (i === 1) c.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7);
  else if (i === 2) { c.moveTo(x, y - r); c.lineTo(x + r, y + r * 0.8); c.lineTo(x - r, y + r * 0.8); }
  else { for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2 - Math.PI / 2, q = k % 2 ? r * 0.48 : r * 1.1; c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } }
  c.closePath(); c.fill();
}

// ------------------------------------------------------------ individual games

function wires(api: Api): Game {
  const cols = ['#ff5a6a', '#4d8dff', '#ffd23f', '#4ee08a'];
  const right = shuffle([0, 1, 2, 3]);
  const linked = new Set<number>();
  let drag = -1, mx = 0, my = 0;
  const y = (i: number) => 66 + i * 76;
  const cable = (c: C, x1: number, y1: number, x2: number, y2: number, col: string) => {
    for (const [w, s] of [[16, '#0a1122'], [10, col], [3, 'rgba(255,255,255,.45)']] as const) {
      c.strokeStyle = s; c.lineWidth = w; c.lineCap = 'round';
      c.beginPath(); c.moveTo(x1, y1); c.bezierCurveTo(x1 + 110, y1, x2 - 110, y2, x2, y2); c.stroke();
    }
  };
  return {
    draw(c) {
      for (let i = 0; i < 4; i++) {
        rr(c, 6, y(i) - 24, 58, 48, 10, '#2a3558', '#0a1122');
        rr(c, 456, y(i) - 24, 58, 48, 10, '#2a3558', '#0a1122');
      }
      for (const i of linked) cable(c, 60, y(i), 460, y(right.indexOf(i)), cols[i]);
      if (drag >= 0) cable(c, 60, y(drag), mx, my, cols[drag]);
      for (let i = 0; i < 4; i++) {
        dot(c, 64, y(i), 13, cols[i]); symbol(c, i, 30, y(i), 11, cols[i]);
        const j = right[i];
        dot(c, 456, y(i), 13, linked.has(j) ? cols[j] : '#0a1122'); symbol(c, j, 490, y(i), 11, cols[j]);
      }
    },
    down(x, yy) {
      for (let i = 0; i < 4; i++) if (!linked.has(i) && x < 120 && Math.abs(yy - y(i)) < 34) { drag = i; mx = x; my = yy; audio.click(); }
    },
    move(x, yy) { mx = x; my = yy; },
    up(x, yy) {
      if (drag < 0) return;
      const slot = [0, 1, 2, 3].find((i) => x > 390 && Math.abs(yy - y(i)) < 36);
      if (slot !== undefined) {
        if (right[slot] === drag) { linked.add(drag); audio.zap(); if (linked.size === 4) api.finish(); }
        else audio.wrong();
      }
      drag = -1;
    },
  };
}

function transfer(api: Api, up: boolean): Game {
  let running = false, k = 0, beat = 0;
  return {
    draw(c, dt, time) {
      if (running && k < 1) {
        k += dt / 5;
        beat -= dt;
        if (beat <= 0) { beat = 0.35; audio.tick(k > 0.6); }
        if (k >= 1) api.finish();
      }
      const device = (x: number, label: string) => {
        rr(c, x, 80, 120, 120, 18, '#2a3558', '#0a1122');
        rr(c, x + 14, 94, 92, 66, 8, '#0a1a30');
        text(c, label, x + 60, 127, 30, '#5fe1ff');
      };
      device(30, up ? 'PDA' : 'DATA'); device(370, up ? 'HQ' : 'PDA');
      for (let i = 0; i < 6; i++) {
        const p = (time * 0.7 + i / 6) % 1;
        const on = running && k < 1;
        rr(c, 160 + p * 190, 132 - Math.sin(p * Math.PI) * 50, 18, 14, 4, on ? '#ffb000' : '#3a4a75');
      }
      if (!running) { rr(c, 190, 262, 140, 56, 14, '#ffb000', '#0a1122'); text(c, t('startDl'), 260, 291, 24, '#1b1400', 800); }
      else { bar(c, 80, 268, 360, 34, k); text(c, `${Math.floor(k * 100)} %`, 260, 328, 20); }
    },
    down(x, y) { if (!running && inside(x, y, 180, 250, 160, 80)) { running = true; audio.click(); } },
  };
}

function keypadCore(code: string, onOk: () => void, note: string): Game {
  let entry = '', shake = 0, ok = false;
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✓'];
  const pos = (i: number) => ({ x: 258 + (i % 3) * 80, y: 80 + Math.floor(i / 3) * 68 });
  return {
    draw(c, dt) {
      shake = Math.max(0, shake - dt);
      c.save(); c.translate(36, 90); c.rotate(-0.05);
      rr(c, 0, 0, 180, 110, 6, '#ffe58a', '#0a1122');
      text(c, note, 90, 28, 15, '#6b5200'); text(c, code, 90, 70, 34, '#1b1400', 800);
      c.restore();
      const sx = shake ? Math.sin(shake * 60) * 8 : 0;
      rr(c, 258 + sx, 16, 232, 52, 10, ok ? '#123d26' : shake ? '#3d1220' : '#0a1122', '#3a4a75');
      text(c, entry.padEnd(code.length, '·').split('').join(' '), 374 + sx, 43, 28, ok ? '#7dffb2' : '#5fe1ff', 800);
      keys.forEach((k, i) => {
        const p = pos(i);
        rr(c, p.x, p.y, 72, 60, 10, k === '✓' ? '#2f9d62' : k === '⌫' ? '#6b3b55' : '#34406b', '#0a1122');
        text(c, k, p.x + 36, p.y + 31, 26);
      });
    },
    down(x, y) {
      if (ok) return;
      keys.forEach((k, i) => {
        const p = pos(i);
        if (!inside(x, y, p.x, p.y, 72, 60)) return;
        if (k === '⌫') { entry = entry.slice(0, -1); audio.click(); }
        else if (k === '✓') {
          if (entry === code) { ok = true; audio.good(); onOk(); }
          else { shake = 0.5; entry = ''; audio.wrong(); }
        } else if (entry.length < code.length) { entry += k; audio.blip(Number(k) % 6); }
      });
    },
  };
}

function filter(api: Api): Game {
  const junk = Array.from({ length: 7 }, (_, i) => ({ x: rand(210, 440), y: rand(70, 290), a: rand(0, 7), kind: i % 3, gone: false }));
  let drag: (typeof junk)[number] | null = null;
  return {
    draw(c, _dt, time) {
      dot(c, 325, 180, 165, '#22304f');
      c.strokeStyle = '#3a4a75'; c.lineWidth = 3;
      for (let i = -150; i <= 150; i += 30) { const h = Math.sqrt(165 * 165 - i * i); c.beginPath(); c.moveTo(325 + i, 180 - h); c.lineTo(325 + i, 180 + h); c.moveTo(325 - h, 180 + i); c.lineTo(325 + h, 180 + i); c.stroke(); }
      rr(c, 12, 90, 96, 180, 20, '#0a1122', '#ffb000');
      for (let i = 0; i < 3; i++) { const y = 130 + ((time * 60 + i * 50) % 120); c.strokeStyle = 'rgba(255,176,0,.6)'; c.beginPath(); c.moveTo(82, y); c.lineTo(62, y + 8); c.lineTo(42, y); c.stroke(); }
      for (const j of junk) {
        if (j.gone) continue;
        c.save(); c.translate(j.x, j.y); c.rotate(j.a + (j === drag ? Math.sin(time * 20) * 0.15 : 0));
        if (j.kind === 0) { c.fillStyle = '#d99a3c'; c.beginPath(); c.ellipse(0, 0, 24, 12, 0, 0, 7); c.fill(); c.strokeStyle = '#7a5016'; c.beginPath(); c.moveTo(-22, 0); c.lineTo(22, 0); c.stroke(); }
        else if (j.kind === 1) rr(c, -18, -14, 36, 28, 6, '#c9d2e8', '#0a1122');
        else { dot(c, -6, 0, 13, '#8d6bd1'); dot(c, 9, -3, 11, '#a585e6'); dot(c, 2, 9, 10, '#7453b5'); }
        c.restore();
      }
    },
    down(x, y) { drag = junk.find((j) => !j.gone && Math.hypot(j.x - x, j.y - y) < 32) ?? null; if (drag) audio.pop(); },
    move(x, y) { if (drag) { drag.x = x; drag.y = y; } },
    up() {
      if (drag && drag.x < 118 && drag.y > 70 && drag.y < 290) {
        drag.gone = true; audio.blip(4);
        if (junk.every((j) => j.gone)) api.finish();
      }
      drag = null;
    },
  };
}

function calibrate(api: Api): Game {
  let stage = 0, angle = 0, flash = 0;
  const zones = [rand(0, 6), rand(0, 6), rand(0, 6)];
  const speed = [2.4, 2.9, 3.4];
  return {
    draw(c, dt) {
      if (stage < 3) angle = (angle + dt * speed[stage]) % (Math.PI * 2);
      flash = Math.max(0, flash - dt);
      for (let i = 0; i < 3; i++) {
        const x = 90 + i * 170, y = 150;
        dot(c, x, y, 70, '#0a1122');
        c.lineWidth = 16; c.strokeStyle = '#2a3558'; c.beginPath(); c.arc(x, y, 54, 0, 7); c.stroke();
        c.strokeStyle = i < stage ? '#4ee08a' : '#ffb000';
        c.beginPath(); c.arc(x, y, 54, i < stage ? 0 : zones[i] - 0.42, i < stage ? 7 : zones[i] + 0.42); c.stroke();
        if (i === stage) { c.strokeStyle = flash ? '#ff5a6a' : '#eef3ff'; c.lineWidth = 6; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(angle) * 66, y + Math.sin(angle) * 66); c.stroke(); }
        dot(c, x, y, 12, i <= stage ? '#eef3ff' : '#3a4a75');
      }
      rr(c, 180, 266, 160, 64, 16, '#ffb000', '#0a1122'); text(c, 'OK', 260, 299, 30, '#1b1400', 800);
    },
    down() {
      if (stage >= 3) return;
      const diff = Math.atan2(Math.sin(angle - zones[stage]), Math.cos(angle - zones[stage]));
      if (Math.abs(diff) < 0.5) { stage++; audio.good(); if (stage === 3) api.finish(); }
      else { flash = 0.4; audio.wrong(); }
    },
  };
}

function sort(api: Api): Game {
  const items = shuffle([0, 0, 1, 1, 2, 2]).map((kind, i) => ({ kind, x: 60 + i * 80, y: 80 + (i % 2) * 50, hx: 60 + i * 80, hy: 80 + (i % 2) * 50, done: false }));
  const cols = ['#5fe1ff', '#ff8a5c', '#c59bff'];
  let drag: (typeof items)[number] | null = null;
  const counts = [0, 0, 0];
  return {
    draw(c) {
      for (let k = 0; k < 3; k++) {
        const x = 30 + k * 165;
        rr(c, x, 230, 130, 108, 16, '#0a1122', cols[k]);
        symbol(c, k, x + 65, 284, 30, 'rgba(255,255,255,.14)');
      }
      for (const it of items) {
        if (it !== drag) { dot(c, it.x, it.y, 30, '#22304f'); symbol(c, it.kind, it.x, it.y, 18, cols[it.kind]); }
      }
      if (drag) { dot(c, drag.x, drag.y, 34, '#34406b'); symbol(c, drag.kind, drag.x, drag.y, 21, cols[drag.kind]); }
    },
    down(x, y) { drag = items.find((i) => !i.done && Math.hypot(i.x - x, i.y - y) < 36) ?? null; if (drag) audio.click(); },
    move(x, y) { if (drag) { drag.x = x; drag.y = y; } },
    up(x, y) {
      if (!drag) return;
      const tray = [0, 1, 2].find((k) => inside(x, y, 30 + k * 165, 220, 130, 130));
      if (tray === drag.kind) {
        drag.done = true; drag.x = 30 + tray * 165 + 40 + counts[tray]++ * 50; drag.y = 284; audio.blip(tray * 2);
        if (items.every((i) => i.done)) api.finish();
      } else { if (tray !== undefined) audio.wrong(); drag.x = drag.hx; drag.y = drag.hy; }
      drag = null;
    },
  };
}

function toggles(c: C, state: boolean[], target: boolean[] | null) {
  state.forEach((on, i) => {
    const x = 36 + i * 94;
    if (target) { dot(c, x + 36, 60, 18, '#0a1122'); dot(c, x + 36, 60, 12, target[i] ? '#ffd23f' : '#2a3558'); }
    else { dot(c, x + 36, 60, 14, on ? '#4ee08a' : '#ff5a6a'); }
    rr(c, x, 100, 72, 180, 14, '#0a1122', '#3a4a75');
    rr(c, x + 8, on ? 108 : 190, 56, 82, 10, on ? '#4ee08a' : '#66739c', '#0a1122');
    for (let k = 0; k < 3; k++) { c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(x + 20, (on ? 108 : 190) + 28 + k * 12, 32, 4); }
  });
}
const toggleAt = (x: number, y: number) => (y > 90 && y < 300 ? [0, 1, 2, 3, 4].find((i) => x >= 36 + i * 94 - 8 && x <= 36 + i * 94 + 80) : undefined);

function switches(api: Api): Game {
  const target = Array.from({ length: 5 }, () => Math.random() < 0.5);
  const state = target.map((v) => v);
  for (const i of shuffle([0, 1, 2, 3, 4]).slice(0, 3)) state[i] = !state[i];
  let done = false;
  return {
    draw(c) { toggles(c, state, target); },
    down(x, y) {
      const i = toggleAt(x, y);
      if (i === undefined || done) return;
      state[i] = !state[i]; audio.blip(state[i] ? 4 : 1);
      if (state.every((v, k) => v === target[k])) { done = true; api.finish(); }
    },
  };
}

function align(api: Api): Game {
  const goal = rand(0.15, 0.85);
  let value = goal > 0.5 ? 0.05 : 0.95, hold = 0, dragging = false, done = false, beep = 0;
  return {
    draw(c, dt, time) {
      const q = Math.max(0, 1 - Math.abs(value - goal) * 3.2);
      const locked = Math.abs(value - goal) < 0.04;
      hold = locked && !dragging ? hold + dt : 0;
      if (hold > 0.9 && !done) { done = true; audio.good(); api.finish(); }
      beep -= dt;
      if (beep <= 0 && dragging) { beep = 0.5 - q * 0.42; audio.tick(locked); }
      c.save(); c.translate(130, 150); c.rotate((value - 0.5) * 2.2);
      c.fillStyle = '#8fa6bf'; c.beginPath(); c.ellipse(0, -20, 80, 34, 0, 0, Math.PI); c.fill();
      c.strokeStyle = '#eef3ff'; c.lineWidth = 5; c.beginPath(); c.moveTo(0, 10); c.lineTo(0, -56); c.stroke(); dot(c, 0, -58, 8, '#ffb000');
      c.restore();
      rr(c, 100, 165, 60, 70, 10, '#2a3558', '#0a1122');
      rr(c, 260, 40, 230, 190, 14, '#0a1a30', '#3a4a75');
      c.strokeStyle = locked ? '#4ee08a' : '#5fe1ff'; c.lineWidth = 3; c.beginPath();
      for (let x = 0; x <= 210; x += 4) c.lineTo(270 + x, 135 + Math.sin(x * 0.09 + time * 9) * q * 66 + (1 - q) * (Math.random() - 0.5) * 60);
      c.stroke();
      bar(c, 40, 290, 440, 30, 0, '#5fe1ff');
      dot(c, 55 + value * 410, 305, 26, locked ? '#4ee08a' : '#ffb000');
      if (hold > 0) bar(c, 300, 240, 150, 16, hold / 0.9, '#4ee08a');
    },
    down(x, y) { if (y > 250) { dragging = true; value = Math.max(0, Math.min(1, (x - 55) / 410)); } },
    move(x) { if (dragging) value = Math.max(0, Math.min(1, (x - 55) / 410)); },
    up() { dragging = false; },
  };
}

function asteroids(api: Api): Game {
  const rocks: { x: number; y: number; vx: number; vy: number; r: number; a: number; va: number }[] = [];
  const shots: { x: number; y: number; life: number }[] = [];
  let spawn = 0, hits = 0, done = false;
  const need = 10;
  return {
    draw(c, dt, time) {
      rr(c, 0, 0, W, H, 16, '#050a18', '#3a4a75');
      for (let i = 0; i < 40; i++) dot(c, ((i * 137 - time * (10 + (i % 4) * 8)) % W + W) % W, (i * 91) % H, 1.4, '#6d7fb5');
      spawn -= dt;
      if (spawn <= 0 && !done) { spawn = 0.55; rocks.push({ x: W + 30, y: rand(40, H - 60), vx: -rand(90, 170), vy: rand(-30, 30), r: rand(20, 34), a: 0, va: rand(-2, 2) }); }
      for (const r of rocks) {
        r.x += r.vx * dt; r.y += r.vy * dt; r.a += r.va * dt;
        c.save(); c.translate(r.x, r.y); c.rotate(r.a); c.beginPath();
        for (let k = 0; k < 8; k++) { const q = r.r * (k % 2 ? 0.78 : 1); c.lineTo(Math.cos((k / 8) * 6.28) * q, Math.sin((k / 8) * 6.28) * q); }
        c.closePath(); c.fillStyle = '#8a7768'; c.fill(); c.strokeStyle = '#3d322b'; c.lineWidth = 3; c.stroke();
        dot(c, -r.r * 0.3, -r.r * 0.2, r.r * 0.2, '#6b5a4e');
        c.restore();
      }
      for (let i = rocks.length - 1; i >= 0; i--) if (rocks[i].x < -40) rocks.splice(i, 1);
      for (const s of shots) {
        s.life -= dt;
        c.strokeStyle = `rgba(95,225,255,${Math.max(0, s.life * 4)})`; c.lineWidth = 4;
        c.beginPath(); c.moveTo(0, H); c.lineTo(s.x, s.y); c.moveTo(W, H); c.lineTo(s.x, s.y); c.stroke();
        c.beginPath(); c.arc(s.x, s.y, (0.25 - s.life) * 120 + 6, 0, 7); c.stroke();
      }
      while (shots.length && shots[0].life <= 0) shots.shift();
      text(c, `${hits} / ${need}`, W / 2, 26, 24, '#ffb000', 800);
    },
    down(x, y) {
      if (done) return;
      shots.push({ x, y, life: 0.25 }); audio.laser();
      const i = rocks.findIndex((r) => Math.hypot(r.x - x, r.y - y) < r.r + 14);
      if (i >= 0) { rocks.splice(i, 1); hits++; audio.boom(); if (hits >= need) { done = true; api.finish(); } }
    },
  };
}

function scan(api: Api): Game {
  let k = 0, beat = 0, done = false;
  return {
    draw(c, dt) {
      k = Math.min(1, k + dt / 8.2);
      beat -= dt;
      if (beat <= 0 && !done) { beat = 0.8; audio.blip(Math.floor(k * 8)); }
      if (k >= 1 && !done) { done = true; api.finish(); }
      rr(c, 180, 14, 160, 270, 70, '#0a1a30', '#6fe3d0');
      c.fillStyle = '#2d6f78';
      dot(c, 260, 80, 36, '#2d6f78'); rr(c, 232, 120, 56, 92, 20, '#2d6f78'); rr(c, 236, 204, 20, 60, 9, '#2d6f78'); rr(c, 264, 204, 20, 60, 9, '#2d6f78');
      const y = 30 + Math.abs(((k * 8) % 2) - 1) * 240;
      c.fillStyle = 'rgba(111,227,208,.35)'; c.fillRect(176, y - 8, 168, 16); c.fillStyle = '#aef6ff'; c.fillRect(176, y - 1, 168, 3);
      for (let i = 0; i < 4; i++) { bar(c, 30, 60 + i * 50, 120, 20, Math.min(1, Math.max(0, k * 4 - i)), '#6fe3d0'); bar(c, 370, 60 + i * 50, 120, 20, Math.min(1, Math.max(0, k * 4 - i)), '#6fe3d0'); }
      bar(c, 80, 308, 360, 30, k, '#6fe3d0');
    },
  };
}

function swipe(api: Api): Game {
  let x = 20, drag = false, off = 0, start = 0, msg = '', good = false, msgT = 0;
  return {
    draw(c, dt) {
      if (!drag && !good) x += (20 - x) * Math.min(1, dt * 12);
      msgT = Math.max(0, msgT - dt);
      rr(c, 20, 76, 480, 70, 12, '#0a1122', '#3a4a75');
      dot(c, 470, 111, 12, good ? '#4ee08a' : msgT ? '#ff5a6a' : '#3a4a75');
      text(c, msg, 260, 111, 24, good ? '#4ee08a' : '#ff8a94');
      c.fillStyle = '#1a2444'; c.fillRect(20, 190, 480, 26);
      c.save(); c.translate(x, 168);
      rr(c, 0, 0, 150, 96, 12, '#e8edf7', '#0a1122');
      c.fillStyle = '#1b2137'; c.fillRect(0, 68, 150, 16);
      rr(c, 14, 14, 36, 42, 6, '#ffb000');
      c.fillStyle = '#8b97ad'; c.fillRect(62, 18, 72, 9); c.fillRect(62, 36, 52, 9);
      c.restore();
      text(c, '»  »  »', 260, 312, 30, '#5a6a99');
    },
    down(px, py) { if (!good && inside(px, py, x - 10, 158, 170, 120)) { drag = true; off = px - x; start = performance.now(); msg = ''; } },
    move(px) { if (drag) x = Math.max(20, Math.min(350, px - off)); },
    up() {
      if (!drag) return;
      drag = false;
      const dur = (performance.now() - start) / 1000;
      if (x < 340) return;
      if (dur < 0.45) msg = t('tooFast');
      else if (dur > 1.6) msg = t('tooSlow');
      else { good = true; msg = 'OK'; audio.good(); api.finish(); return; }
      msgT = 1; audio.wrong();
    },
  };
}

function sequence(api: Api): Game {
  const cols = ['#ff5a6a', '#4d8dff', '#ffd23f', '#4ee08a'];
  const pads = [{ x: 120, y: 20 }, { x: 270, y: 20 }, { x: 120, y: 170 }, { x: 270, y: 170 }];
  let seq = [irand(0, 3), irand(0, 3)], showAt = 0, input = 0, mode: 'show' | 'input' | 'done' = 'show', lit = -1, litT = 0, wait = 0.7;
  return {
    draw(c, dt) {
      litT -= dt;
      if (litT <= 0) lit = -1;
      if (mode === 'show') {
        wait -= dt;
        if (wait <= 0) {
          if (showAt < seq.length) { lit = seq[showAt++]; litT = 0.34; wait = 0.52; audio.blip(lit * 2); }
          else { mode = 'input'; input = 0; }
        }
      }
      pads.forEach((p, i) => {
        c.globalAlpha = lit === i ? 1 : mode === 'input' ? 0.55 : 0.28;
        rr(c, p.x, p.y, 130, 130, 24, cols[i], '#0a1122', 5);
        symbol(c, i, p.x + 65, p.y + 65, 24, 'rgba(10,17,34,.45)');
        c.globalAlpha = 1;
      });
      for (let i = 0; i < 4; i++) dot(c, 200 + i * 40, 336, 10, i < seq.length - 2 || mode === 'done' ? '#4ee08a' : i === seq.length - 2 ? '#ffb000' : '#3a4a75');
    },
    down(x, y) {
      if (mode !== 'input') return;
      const i = pads.findIndex((p) => inside(x, y, p.x, p.y, 130, 130));
      if (i < 0) return;
      lit = i; litT = 0.22;
      if (seq[input] !== i) { audio.wrong(); mode = 'show'; showAt = 0; wait = 0.8; return; }
      audio.blip(i * 2);
      if (++input >= seq.length) {
        if (seq.length >= 5) { mode = 'done'; api.finish(); }
        else { seq = [...seq, irand(0, 3)]; mode = 'show'; showAt = 0; wait = 0.9; }
      }
    },
  };
}

function water(api: Api): Game {
  const pots = [0, 0, 0], full = [false, false, false];
  let pouring = -1, drip = 0;
  const px = (i: number) => 60 + i * 160;
  const release = () => {
    if (pouring < 0) return;
    const i = pouring; pouring = -1;
    if (pots[i] >= 0.62 && pots[i] <= 0.86) { full[i] = true; audio.good(); if (full.every(Boolean)) api.finish(); }
  };
  return {
    draw(c, dt, time) {
      if (pouring >= 0) {
        pots[pouring] += dt * 0.42; drip -= dt;
        if (drip <= 0) { drip = 0.09; audio.splash(0.8); }
        if (pots[pouring] > 0.9) { pots[pouring] = 0; pouring = -1; audio.wrong(); }
      }
      for (let i = 0; i < 3; i++) {
        const x = px(i);
        rr(c, x, 90, 80, 200, 12, '#0a1122', '#3a4a75');
        rr(c, x + 6, 284 - pots[i] * 188, 68, Math.max(2, pots[i] * 188), 6, full[i] ? '#4ee08a' : '#4d8dff');
        c.fillStyle = 'rgba(255,176,0,.25)'; c.fillRect(x, 284 - 0.86 * 188, 80, 0.24 * 188);
        c.strokeStyle = '#ffb000'; c.lineWidth = 2; c.strokeRect(x, 284 - 0.86 * 188, 80, 0.24 * 188);
        const h = full[i] ? 36 : 14 + pots[i] * 16;
        c.strokeStyle = '#4fae5a'; c.lineWidth = 6; c.beginPath(); c.moveTo(x + 40, 90); c.lineTo(x + 40, 90 - h); c.stroke();
        dot(c, x + 28, 90 - h, 12, '#79d06a'); dot(c, x + 52, 90 - h + 6, 11, '#8be06a');
        if (full[i]) dot(c, x + 40, 90 - h - 10, 9, '#ff6b8a');
        rr(c, x, 302, 80, 46, 12, full[i] ? '#2f9d62' : pouring === i ? '#4d8dff' : '#34406b', '#0a1122');
        dot(c, x + 40, 328, 9, '#eef3ff'); c.beginPath(); c.moveTo(x + 31, 326); c.lineTo(x + 40, 309); c.lineTo(x + 49, 326); c.fill();
        if (pouring === i) for (let k = 0; k < 6; k++) dot(c, x + 40 + Math.sin(k * 9 + time * 20) * 4, 40 + ((time * 300 + k * 30) % 130), 3, '#8fc2ff');
      }
    },
    down(x) { const i = [0, 1, 2].find((k) => x >= px(k) - 20 && x <= px(k) + 100); if (i !== undefined && !full[i]) pouring = i; },
    up: release,
  };
}

function samples(api: Api): Game {
  const odd = irand(0, 4);
  let wait = 2.6, done = false, shake = 0;
  return {
    draw(c, dt, time) {
      const before = wait;
      wait = Math.max(0, wait - dt);
      if (before > 0 && wait === 0) audio.good();
      shake = Math.max(0, shake - dt);
      for (let i = 0; i < 5; i++) {
        const x = 40 + i * 92 + (shake ? Math.sin(shake * 50) * 5 : 0), reacted = wait === 0 && i === odd;
        rr(c, x, 90, 60, 190, 28, '#0a1a30', '#6d7fb5');
        rr(c, x + 7, 160, 46, 112, 22, reacted ? '#ff5a6a' : '#4d8dff');
        rr(c, x - 4, 78, 68, 20, 6, '#c9d2e8', '#0a1122');
        if (reacted) { for (let k = 0; k < 5; k++) dot(c, x + 16 + ((k * 13) % 30), 250 - ((time * 60 + k * 24) % 90), 5, 'rgba(255,255,255,.8)'); text(c, '!', x + 30, 320, 36, '#ff8a94', 800); }
      }
      if (wait > 0) bar(c, 110, 310, 300, 24, 1 - wait / 2.6, '#c59bff');
    },
    down(x, y) {
      if (wait > 0 || done || y < 70) return;
      const i = [0, 1, 2, 3, 4].find((k) => x >= 30 + k * 92 && x <= 110 + k * 92);
      if (i === odd) { done = true; audio.pop(); api.finish(); }
      else if (i !== undefined) { shake = 0.4; audio.wrong(); }
    },
  };
}

function fuel(api: Api, pour: boolean): Game {
  let k = 0, hold = false, beat = 0, done = false;
  return {
    draw(c, dt, time) {
      if (hold && !done) {
        k = Math.min(1, k + dt / 3);
        beat -= dt;
        if (beat <= 0) { beat = 0.12; audio.splash(1.1); }
        if (k >= 1) { done = true; api.finish(); }
      }
      const level = pour ? 1 - k : k;
      rr(c, 90, 90, 150, 200, 22, '#8a2f3a', '#0a1122', 5);
      rr(c, 110, 60, 60, 40, 10, '#c9d2e8', '#0a1122');
      rr(c, 108, 112, 114, 156, 12, '#0a1122');
      if (level > 0.01) rr(c, 114, 262 - level * 144, 102, level * 144, 8, '#ffb000');
      if (pour) {
        rr(c, 340, 130, 140, 160, 20, '#54628a', '#0a1122', 5);
        rr(c, 360, 150, 100, 120, 10, '#0a1122');
        if (k > 0.01) rr(c, 366, 264 - k * 108, 88, k * 108, 6, '#ffb000');
        if (hold && !done) for (let i = 0; i < 8; i++) { const p = (time * 2 + i / 8) % 1; dot(c, 170 + p * 240, 70 - Math.sin(p * Math.PI) * 45 + p * 80, 6, '#ffb000'); }
      } else {
        rr(c, 110, 0, 46, 34, 6, '#54628a', '#0a1122');
        if (hold && !done) { c.fillStyle = '#ffb000'; c.fillRect(126, 34, 14, 40); }
      }
      rr(c, 300, pour ? 302 : 190, 180, pour ? 52 : 90, 18, hold ? '#d98f00' : '#ffb000', '#0a1122');
      text(c, '▼', 390, pour ? 330 : 236, 30, '#1b1400', 800);
    },
    down(x, y) { if (x > 280 && y > (pour ? 290 : 170)) hold = true; },
    up() { hold = false; },
  };
}

// ------------------------------------------------------------ repair panels

function lightsPanel(api: Api): Game {
  return {
    draw(c) {
      const s = api.sabotage()?.lights ?? [true, true, true, true, true];
      toggles(c, s, null);
      bar(c, 110, 310, 300, 26, s.filter(Boolean).length / 5, '#ffd23f');
    },
    down(x, y) { const i = toggleAt(x, y); if (i !== undefined) { api.fix(i); audio.blip(3); } },
  };
}

function oxygenPanel(api: Api): Game {
  const code = api.sabotage()?.code ?? '00000';
  return keypadCore(code, () => api.fix(Number(code)), 'O₂');
}

function commsPanel(api: Api): Game {
  let value = 50, dragging = false, beep = 0;
  const target = api.sabotage()?.comms ?? 50;
  if (Math.abs(value - target) < 20) value = target > 50 ? 8 : 92;
  let sent = false;
  return {
    draw(c, dt, time) {
      const off = Math.abs(value - target);
      beep -= dt;
      if (dragging && beep <= 0) { beep = 0.08 + off / 120; audio.tick(off <= 4); }
      if (off <= 4 && !sent) { sent = true; api.fix(value); }
      rr(c, 20, 20, 480, 220, 16, '#0a1a30', '#3a4a75');
      const wave = (freq: number, color: string, w: number) => {
        c.strokeStyle = color; c.lineWidth = w; c.beginPath();
        for (let x = 0; x <= 460; x += 3) c.lineTo(30 + x, 130 + Math.sin(x * (0.015 + freq * 0.0011) + time * 5) * 70);
        c.stroke();
      };
      wave(target, 'rgba(255,176,0,.8)', 8); wave(value, off <= 4 ? '#4ee08a' : '#5fe1ff', 4);
      bar(c, 40, 280, 440, 30, 0);
      dot(c, 55 + (value / 100) * 410, 295, 28, off <= 4 ? '#4ee08a' : '#ffb000');
    },
    down(x, y) { if (y > 240) { dragging = true; value = Math.max(0, Math.min(100, Math.round(((x - 55) / 410) * 100))); } },
    move(x) { if (dragging) value = Math.max(0, Math.min(100, Math.round(((x - 55) / 410) * 100))); },
    up() { dragging = false; },
  };
}

function reactorPanel(api: Api): Game & { leave: () => void } {
  let hold = false;
  return {
    draw(c, _dt, time) {
      const s = api.sabotage();
      const held = new Set(Object.values(s?.pads ?? {}));
      const other = hold && held.size < 2;
      dot(c, 260, 160, 140, '#0a1122');
      dot(c, 260, 160, 122, hold ? '#1f5f8a' : '#4a2231');
      c.strokeStyle = hold ? '#5fe1ff' : '#ff5a6a'; c.lineWidth = 6;
      c.beginPath(); c.arc(260, 160, 122 + Math.sin(time * 6) * 4, 0, 7); c.stroke();
      const col = hold ? '#bdf3ff' : '#ff9aa4';
      rr(c, 222, 150, 76, 80, 28, col);
      for (const [x, y, h] of [[222, 92, 80], [242, 76, 92], [264, 78, 90], [284, 96, 74]]) rr(c, x, y, 16, h, 8, col);
      rr(c, 192, 150, 40, 20, 10, col);
      text(c, other ? t('waitingSecond') : t('holdPad'), 260, 328, 20, other ? '#ffd23f' : '#eef3ff');
      for (let i = 0; i < 2; i++) dot(c, 440, 60 + i * 44, 16, held.has(i) ? '#4ee08a' : '#3a4a75');
    },
    down(x, y) { if (Math.hypot(x - 260, y - 160) < 145) { hold = true; api.fix(1); audio.zap(); } },
    up() { if (hold) { hold = false; api.fix(0); } },
    leave() { if (hold) { hold = false; api.fix(0); } },
  };
}

const GAMES: Record<string, (api: Api) => Game & { leave?: () => void }> = {
  wires, download: (a) => transfer(a, false), upload: (a) => transfer(a, true),
  keypad: (a) => keypadCore(String(irand(10000, 99999)), () => a.finish(), 'PIN'),
  filter, calibrate, sort, switches, align, asteroids, scan, swipe, sequence, water, samples,
  fuelfill: (a) => fuel(a, false), fuelpour: (a) => fuel(a, true),
  lights: lightsPanel, oxygen: oxygenPanel, comms: commsPanel, reactor: reactorPanel,
};

export const MINIGAME_IDS = Object.keys(GAMES);

export interface OpenGame { close: () => void; kind: string; succeed: (msg: string) => void; }

export function openMinigame(root: HTMLElement, kind: string, title: string, api: Api, onClose: () => void): OpenGame {
  const wrap = document.createElement('div');
  wrap.className = 'task-layer';
  wrap.innerHTML = `<div class="task-panel" role="dialog" aria-modal="true">
    <header><div><h2></h2><p></p></div><button class="key small x" aria-label="${t('close')}">✕</button></header>
    <canvas width="${W * 2}" height="${H * 2}"></canvas><div class="task-ok" hidden></div></div>`;
  wrap.querySelector('h2')!.textContent = title;
  wrap.querySelector('p')!.textContent = t(`t_${kind}` as Key);
  root.appendChild(wrap);
  const canvas = wrap.querySelector('canvas')!;
  const c = canvas.getContext('2d')!;
  let finished = false, alive = true, raf = 0, last = performance.now(), time = 0, closeTimer = 0;

  const succeed = (msg: string) => {
    const ok = wrap.querySelector<HTMLElement>('.task-ok')!;
    ok.textContent = msg;
    ok.hidden = false;
    closeTimer = window.setTimeout(close, 750);
  };
  const game = GAMES[kind]({ ...api, finish: () => { if (finished) return; finished = true; api.finish(); } });

  const at = (e: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
  };
  canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic event */ } game.down?.(...at(e)); });
  canvas.addEventListener('pointermove', (e) => game.move?.(...at(e)));
  canvas.addEventListener('pointerup', (e) => game.up?.(...at(e)));
  canvas.addEventListener('pointercancel', (e) => game.up?.(...at(e)));

  const frame = (now: number) => {
    if (!alive) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now; time += dt;
    c.setTransform(2, 0, 0, 2, 0, 0);
    c.clearRect(0, 0, W, H);
    game.draw(c, dt, time);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  function close() {
    if (!alive) return;
    alive = false;
    cancelAnimationFrame(raf);
    clearTimeout(closeTimer);
    game.leave?.();
    wrap.remove();
    onClose();
  }
  wrap.querySelector('.x')!.addEventListener('click', () => { audio.click(); close(); });
  return { close, kind, succeed };
}
