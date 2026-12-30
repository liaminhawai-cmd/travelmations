/** States or towns as outlines. Made by scripts/build-areas.py. Kept flat, because there are half a million points. */
export interface Areas { pts: Int32Array; areas: { rings: [from: number, to: number][]; box: [number, number, number, number] }[][] }
/** One outline, as longitude and latitude, and a name to tell it apart. */
export interface Area { id: string; polys: number[][][][] }
export interface Within { state?: Area; town?: Area }
/** A state or town gone through on the way, and how far along it begins. */
export interface Pass { area: Area; town?: boolean; at: number; lon: number; lat: number }
const Q = 500;

export function decodeAreas(b: Uint8Array): Areas {
  let pts = new Int32Array(1 << 18), n = 0, i = 0, x = 0, y = 0;
  const varint = () => { let v = 0, m = 1, c; do { c = b[i++]; v += (c & 127) * m; m *= 128; } while (c & 128); return v; };
  const step = () => { const v = varint(); return v & 1 ? -(v + 1) / 2 : v / 2; };
  const areas: Areas['areas'] = [];
  while (i < b.length) areas.push(Array.from({ length: varint() }, () => {
    const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    const rings = Array.from({ length: varint() }, (): [number, number] => {
      const from = n, count = varint();
      if (n + count * 2 > pts.length) { const more = new Int32Array(pts.length * 2 + count * 2); more.set(pts); pts = more; }
      for (let j = 0; j < count; j++) { x += step(); y += step(); pts[n++] = x; pts[n++] = y; box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
      return [from, n];
    });
    return { rings, box };
  }));
  return { pts, areas };
}

const holds = (a: Areas, p: Areas['areas'][0][0], x: number, y: number) => {
  if (x < p.box[0] || x > p.box[2] || y < p.box[1] || y > p.box[3]) return false;
  let inside = false;
  for (const [from, to] of p.rings) for (let i = from, j = to - 2; i < to; j = i, i += 2) {
    const yi = a.pts[i + 1], yj = a.pts[j + 1];
    if (yi > y !== yj > y && x < ((a.pts[j] - a.pts[i]) * (y - yi)) / (yj - yi) + a.pts[i]) inside = !inside;
  }
  return inside;
};

/** Which area a place is in, or beside, up to `slack` km away. -1 if none. */
export function areaAt(a: Areas, lon: number, lat: number, slack: number): number {
  const x = lon * Q, y = lat * Q, squash = Math.cos((lat * Math.PI) / 180), far = (slack / 111) * Q;
  let best = -1, near = far;
  for (let i = 0; i < a.areas.length; i++) for (const p of a.areas[i]) {
    if (x < p.box[0] - far / squash || x > p.box[2] + far / squash || y < p.box[1] - far || y > p.box[3] + far) continue;
    if (holds(a, p, x, y)) return i;
    for (const [from, to] of p.rings) for (let j = from; j < to; j += 2) { const d = Math.hypot((a.pts[j] - x) * squash, a.pts[j + 1] - y); if (d < near) { near = d; best = i; } }
  }
  return best;
}
export const outline = (a: Areas, i: number): number[][][][] => a.areas[i].map(p => p.rings.map(([from, to]) => Array.from({ length: (to - from) / 2 }, (_, k) => [a.pts[from + k * 2] / Q, a.pts[from + k * 2 + 1] / Q])));

/** Drops detail too fine to see from a distance. */
export function thin(polys: number[][][][], degrees: number): number[][][][] {
  const out: number[][][][] = [];
  for (const rings of polys) {
    const less = rings.map(r => { let l = r[0]; return r.filter((p, i) => { if (i && i < r.length - 1 && Math.abs(p[0] - l[0]) + Math.abs(p[1] - l[1]) < degrees) return false; l = p; return true; }); }).filter((r, i) => r.length > 4 || (i === 0 && r.length === 4));
    if (less.length && less[0].length > 4) out.push(less);
  }
  return out.length ? out : polys;
}

/** Somewhere passed through: which one, how far along the way it begins (0 to 1), and a point well inside. */
export interface Crossed { i: number; at: number; lon: number; lat: number }
/**
 * Every area a line goes through for at least `least` km, in the order it gets to them. The shortest stretches
 * are left out because a road beside a border river strays over it on the map, though not on the ground.
 */
export function crossed(a: Areas, line: { lon: number; lat: number }[], stepKm: number, least: number): Crossed[] {
  const pts = line.map(p => [(((p.lon + 540) % 360) - 180) * Q, p.lat * Q] as const), box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of pts) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
  const near: [number, Areas['areas'][0][0]][] = [];
  a.areas.forEach((ps, i) => { for (const p of ps) if (p.box[0] <= box[2] && p.box[2] >= box[0] && p.box[1] <= box[3] && p.box[3] >= box[1]) near.push([i, p]); });
  const runs = new Map<number, number[]>();
  let last: (typeof near)[0] | undefined;
  pts.forEach(([x, y], n) => {
    if (!last || !holds(a, last[1], x, y)) last = near.find(([, p]) => holds(a, p, x, y));
    if (last) { const r = runs.get(last[0]); if (r) r.push(n); else runs.set(last[0], [n]); }
  });
  return [...runs].filter(([, r]) => r.length * stepKm >= least).map(([i, r]) => { const m = line[r[r.length >> 1]]; return { i, at: r[0] / Math.max(1, pts.length - 1), lon: m.lon, lat: m.lat }; });
}
