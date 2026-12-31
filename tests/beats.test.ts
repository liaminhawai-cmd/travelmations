import { describe, expect, it } from 'vitest';
import { analyse, atFeel, inSongs, join } from '../app/src/beats';
import { LANDS, buildTimeline } from '../app/src/timeline';
import { planOf, scoreOf, type Song } from '../app/src/music';
import type { Photo, Stop } from '../app/src/types';

const RATE = 22050;
/** Kick, snare, hats and a held chord at a known tempo, over hiss. */
function song(bpm: number, seconds: number, start = 0.3, quietUntil = 0) {
  const x = new Float32Array(seconds * RATE), step = 60 / bpm, truth: number[] = [];
  let seed = 7; const noise = () => ((seed = (seed * 16807) % 2147483647) / 1073741823.5) - 1;
  for (let i = 0; i < x.length; i++) x[i] = 0.02 * noise() + 0.05 * Math.sin((2 * Math.PI * 220 * i) / RATE);
  for (let k = 0; start + k * step < seconds; k++) {
    const t = start + k * step, at = Math.round(t * RATE), g = t < quietUntil ? 0.15 : 1;
    truth.push(t);
    for (let i = 0; i < 0.15 * RATE && at + i < x.length; i++) {
      const d = Math.exp(-i / (0.04 * RATE));
      x[at + i] += g * d * (k % 2 ? 0.35 * noise() : (k % 4 ? 0.5 : 0.9) * Math.sin((2 * Math.PI * 62 * i) / RATE));
    }
    const hat = at + Math.round((step / 2) * RATE);
    for (let i = 0; i < 0.03 * RATE && hat + i < x.length; i++) x[hat + i] += g * 0.12 * noise() * Math.exp(-i / 150);
  }
  return { x, truth };
}

describe('beat detection', () => {
  it.each([[84, 0.1], [100, 0.55], [128, 0.3], [150, 0.2]])('finds %d bpm, in time', (bpm, start) => {
    const { x, truth } = song(bpm, 40, start), a = analyse(x, RATE);
    expect(Math.abs(a.bpm - bpm)).toBeLessThan(1.2);
    const off = truth.slice(4, -4).map(t => Math.min(...a.beats.map(b => Math.abs(b.t - t))));
    expect(Math.max(...off)).toBeLessThan(0.04);
    const bars = a.beats.filter(b => b.bar).slice(1, -1), ones = truth.filter((_, i) => i % 4 === 0);
    expect(bars.filter(b => ones.some(t => Math.abs(t - b.t) < 0.05)).length / bars.length).toBeGreaterThan(0.9);
  });
  it('notices the drop', () => {
    const { x } = song(120, 40, 0, 20), a = analyse(x, RATE);
    const top = a.beats.reduce((m, b) => (b.lift > m.lift ? b : m));
    expect(Math.abs(top.t - 20)).toBeLessThan(2);
  });
  it('copes with silence and very short sound', () => {
    expect(analyse(new Float32Array(RATE * 5), RATE).duration).toBe(5);
    expect(() => analyse(new Float32Array(200), RATE)).not.toThrow();
  });
  it('halves and doubles', () => {
    const a = analyse(song(100, 20).x, RATE);
    expect(atFeel(a, 2).length).toBe(a.beats.length * 2 - 1);
    expect(Math.abs(atFeel(a, 0.5).length - a.beats.length / 2)).toBeLessThanOrEqual(1);
  });
});

describe('cutting to the beat', () => {
  const a = analyse(song(120, 30).x, RATE), score = join([a, a]);
  const stops = [[38, -9], [35, 135], [-45, 168]].map(([lat, lon], i) => ({ key: 's' + i, lat, lon, shown: Array.from({ length: 9 }, (_, j) => ({ size: 2, photo: { id: `${i}-${j}`, aspect: 1.5 } as Photo })) }) as unknown as Stop);
  const hits = (sync: number, speed = 1, offset = 0) => {
    const tl = buildTimeline(stops, { score, sync, speed, offset });
    return { tl, hits: tl.segs.flatMap(s => (s.kind === 'stop' ? s.spreads.flatMap(p => p.enter.map(e => p.t0 + e + p.settle * LANDS)) : [])) };
  };
  it.each([[0.1, 1, 0], [0.5, 1, 11], [0.8, 2, 0], [1, 0.5, 40]])('at %d, every photo lands on a beat or halfway', (sync, speed, offset) => {
    const { tl, hits: h } = hits(sync, speed, offset);
    const grid = tl.beats.flatMap((b, i) => (tl.beats[i + 1] ? [b.t, (b.t + tl.beats[i + 1].t) / 2] : [b.t]));
    expect(h.length).toBe(27);
    for (const t of h) expect(Math.min(...grid.map(g => Math.abs(g - t)))).toBeLessThan(1e-6);
    tl.segs.reduce((end, s) => { expect(s.t0).toBeCloseTo(end); expect(s.dur).toBeGreaterThan(0.5); return s.t0 + s.dur; }, 0);
    for (const s of tl.segs) if (s.kind === 'stop') s.spreads.forEach((p, i) => { expect(p.t0).toBeGreaterThanOrEqual((s.spreads[i - 1]?.t0 ?? s.t0) + (s.spreads[i - 1]?.dur ?? 0) - 1e-6); });
  });
  it('runs slower when peaceful and faster when dynamic', () => {
    expect(hits(0.1).tl.dur).toBeGreaterThan(hits(0.5).tl.dur * 1.1);
    expect(hits(0.5).tl.dur).toBeGreaterThan(hits(1).tl.dur * 1.2);
    expect(buildTimeline(stops, { score, sync: 0, speed: 1 }).dur).toBe(buildTimeline(stops).dur);
  });
  it('keeps time before the songs start and after they stop', () => {
    const once = { ...join([a]), back: null };
    for (const offset of [-20, 0, 12.3]) for (const speed of [0.5, 2]) {
      const tl = buildTimeline(stops, { score: once, sync: 0.5, speed, offset }), song = (t: number) => t / speed + offset;
      expect(tl.beats.length).toBeGreaterThan(20);
      tl.beats.slice(1).forEach((b, i) => { const gap = (b.t - tl.beats[i].t) / speed; expect(gap).toBeGreaterThan(0.3); expect(gap).toBeLessThan(0.7); });
      for (const b of tl.beats) expect(!!b.quiet).toBe(song(b.t) < a.beats[0].t - 1e-6 || song(b.t) > a.beats.at(-1)!.t + 1e-6);
    }
  });
});

describe('how many times songs play', () => {
  const a = analyse(song(120, 20).x, RATE), s = (plays?: number) => ({ ...a, name: '', blob: null!, feel: 1, plays }) as Song;
  it('orders them', () => {
    expect(planOf([s()])).toEqual({ order: [0], back: 0 });
    expect(planOf([s(1)], true)).toEqual({ order: [0], back: null });
    expect(planOf([s(3)])).toEqual({ order: [0, 0, 0], back: null });
    expect(planOf([s(2), s()])).toEqual({ order: [0, 0, 1], back: 0 });
    expect(planOf([s(2), s()], true)).toEqual({ order: [0, 0, 1], back: null });
    expect(planOf([s(), s(0), s()], true)).toEqual({ order: [0, 1], back: 1 });
  });
  it('goes back to the right place', () => {
    const w = scoreOf([s(), s(0)]);
    expect([w.length, w.back]).toEqual([40, 20]);
    expect(inSongs(w, 45)).toBeCloseTo(25); expect(inSongs(w, 65)).toBeCloseTo(25); expect(inSongs(w, 15)).toBe(15);
    expect(inSongs(scoreOf([s(1)], true), 21)).toBeNull();
  });
});

describe('songs that belong to somebody', () => {
  const s = (who?: string, plays?: number) => ({ name: '', duration: 10, bpm: 120, beats: [], blob: null as unknown as Blob, feel: 1, who, plays }) as Song;
  it('play for them alone, and the rest get the shared ones', () => {
    const all = [s(), s('a'), s(), s('a')];
    expect(planOf(all, false, 'a')).toEqual({ order: [1, 3], back: 0 });
    expect(planOf(all, false, 'b')).toEqual({ order: [0, 2], back: 0 });
    expect(planOf(all, false, null)).toEqual({ order: [0, 2], back: 0 });
    expect(scoreOf(all, false, 'a').length).toBe(20);
  });
  it('leave silence for the others when none are shared, unless nobody in particular is on', () => {
    expect(planOf([s('a')], false, 'b').order).toEqual([]);
    expect(planOf([s('a')], false, null).order).toEqual([0]);
    expect(planOf([s(), s('a', 1)], false, 'a')).toEqual({ order: [1], back: null });
  });
});
