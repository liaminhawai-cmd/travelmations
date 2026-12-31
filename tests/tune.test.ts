import { describe, expect, it } from 'vitest';
import { drift } from '../app/src/drift';
import { cameraAt, layout, stopZooms } from '../app/src/camera';
import { buildTimeline, type Music } from '../app/src/timeline';
import { NORMAL, allAt, overall, syncAt, type Tune } from '../app/src/tune';
import type { Stop } from '../app/src/types';

const stops = ([[51.5, -0.1], [48.9, 2.3], [1.3, 103.8], [-37.8, 145]] as const).map(([lat, lon], i) => ({ key: 'k' + i, name: '', country: '', dates: '', lat, lon, density: 4, photos: [], by: 'plane', guessed: true, shown: Array.from({ length: 5 }, (_, j) => ({ photo: { id: `${i}-${j}`, aspect: 1.5 }, size: 2 })) }) as unknown as Stop);
const beats = Array.from({ length: 400 }, (_, i) => ({ t: i * 0.5, bar: i % 4 === 0, energy: 0.5, lift: 0 })), music = (sync: number): Music => ({ score: { beats, length: 200 }, sync, speed: 1 });
const L = layout(1280, 720, 120);
/** The sharpest zoom on screen, in e-foldings a second, and the widest swing from in to out. */
function motion(tune?: Tune, o: { quick?: boolean; sync?: number } = {}) {
  const tl = buildTimeline(stops, o.sync === undefined ? undefined : music(o.sync), { tune, quick: o.quick }), z = stopZooms(stops, o.quick, i => [0.03, 0.6, 0.05][i], tune), at = (t: number) => cameraAt(stops, z, tl, t, L);
  let rate = 0, lo = Infinity, hi = 0, jump = 0;
  for (const s of tl.segs) {
    if (s.kind !== 'fly') continue;
    for (let i = 0; i < 200; i++) { const a = at(s.t0 + (s.dur * i) / 200), b = at(s.t0 + (s.dur * (i + 1)) / 200 - 1e-6); rate = Math.max(rate, (Math.abs(Math.log(b.R / a.R)) * 200) / s.dur); lo = Math.min(lo, a.R); hi = Math.max(hi, a.R); }
    for (const e of [s.t0, s.t0 + s.dur]) jump = Math.max(jump, Math.abs(at(e - 1e-5).R / at(e + 1e-5).R - 1));
  }
  return { tl, rate, swing: hi / lo, jump };
}

describe('feel', () => {
  it('changes nothing in the middle', () => {
    for (const sync of [undefined, 0.5]) expect(motion(NORMAL, { sync }).tl.segs).toEqual(motion(undefined, { sync }).tl.segs);
    expect(motion(NORMAL).swing).toBe(motion().swing);
    expect(overall(NORMAL)).toBeCloseTo(0.5);
    for (const v of [0, 0.3, 1]) expect(overall(allAt(v))).toBeCloseTo(v);
  });
  it.each([[false], [true]])('goes from gentle to hard, without jumps (quick hops: %s)', quick => {
    const [calm, mid, hard] = [0, 0.5, 1].map(v => motion(allAt(v), { quick }));
    expect(mid.rate / calm.rate).toBeGreaterThan(1.8);
    expect(hard.rate / mid.rate).toBeGreaterThan(1.8);
    expect(hard.swing).toBeGreaterThan(mid.swing);
    expect(mid.swing).toBeGreaterThan(calm.swing);
    expect(calm.tl.dur).toBeGreaterThan(mid.tl.dur);
    expect(mid.tl.dur).toBeGreaterThan(hard.tl.dur);
    for (const m of [calm, mid, hard]) expect(m.jump).toBeLessThan(0.01);
  });
  it.each([['close', 'swing'], ['pull', 'swing'], ['travel', 'rate'], ['snap', 'rate']] as const)('%s does something by itself', (k, what) => {
    expect(motion({ ...NORMAL, [k]: 1 })[what]).toBeGreaterThan(motion({ ...NORMAL, [k]: 0 })[what] * 1.1);
  });
  it('keeps photos on the beat at any setting', () => {
    for (const v of [0, 0.25, 0.5, 0.75, 1]) for (const quick of [false, true]) {
      const { tl } = motion(allAt(v), { sync: syncAt(v), quick });
      let t = 0;
      for (const s of tl.segs) {
        expect(s.t0).toBeCloseTo(t); expect(s.dur).toBeGreaterThan(0.2); t = s.t0 + s.dur;
        if (s.kind === 'stop') for (const p of s.spreads) {
          expect(p.t0 + p.dur).toBeLessThanOrEqual(s.t0 + s.dur + 1e-6);
          for (const e of p.enter) { const hit = (p.t0 + e + p.settle / 2) * 4; expect(Math.abs(hit - Math.round(hit))).toBeLessThan(1e-6); }
        }
      }
    }
  });
});

it('brings the pictures level with the song without ever running backwards', () => {
  for (const [ahead, dt] of [[3, 0.016], [-3, 0.016], [8, 0.3], [-0.3, 0.3], [0.5, 0.5]]) {
    let a = ahead, t = 0;
    while (Math.abs(a) > 0.05 && t < 30) { const d = drift(a, dt); expect(dt + d).toBeGreaterThan(0); expect(Math.abs(d)).toBeLessThanOrEqual(Math.abs(a)); a -= d; t += dt; }
    expect(t).toBeLessThan(9);
  }
});
