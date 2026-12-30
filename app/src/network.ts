import { EARTH_KM } from './geo';
import type { Mode } from './types';

/** Roads or railways as one web of points. Made by scripts/build-network.py. */
export interface Network { lon: Float32Array; lat: Float32Array; first: Int32Array; to: Int32Array; kind: Uint8Array }
const Q = 500, FERRY = 3;

export function decode(b: Uint8Array): Network {
  const ids = new Map<number, number>(), xs: number[] = [], ys: number[] = [], from: number[] = [], to: number[] = [], kinds: number[] = [];
  let i = 0, x = 0, y = 0;
  const varint = () => { let v = 0, m = 1, c; do { c = b[i++]; v += (c & 127) * m; m *= 128; } while (c & 128); return v; };
  const step = () => { const v = varint(); return v & 1 ? -(v + 1) / 2 : v / 2; };
  while (i < b.length) {
    const k = b[i++], n = varint();
    let last = -1;
    for (let j = 0; j < n; j++) {
      x += step(); y += step();
      // 180 east and 180 west are the same place.
      const key = ((x + 180 * Q) % (360 * Q)) * 100_000 + y + 90 * Q;
      let id = ids.get(key);
      if (id === undefined) { ids.set(key, (id = xs.length)); xs.push(x / Q); ys.push(y / Q); }
      if (last >= 0 && last !== id) { from.push(last); to.push(id); kinds.push(k); }
      last = id;
    }
  }
  const first = new Int32Array(xs.length + 1), out = new Int32Array(to.length * 2), kind = new Uint8Array(to.length * 2);
  for (let e = 0; e < to.length; e++) { first[from[e] + 1]++; first[to[e] + 1]++; }
  for (let v = 0; v < xs.length; v++) first[v + 1] += first[v];
  const at = first.slice();
  for (let e = 0; e < to.length; e++) { let p = at[from[e]]++; out[p] = to[e]; kind[p] = kinds[e]; p = at[to[e]]++; out[p] = from[e]; kind[p] = kinds[e]; }
  return { lon: Float32Array.from(xs), lat: Float32Array.from(ys), first, to: out, kind };
}

const RAD = Math.PI / 180;
const dist = (a: number, b: number, c: number, d: number) => {
  const s = Math.sin(((c - a) * RAD) / 2), t = Math.sin(((d - b) * RAD) / 2);
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(s * s + Math.cos(a * RAD) * Math.cos(c * RAD) * t * t)));
};

/** What a km costs on fast, ordinary and minor lines, and by ferry. */
const COST: Partial<Record<Mode, number[]>> = {
  car: [1, 1.2, 1.4, 1.6], bus: [1, 1.2, 1.4, 1.6], bike: [1.15, 1, 1, 2], walk: [1.15, 1, 1, 2], train: [1, 1.15, 1.3, 1.6], ferry: [2, 2, 2, 0.4],
};
/** How far off the network a place may be, and what a km of getting to it costs. */
const NEAR = 60, SLACK = 8, OFF = 3;
export type Line = [lon: number, lat: number][];

/** The best way along the network, or null if there is no sensible one. */
export function findRoute(g: Network, mode: Mode, a: { lat: number; lon: number }, b: { lat: number; lon: number }): Line | null {
  const cost = COST[mode];
  if (!cost) return null;
  const n = g.lon.length, straight = dist(a.lat, a.lon, b.lat, b.lon), least = Math.min(...cost);
  const around = (p: { lat: number; lon: number }) => {
    const found: [number, number][] = [], wide = NEAR / 111 / Math.max(0.1, Math.cos(p.lat * RAD));
    let best = NEAR;
    for (let v = 0; v < n; v++) {
      if (Math.abs(g.lat[v] - p.lat) > NEAR / 111 || Math.abs(((g.lon[v] - p.lon + 540) % 360) - 180) > wide) continue;
      const d = dist(g.lat[v], g.lon[v], p.lat, p.lon);
      if (d < NEAR) { found.push([v, d]); best = Math.min(best, d); }
    }
    return found.filter(f => f[1] <= best + SLACK);
  };
  const starts = around(a), ends = new Map(around(b));
  if (!starts.length || !ends.size) return null;

  const g0 = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), shut = new Uint8Array(n);
  const heap: number[] = [], rank: number[] = [];
  const push = (v: number, f: number) => {
    let i = heap.length; heap.push(v); rank.push(f);
    while (i) { const p = (i - 1) >> 1; if (rank[p] <= f) break; heap[i] = heap[p]; rank[i] = rank[p]; i = p; }
    heap[i] = v; rank[i] = f;
  };
  const pop = () => {
    const top = heap[0], v = heap.pop()!, f = rank.pop()!, m = heap.length;
    if (m) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= m) break; if (c + 1 < m && rank[c + 1] < rank[c]) c++; if (rank[c] >= f) break; heap[i] = heap[c]; rank[i] = rank[c]; i = c; } heap[i] = v; rank[i] = f; }
    return top;
  };
  const guess = (v: number) => least * dist(g.lat[v], g.lon[v], b.lat, b.lon);
  for (const [v, d] of starts) { g0[v] = d * OFF; push(v, g0[v] + guess(v)); }
  // Give up on anything wildly out of the way.
  const limit = (straight * 4 + 200) * Math.max(...cost);
  let best = Infinity, last = -1;
  while (heap.length) {
    const f = rank[0], v = pop();
    if (f >= best || f > limit) break;
    if (shut[v]) continue;
    shut[v] = 1;
    const off = ends.get(v);
    if (off !== undefined && g0[v] + off * OFF < best) { best = g0[v] + off * OFF; last = v; }
    for (let e = g.first[v]; e < g.first[v + 1]; e++) {
      const w = g.to[e];
      if (shut[w]) continue;
      const d = g0[v] + cost[g.kind[e]] * dist(g.lat[v], g.lon[v], g.lat[w], g.lon[w]);
      if (d < g0[w]) { g0[w] = d; prev[w] = v; push(w, d + guess(w)); }
    }
  }
  if (last < 0) return null;
  const way: number[] = [];
  for (let v = last; v >= 0; v = prev[v]) way.push(v);
  way.reverse();
  const line: Line = [[a.lon, a.lat], ...way.map((v): [number, number] => [+g.lon[v].toFixed(3), +g.lat[v].toFixed(3)]), [b.lon, b.lat]];
  const km = lineKm(line);
  if (km > straight * 3 + 100) return null;
  if (mode === 'ferry') {
    // Only worth it if it really is a crossing, not a drive with a puddle in it.
    let sea = 0;
    for (let i = 1; i < way.length; i++) for (let e = g.first[way[i]]; e < g.first[way[i] + 1]; e++) if (g.to[e] === way[i - 1] && g.kind[e] === FERRY) { sea += dist(g.lat[way[i]], g.lon[way[i]], g.lat[way[i - 1]], g.lon[way[i - 1]]); break; }
    if (sea < km * 0.6) return null;
  }
  return line;
}
export const lineKm = (l: Line) => l.reduce((t, p, i) => (i ? t + dist(l[i - 1][1], l[i - 1][0], p[1], p[0]) : 0), 0);

/** Evenly spaced points along a line, so whatever moves along it keeps a steady speed. */
export function evenly(l: Line, n: number): { lat: number; lon: number }[] {
  const total = lineKm(l) || 1, out: { lat: number; lon: number }[] = [];
  let i = 1, done = 0, len = dist(l[0][1], l[0][0], l[1][1], l[1][0]);
  for (let k = 0; k <= n; k++) {
    const want = (k / n) * total;
    while (i < l.length - 1 && done + len < want) { done += len; i++; len = dist(l[i - 1][1], l[i - 1][0], l[i][1], l[i][0]); }
    const f = len ? Math.min(1, (want - done) / len) : 0, dl = ((l[i][0] - l[i - 1][0] + 540) % 360) - 180;
    out.push({ lat: l[i - 1][1] + (l[i][1] - l[i - 1][1]) * f, lon: l[i - 1][0] + dl * f });
  }
  return out;
}
