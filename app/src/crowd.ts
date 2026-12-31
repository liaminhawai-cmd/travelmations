import { geoInterpolate } from 'd3-geo';
import { DAY } from './dates';
import { clamp, km } from './geo';
import type { Timeline } from './timeline';
import type { Stop } from './types';

/** The calendar as one person's run plays: pairs of seconds and dates, both only ever going up. */
export type Clock = [t: number, date: number][];
export function clockOf(stops: Stop[], tl: Timeline): Clock {
  const out: Clock = [];
  let last = -Infinity;
  const add = (t: number, d?: number) => { if (d === undefined && last === -Infinity) return; last = Math.max(last, d ?? last); out.push([t, last]); };
  for (const s of tl.segs) {
    if (s.kind === 'intro') { add(s.t0, stops[0]?.span?.[0]); add(s.t0 + s.dur); }
    else if (s.kind === 'stop') { add(s.t0, stops[s.stop].span?.[0]); add(s.t0 + s.dur, stops[s.stop].span?.[1]); }
    else if (s.kind !== 'fly') { add(s.t0); add(s.t0 + s.dur); }
  }
  return out;
}
const mix = (c: Clock, x: number, a: 0 | 1) => {
  const b = (1 - a) as 0 | 1;
  if (!c.length) return 0;
  let i = c.findIndex(k => k[a] >= x);
  if (i < 0) return c.at(-1)![b];
  if (!i || c[i][a] === c[i - 1][a]) return c[i][b];
  return c[i - 1][b] + ((x - c[i - 1][a]) / (c[i][a] - c[i - 1][a])) * (c[i][b] - c[i - 1][b]);
};
export const dateAt = (c: Clock, t: number) => mix(c, t, 0);
/** When a date comes up. Before it all began is -Infinity, after it ends is Infinity. */
export const timeAt = (c: Clock, date: number) => (!c.length || date > c.at(-1)![1] ? Infinity : date < c[0][1] ? -Infinity : mix(c, date, 1));

type At = { lat: number; lon: number };
export interface Track { /** Which of the leader's moves they shared, by the stop each left from. */ aboard: number[]; from: number; to: number; start: At; moves: { t0: number; t1: number; a: At; b: At; /** Everywhere gone through, ends included. */ way: At[]; /** In the same vehicle as the one being followed. */ ride?: boolean }[] }
const TRAVEL = 1.3, LEAST = 0.6;
/** How long somebody newly born is seen where they were born before going anywhere, or they seem to fall out of the sky. */
const SETTLE = 1.5;
/** A trip there and back is shown even when it is over in a blink: this long at the far end, and home at most this late. */
const PAUSE = 1, LATE = 5, DAYTRIP = 100;
/** Two people arriving in one place from another within this long, went together. */
const TOGETHER = 3 * DAY, near = (a: At, b: At) => km(a, b) < 25;

/** One more place on the way. Coming back to somewhere already passed drops the round trip, so what is left is short and every leg of it was really travelled. */
function onto(way: At[], s: At): At[] { const i = way.findIndex(p => near(p, s)); return i < 0 ? [...way, s] : [...way.slice(0, Math.max(1, i)), s]; }
/** A point part of the way along, by distance. */
export function along(way: At[], u: number): At {
  const far = way.slice(1).map((p, i) => km(way[i], p)), all = far.reduce((a, b) => a + b, 0);
  let left = clamp(u, 0, 1) * all, i = 0;
  while (i < far.length - 1 && left > far[i]) left -= far[i++];
  if (!all || way.length < 2) return way.at(-1)!;
  const [lon, lat] = geoInterpolate([way[i].lon, way[i].lat], [way[i + 1].lon, way[i + 1].lat])(clamp(left / (far[i] || 1), 0, 1));
  return { lat, lon };
}

/**
 * Where somebody in the background is all through another person's run. Each move takes about a second however long
 * it really took, arriving on the right date. When years go by in a moment, a flurry of moves becomes one, through the same places.
 */
export function trackOf(p: { stops: Stop[]; born?: number; died?: number }, clock: Clock, lead?: { stops: Stop[]; tl: Timeline }): Track | null {
  const stops = p.stops.filter(s => s.span);
  if (!stops.length || !clock.length) return null;
  // Shown from birth only if it is known where they lived then, not at the first place they took a photo.
  const from = timeAt(clock, Math.min((stops[0].lived ? p.born : undefined) ?? Infinity, stops[0].span![0])), to = p.died === undefined ? Infinity : timeAt(clock, p.died);
  if (from === Infinity || to === -Infinity) return null;
  let start: At = stops[0], latest = -Infinity, rode = 0;
  const legs = lead?.tl.segs.filter(s => s.kind === 'fly') ?? [];
  const moves: Track['moves'] = [], aboard: number[] = [];
  for (const s of stops.slice(1)) {
    latest = Math.max(latest, s.span![0]);
    const last = moves.at(-1), at0 = last?.b ?? start;
    const mate = legs.findIndex((l, i) => { const to = lead!.stops[l.to]; return i >= rode && !!to.span && !to.pan && Math.abs(to.span[0] - s.span![0]) <= TOGETHER && near(to, s) && near(lead!.stops[l.from], at0) && km(to, at0) > 3; });
    if (mate >= 0) {
      const l = legs[mate], t0 = l.t0, t1 = l.t0 + l.dur;
      rode = mate + 1;
      if (t1 > to) break;
      aboard.push(l.from);
      // Still catching up on a short trip when the next one leaves: that one matters more.
      while (moves.length > 1 && moves.at(-1)!.t0 >= t0) { const x = moves.pop()!; const y = moves.at(-1)!; y.b = x.b; for (const p of x.way.slice(1)) y.way = onto(y.way, p); }
      const last = moves.at(-1);
      if (last && last.t1 > t0) { last.t1 = Math.max(last.t0 + 0.01, t0); }
      moves.push({ t0, t1, a: at0, b: s, way: [at0, s], ride: true });
      continue;
    }
    const t1 = timeAt(clock, latest);
    if (t1 === Infinity || t1 > to) break;
    if (t1 <= Math.max(0, from)) { start = s; continue; }
    const at = at0;
    if (Math.abs(at.lat - s.lat) < 0.005 && Math.abs(at.lon - s.lon) < 0.005) continue;
    if (last && !last.ride && t1 < last.t1 + LEAST) {
      const t0 = last.t1 + PAUSE;
      if (near(last.a, s) && km(last.b, s) > DAYTRIP && t0 + TRAVEL - t1 < LATE && t0 + TRAVEL < to) moves.push({ t0, t1: t0 + TRAVEL, a: at, b: s, way: [at, s] });
      else { last.b = s; last.way = onto(last.way, s); }
      continue;
    }
    const born = !last && from > 0, t0 = Math.max(last?.t1 ?? (born ? from + SETTLE : 0), t1 - TRAVEL);
    moves.push({ t0, t1: Math.max(t1, t0 + (last ? LEAST : born ? TRAVEL : 0.3)), a: at, b: s, way: [at, s] });
  }
  // Longer over a longer way round, if nothing else was going on.
  moves.forEach((m, i) => { if (i && !m.ride && m.way.length > 2) m.t0 = Math.max(moves[i - 1].t1, Math.min(m.t0, m.t1 - Math.min(3, TRAVEL + 0.2 * (m.way.length - 2)))); });
  return { aboard, from, to, start, moves };
}
/** Where they are, how far through a move, and how much they are here at all: they come and go gently. */
export function whereAt(k: Track, t: number): { a: At; b: At; way: At[]; u: number; here: number; since: number; ride?: boolean } {
  const here = clamp((t - k.from) / 0.5, 0, 1) * clamp((k.to - t) / 1 + 1, 0, 1);
  let m: Track['moves'][0] | undefined;
  for (const x of k.moves) { if (x.t0 > t) break; m = x; }
  return m ? { a: m.a, b: m.b, way: m.way, u: clamp((t - m.t0) / Math.max(0.01, m.t1 - m.t0), 0, 1), here, since: t - m.t1, ride: m.ride } : { a: k.start, b: k.start, way: [k.start], u: 1, here, since: Infinity };
}

export interface Bubble { x: number; y: number; r: number; /** Stays where it is. */ fixed?: boolean }
/** Shuffles faces apart so none hides another, keeping each near its place and above it. Smooth, so nothing jumps. */
export function spread(b: Bubble[]): Bubble[] {
  const out = b.map((p, i) => (p.fixed ? { ...p } : { ...p, x: p.x + Math.cos(i * 2.4) * 1.5, y: p.y - Math.abs(Math.sin(i * 2.4)) * 1.5 }));
  for (let n = 0; n < 48; n++) {
    out.forEach((p, i) => { if (!p.fixed) { p.x += (b[i].x - p.x) * 0.03; p.y += (b[i].y - p.y) * 0.03; } });
    for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
      const p = out[i], q = out[j], dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 0.01, over = (p.r + q.r) * 0.97 - d;
      if (over <= 0 || (p.fixed && q.fixed)) continue;
      const k = over / d / (p.fixed || q.fixed ? 1 : 2);
      if (!p.fixed) { p.x -= dx * k; p.y -= dy * k; }
      if (!q.fixed) { q.x += dx * k; q.y += dy * k; }
    }
    out.forEach((p, i) => { if (!p.fixed) p.y = Math.min(p.y, b[i].y); });
  }
  return out;
}
