import { angle, clamp, EARTH_KM } from './geo';
import type { Photo, Size, Stop } from './types';

export interface Shown { photo: Photo; size: Size }
export interface Spread { t0: number; dur: number; items: Shown[] }
export type Seg =
  | { kind: 'intro' | 'outro'; t0: number; dur: number }
  | { kind: 'fly'; t0: number; dur: number; from: number; to: number }
  | { kind: 'stop'; t0: number; dur: number; stop: number; spreads: Spread[] };
export interface Timeline { segs: Seg[]; dur: number }

export const WEIGHT: Record<Size, number> = { 1: 0.45, 2: 1, 3: 2.2, 4: 5 };
const ROOM = 5.3, MOST = 6;
export const STAGGER = 0.18, SETTLE = 0.9, LEAVE = 0.55, ARRIVE = 0.7;

/** Splits a stop's photos into pages: small photos share, a full-size one gets its own. */
export function paginate(shown: Shown[]): Shown[][] {
  const pages: Shown[][] = [];
  let page: Shown[] = [], used = 0;
  const flush = () => { if (page.length) pages.push(page); page = []; used = 0; };
  for (const s of shown) {
    const w = WEIGHT[s.size];
    if (s.size === 4) { flush(); pages.push([s]); continue; }
    if (used + w > ROOM || page.length >= MOST) flush();
    page.push(s);
    used += w;
  }
  flush();
  // Rather 4 and 3 than 5 and a lonely 2.
  for (let i = 1; i < pages.length; i++) {
    const a = pages[i - 1], b = pages[i];
    if (a.some(s => s.size === 4) || b.some(s => s.size === 4)) continue;
    while (a.length - b.length > 1) b.unshift(a.pop()!);
  }
  return pages;
}

export const spreadTime = (n: number) => SETTLE + STAGGER * (n - 1) + 1.9 + 0.38 * n + LEAVE;

export function buildTimeline(stops: Stop[]): Timeline {
  const segs: Seg[] = [];
  let t = 0;
  const add = (s: Seg) => { segs.push(s); t += s.dur; };
  if (!stops.length) return { segs, dur: 0 };
  add({ kind: 'intro', t0: 0, dur: 3.2 });
  stops.forEach((stop, i) => {
    if (i) {
      const a = stops[i - 1];
      const dist = angle(a.lat, a.lon, stop.lat, stop.lon) * EARTH_KM;
      add({ kind: 'fly', t0: t, dur: clamp(2 + dist / 2800, 2.1, 5.6), from: i - 1, to: i });
    }
    let u = t + ARRIVE;
    const spreads = paginate(stop.shown).map(items => {
      const s = { t0: u, dur: spreadTime(items.length), items };
      u += s.dur;
      return s;
    });
    add({ kind: 'stop', t0: t, dur: u - t + 0.15, stop: i, spreads });
  });
  add({ kind: 'outro', t0: t, dur: 5 });
  return { segs, dur: t };
}

export function segAt(tl: Timeline, t: number): Seg {
  return tl.segs.find(s => t < s.t0 + s.dur) ?? tl.segs.at(-1)!;
}
/** The moment every photo of a page has settled: where the editor parks the playhead. */
export const settled = (s: Spread) => s.t0 + SETTLE + STAGGER * (s.items.length - 1) + 0.05;
export function findPhoto(tl: Timeline, id: string): number | null {
  for (const s of tl.segs) if (s.kind === 'stop') for (const p of s.spreads) if (p.items.some(i => i.photo.id === id)) return settled(p);
  return null;
}
