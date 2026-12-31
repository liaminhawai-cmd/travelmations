import type { Beat, Score } from './beats';
import { angle, clamp, EARTH_KM, km } from './geo';
import { NORMAL, times, type Tune } from './tune';
import type { Photo, Size, Stop } from './types';

export interface Shown { photo: Photo; size: Size }
export interface Spread {
  t0: number; dur: number; items: Shown[];
  /** When each photo sets off, from t0, and how long it takes to arrive. */
  enter: number[]; settle: number; leave: number;
}
export type Seg =
  | { kind: 'intro' | 'outro'; t0: number; dur: number }
  /** The globe laid out flat, with everywhere so far on it. The last one stays flat. */
  | { kind: 'unfold'; t0: number; dur: number; stop: number; words: string; last: boolean }
  | { kind: 'fly'; t0: number; dur: number; from: number; to: number }
  | { kind: 'stop'; t0: number; dur: number; stop: number; spreads: Spread[] };
export interface Timeline {
  segs: Seg[]; dur: number;
  /** Beats in timeline seconds, and how hard to follow them (0 to 1). */
  beats: Beat[]; sync: number;
  quick?: boolean; tune?: Tune;
}
export interface Style { unfold?: boolean; quick?: boolean; tune?: Tune }
/** What the feel sliders do to times. */
const paces = ({ travel, hold, snap }: Tune = NORMAL) => ({ go: times(travel, 0.5), stay: times(hold, 2.2), ease: times(snap, 0.55) });
export const UNFOLD = 3, FLAT = 6;
const decade = (s?: Stop) => (s?.span ? Math.floor(new Date(s.span[0]).getUTCFullYear() / 10) * 10 : NaN);
/** What to call the ten years that end at this stop, if they do. */
const tenYears = (stops: Stop[], i: number) => (decade(stops[i + 1]) > decade(stops[i]) ? `The ${decade(stops[i])}s` : null);
const HOP = 1.4, REST = 0.6;
/** Music to cut to. Offset is where the music is when the trip starts. */
export interface Music { score: Score; sync: number; speed: number; offset?: number }

export const WEIGHT: Record<Size, number> = { 1: 0.4, 2: 1, 3: 2.6, 4: 5 };
const ROOM = 5.7, MOST = 6;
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

export const spreadTime = (n: number, stay = 1, ease = 1) => (SETTLE + STAGGER * (n - 1) + LEAVE) * ease + (1.9 + 0.38 * n) * stay;

/** Nobody is travelling, so there is only the distance to cover. */
const panTime = (a: Stop, b: Stop) => clamp(0.8 + km(a, b) / 7000, 0.8, 2.4);
const THROUGH = 0.15;
const flyTime = (a: Stop, b: Stop) => {
  const d = angle(a.lat, a.lon, b.lat, b.lon) * EARTH_KM;
  const back = b.home ? 0.75 : 1;
  return b.by === 'none' ? 1.4 : back * (!b.by || b.by === 'plane' ? clamp(2 + d / 2800, 2.1, 5.6) : clamp(2.6 + d / 220, 2.6, 7));
};

export function buildTimeline(stops: Stop[], music?: Music, style: Style = {}): Timeline {
  if (!stops.length) return { segs: [], dur: 0, beats: [], sync: 0 };
  if (music && music.sync > 0 && music.score.beats.length > 8) return onTheBeat(stops, music, style);
  const segs: Seg[] = [], { go, stay, ease } = paces(style.tune);
  let t = 0;
  const add = (s: Seg) => { segs.push(s); t += s.dur; };
  add({ kind: 'intro', t0: 0, dur: 3.2 });
  stops.forEach((stop, i) => {
    if (i) add({ kind: 'fly', t0: t, dur: (stop.pan ? panTime(stops[i - 1], stop) : style.quick ? HOP : flyTime(stops[i - 1], stop)) * go, from: i - 1, to: i });
    if (stop.pan === 'through') { add({ kind: 'stop', t0: t, dur: THROUGH, stop: i, spreads: [] }); return; }
    let u = t + ARRIVE;
    const spreads = paginate(stop.shown).map(items => {
      const s: Spread = { t0: u, dur: spreadTime(items.length, stay, ease), items, enter: items.map((_, i) => i * STAGGER * ease), settle: SETTLE * ease, leave: LEAVE * ease };
      u += s.dur;
      return s;
    });
    add({ kind: 'stop', t0: t, dur: spreads.length ? u - t + 0.15 : (style.quick ? REST : ARRIVE + (stop.home && !stop.lived ? 1.2 : 1.9)) * stay, stop: i, spreads });
    const ten = style.unfold && tenYears(stops, i);
    if (ten) add({ kind: 'unfold', t0: t, dur: UNFOLD * 2 + FLAT, stop: i, words: ten, last: false });
  });
  add({ kind: 'outro', t0: t, dur: 5 });
  if (style.unfold) add({ kind: 'unfold', t0: t, dur: UNFOLD + FLAT, stop: stops.length - 1, words: '', last: true });
  return { segs, dur: t, beats: [], sync: 0, quick: style.quick, tune: style.tune };
}

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** A photo easing in looks landed this far through its move, so this is the moment put on the beat. */
export const LANDS = 0.5;

/** The playlist's beats, going round as often as needed, in timeline seconds. */
function* beatRun({ score: { beats, length, back = 0 }, speed, offset = 0 }: Music): Generator<Beat> {
  const first = beats[0].t, last = beats.at(-1)!.t, gap = (last - first) / (beats.length - 1);
  const quiet = (at: number, k: number): Beat => ({ t: (at - offset) * speed, bar: k % 4 === 0, quiet: true, energy: 0, lift: 0 });
  // Before the first song and after the last, keep counting at the same pace.
  if (offset < 0) for (let k = Math.floor((first - offset) / gap); k > 0; k--) yield quiet(first - k * gap, k);
  for (let lap = 0; ; lap++) {
    for (const b of beats) {
      if (lap && b.t < back!) continue;
      const t = (b.t + lap * (length - (back ?? 0)) - offset) * speed;
      if (t >= 0) yield { ...b, t };
    }
    if (back === null) break;
  }
  for (let k = 1; ; k++) { const b = quiet(last + k * gap, k); if (b.t >= 0) yield b; }
}

/**
 * The same trip cut to music. Low sync: changes fall on bars and photos drift in every second beat.
 * High sync: a photo a beat, quick moves, shorter holds, and landings pulled towards the song's lifts.
 */
function onTheBeat(stops: Stop[], music: Music, style: Style): Timeline {
  const { sync } = music, run = beatRun(music), beats: Beat[] = [];
  const upTo = (t: number) => { while (!beats.length || beats.at(-1)!.t < t) beats.push(run.next().value as Beat); };
  const { go, stay, ease } = paces(style.tune);
  const pace = mix(1.25, 0.6, sync) * stay, settle = mix(1.2, 0.34, sync) * ease, leave = mix(0.7, 0.24, sync) * ease;
  const calm = sync < 0.34, brisk = sync >= 0.67;

  /** The best beat near `want`, never before `least`. */
  const pick = (want: number, least: number, bars: boolean, reachFor = 0): number => {
    upTo(want + 12);
    let best = -1, cost = Infinity;
    for (let i = 0; i < beats.length; i++) {
      const b = beats[i];
      if (b.t < least || (bars && !b.bar)) continue;
      const c = Math.abs(b.t - want) - (b.lift * reachFor);
      if (c < cost) { cost = c; best = i; }
      if (b.t > want + 10 && best >= 0) break;
    }
    return best >= 0 ? best : beats.length - 1;
  };

  const segs: Seg[] = [];
  let t = 0;
  const until = (end: number, s: Record<string, unknown>) => { segs.push({ t0: t, dur: end - t, ...s } as Seg); t = end; };
  until(beats[pick(3.2 * mix(1.25, 0.6, sync), 1.8, true)].t, { kind: 'intro' });
  stops.forEach((stop, i) => {
    // Moving across to somebody else waits for no beat, so the travelling can land on one.
    if (i && stop.pan === 'through') { until(t + panTime(stops[i - 1], stop) * go, { kind: 'fly', from: i - 1, to: i }); until(t + THROUGH, { kind: 'stop', stop: i, spreads: [] }); return; }
    if (i) {
      const want = (style.quick ? HOP : flyTime(stops[i - 1], stop) * mix(1.2, 0.75, sync)) * go;
      until(beats[pick(t + want, t + (style.quick ? 0.8 : 1.3) * Math.min(1, go), !style.quick, want * 0.6 * sync)].t, { kind: 'fly', from: i - 1, to: i });
    }
    const spreads: Spread[] = [];
    let u = t + 0.1;
    for (const items of paginate(stop.shown)) {
      const first = pick(u + settle * LANDS + (spreads.length ? 0.05 : 0.35), u + settle * LANDS, calm && !spreads.length);
      let k = first, half = false;
      const hits = items.map((_, j) => {
        if (j) {
          upTo(beats[k].t + 8);
          const gap = beats[k + 1].t - beats[k].t;
          // Loud and fast: two photos a beat. Calm, or a very quick song: one every second beat.
          if (sync >= 0.85 && beats[k].energy > 0.6 && gap > 0.44 && !half) { half = true; return beats[k].t + gap / 2; }
          half = false;
          k += calm || (gap < 0.36 && !brisk) ? 2 : 1;
        }
        return beats[k].t;
      });
      const lands = hits.at(-1)!, hold = (1.3 + 0.38 * items.length) * pace;
      upTo(lands + hold + 12);
      const off = beats[pick(lands + hold, lands + settle * (1 - LANDS) + 0.3, !brisk)].t;
      const t0 = hits[0] - settle * LANDS;
      spreads.push({ t0, dur: off + leave - t0, items, enter: hits.map(h => h - settle * LANDS - t0), settle, leave });
      u = off + leave;
    }
    if (!spreads.length) u = beats[style.quick ? pick(t + REST * stay, t + 0.3, false) : pick(t + (stop.home && !stop.lived ? 1.8 : 2.5) * pace, t + 0.9, true)].t - 0.1;
    until(u + 0.1, { kind: 'stop', stop: i, spreads });
    const ten = style.unfold && tenYears(stops, i);
    if (ten) until(beats[pick(t + UNFOLD * 2 + FLAT, t + UNFOLD * 2 + 2, true)].t, { kind: 'unfold', stop: i, words: ten, last: false });
  });
  until(beats[pick(t + 5, t + 4, true)].t, { kind: 'outro' });
  if (style.unfold) until(beats[pick(t + UNFOLD + FLAT, t + UNFOLD + 3, true)].t, { kind: 'unfold', stop: stops.length - 1, words: '', last: true });
  return { segs, dur: t, beats: beats.filter(b => b.t <= t), sync, quick: style.quick, tune: style.tune };
}

export function segAt(tl: Timeline, t: number): Seg {
  return tl.segs.find(s => t < s.t0 + s.dur) ?? tl.segs.at(-1)!;
}
/** The moment every photo of a page has settled: where the editor parks the playhead. */
export const settled = (s: Spread) => s.t0 + s.settle + s.enter.at(-1)! + 0.02;
export function findPhoto(tl: Timeline, id: string): number | null {
  for (const s of tl.segs) if (s.kind === 'stop') for (const p of s.spreads) if (p.items.some(i => i.photo.id === id)) return settled(p);
  return null;
}
