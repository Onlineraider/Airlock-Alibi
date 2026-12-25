// Walkability, collision, line of sight and pathfinding on the tile grid.
import { TILE, GRID_W, GRID_H, ROOMS, CORRIDORS, PROPS, DOORS } from './map';
import { PLAYER_RADIUS } from './constants';

export const WALL = 0, FLOOR = 1, PROP = 2;

export const baseGrid: Uint8Array = (() => {
  const g = new Uint8Array(GRID_W * GRID_H);
  const fill = (x: number, y: number, w: number, h: number, v: number) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) g[j * GRID_W + i] = v;
  };
  for (const r of [...ROOMS, ...CORRIDORS]) fill(r.x, r.y, r.w, r.h, FLOOR);
  for (const p of PROPS) if (p.solid) fill(p.x, p.y, p.w, p.h, PROP);
  return g;
})();

export interface Point { x: number; y: number; }

export class Nav {
  /** 1 = closed door on this tile */
  doorMask = new Uint8Array(GRID_W * GRID_H);
  private gScore = new Float32Array(GRID_W * GRID_H);
  private came = new Int32Array(GRID_W * GRID_H);
  private mark = new Uint32Array(GRID_W * GRID_H);
  private closed = new Uint32Array(GRID_W * GRID_H);
  private run = 0;

  setClosedRooms(rooms: string[]) {
    this.doorMask.fill(0);
    for (const d of DOORS) if (rooms.includes(d.room)) for (const [x, y] of d.tiles) this.doorMask[y * GRID_W + x] = 1;
  }

  tile(tx: number, ty: number): number {
    if (tx < 0 || ty < 0 || tx >= GRID_W || ty >= GRID_H) return WALL;
    return baseGrid[ty * GRID_W + tx];
  }

  blocked(tx: number, ty: number): boolean {
    return this.tile(tx, ty) !== FLOOR || this.doorMask[ty * GRID_W + tx] === 1;
  }

  opaque(tx: number, ty: number): boolean {
    return this.tile(tx, ty) === WALL || this.doorMask[ty * GRID_W + tx] === 1;
  }

  /** Does a circle of the player's radius fit here? */
  free(x: number, y: number, r = PLAYER_RADIUS): boolean {
    const x0 = Math.floor((x - r) / TILE), x1 = Math.floor((x + r) / TILE);
    const y0 = Math.floor((y - r) / TILE), y1 = Math.floor((y + r) / TILE);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (!this.blocked(tx, ty)) continue;
        const nx = Math.max(tx * TILE, Math.min(x, (tx + 1) * TILE));
        const ny = Math.max(ty * TILE, Math.min(y, (ty + 1) * TILE));
        if ((x - nx) ** 2 + (y - ny) ** 2 < r * r - 0.01) return false;
      }
    }
    return true;
  }

  /** Move with sliding along walls and rounding corners. */
  move(x: number, y: number, dx: number, dy: number): Point {
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 8));
    const sx = dx / steps, sy = dy / steps;
    for (let i = 0; i < steps; i++) {
      if (this.free(x + sx, y + sy)) { x += sx; y += sy; continue; }
      let moved = false;
      if (Math.abs(sx) > 0.01 && this.free(x + sx, y)) { x += sx; moved = true; }
      if (Math.abs(sy) > 0.01 && this.free(x, y + sy)) { y += sy; moved = true; }
      if (moved) continue;
      // nudge around a corner when pushing straight into one
      const len = Math.hypot(sx, sy);
      for (const off of [6, -6, 12, -12]) {
        const px = (-sy / len) * off, py = (sx / len) * off;
        if (this.free(x + sx + px, y + sy + py)) {
          const nx = x + Math.sign(px) * Math.min(len, Math.abs(px));
          const ny = y + Math.sign(py) * Math.min(len, Math.abs(py));
          if (this.free(nx, ny)) { x = nx; y = ny; }
          break;
        }
      }
    }
    return { x, y };
  }

  /** Grid ray march; true if nothing opaque between the two points. */
  los(ax: number, ay: number, bx: number, by: number): boolean {
    const dist = Math.hypot(bx - ax, by - ay);
    const steps = Math.ceil(dist / (TILE / 3));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (this.opaque(Math.floor((ax + (bx - ax) * t) / TILE), Math.floor((ay + (by - ay) * t) / TILE))) return false;
    }
    return true;
  }

  private walkLine(ax: number, ay: number, bx: number, by: number): boolean {
    const dist = Math.hypot(bx - ax, by - ay);
    const steps = Math.ceil(dist / 10);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (!this.free(ax + (bx - ax) * t, ay + (by - ay) * t, PLAYER_RADIUS + 1)) return false;
    }
    return true;
  }

  private nearestOpen(x: number, y: number): [number, number] {
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    if (!this.blocked(tx, ty)) return [tx, ty];
    let best: [number, number] = [tx, ty], bd = Infinity;
    for (let r = 1; r <= 5 && bd === Infinity; r++) {
      for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
        if (this.blocked(tx + i, ty + j)) continue;
        const d = Math.hypot((tx + i + 0.5) * TILE - x, (ty + j + 0.5) * TILE - y);
        if (d < bd) { bd = d; best = [tx + i, ty + j]; }
      }
    }
    return best;
  }

  /** A* with string pulling. Returns waypoints (excluding the start). */
  path(ax: number, ay: number, bx: number, by: number): Point[] {
    const [sx, sy] = this.nearestOpen(ax, ay);
    const [ex, ey] = this.nearestOpen(bx, by);
    const start = sy * GRID_W + sx, goal = ey * GRID_W + ex;
    const run = ++this.run;
    const heap: { i: number; f: number }[] = [];
    const push = (i: number, f: number) => {
      heap.push({ i, f });
      let c = heap.length - 1;
      while (c > 0) {
        const p = (c - 1) >> 1;
        if (heap[p].f <= heap[c].f) break;
        [heap[p], heap[c]] = [heap[c], heap[p]];
        c = p;
      }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let p = 0;
        for (;;) {
          let c = p * 2 + 1;
          if (c >= heap.length) break;
          if (c + 1 < heap.length && heap[c + 1].f < heap[c].f) c++;
          if (heap[p].f <= heap[c].f) break;
          [heap[p], heap[c]] = [heap[c], heap[p]];
          p = c;
        }
      }
      return top.i;
    };
    this.gScore[start] = 0;
    this.mark[start] = run;
    this.came[start] = -1;
    push(start, 0);
    let found = false;
    while (heap.length) {
      const cur = pop();
      if (cur === goal) { found = true; break; }
      if (this.closed[cur] === run) continue;
      this.closed[cur] = run;
      const cx = cur % GRID_W, cy = (cur / GRID_W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (this.blocked(nx, ny)) continue;
        if (dx && dy && (this.blocked(cx + dx, cy) || this.blocked(cx, cy + dy))) continue;
        const ni = ny * GRID_W + nx;
        // mild penalty for hugging walls so bots walk naturally
        let cost = dx && dy ? 1.414 : 1;
        if (this.blocked(nx - 1, ny) || this.blocked(nx + 1, ny) || this.blocked(nx, ny - 1) || this.blocked(nx, ny + 1)) cost += 0.6;
        const g = this.gScore[cur] + cost;
        if (this.mark[ni] !== run || g < this.gScore[ni]) {
          this.mark[ni] = run;
          this.gScore[ni] = g;
          this.came[ni] = cur;
          push(ni, g + Math.hypot(ex - nx, ey - ny));
        }
      }
    }
    if (!found) return [];
    const raw: Point[] = [];
    for (let i = goal; i !== -1; i = this.came[i]) raw.push({ x: ((i % GRID_W) + 0.5) * TILE, y: (((i / GRID_W) | 0) + 0.5) * TILE });
    raw.reverse();
    if (this.free(bx, by)) raw.push({ x: bx, y: by });
    const out: Point[] = [];
    let from: Point = { x: ax, y: ay };
    let i = 0;
    while (i < raw.length) {
      let j = Math.min(raw.length - 1, i + 9);
      while (j > i && !this.walkLine(from.x, from.y, raw[j].x, raw[j].y)) j--;
      out.push(raw[j]);
      from = raw[j];
      i = j + 1;
    }
    return out;
  }

  pathLength(ax: number, ay: number, path: Point[]): number {
    let d = 0, x = ax, y = ay;
    for (const p of path) { d += Math.hypot(p.x - x, p.y - y); x = p.x; y = p.y; }
    return d;
  }
}
