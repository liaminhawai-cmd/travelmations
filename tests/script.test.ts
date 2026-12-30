import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { cameraAt, layout, stopZooms } from '../app/src/camera';
import { loadWorld } from '../app/src/geography';
import { setPlaces } from '../app/src/places';
import { match } from '../app/src/script';
import { UNFOLD, buildTimeline } from '../app/src/timeline';
import { buildTrip, leaveOut } from '../app/src/trip';
import { seal, unseal } from '../app/src/vault';
import type { Edits, Photo, Step } from '../app/src/types';

beforeAll(async () => { setPlaces(readFileSync(new URL('../app/src/data/cities.txt', import.meta.url), 'utf8')); await loadWorld(); });
const AT: Record<string, [number, number]> = { Oslo: [59.91, 10.75], Bergen: [60.39, 5.32], Rome: [41.89, 12.48], Naples: [40.85, 14.27] };
const steps: Step[] = ([['Oslo', 1988], ['Bergen', 1988], ['Oslo', 1988], ['Rome', 1995], ['Naples', 1995], ['Rome', 1995], ['Oslo', 1995], ['Bergen', 2003]] as [string, number][])
  .map(([name, year], i) => ({ id: 's' + i, name, year, lat: AT[name][0], lon: AT[name][1], by: i === 3 || i === 6 ? 'plane' : 'train', note: `${year}: ${name}`, ...(i === 1 ? { path: [[10.75, 59.91], [8, 60.5], [5.32, 60.39]] as [number, number][] } : {}) }));
const edits = (more: Partial<Edits> = {}): Edits => ({ pick: {}, size: {}, stops: {}, script: steps, ...more });
const shot = (id: string, place: string, when: string, n = 1): Photo[] => Array.from({ length: n }, (_, i) => { const t = Date.parse(when) + i * 3600_000; return { id: id + i, name: id, t, wall: t, precision: 'exact', timeSource: 'exif', placeSource: 'exif', lat: AT[place]?.[0] ?? 48.86, lon: AT[place]?.[1] ?? 2.35, modified: t, aspect: 1.5, score: 1, hash: '' } as Photo; });

describe('a journey written in advance', () => {
  it('plays with no photos, by the given ways', () => {
    const t = buildTrip([], edits());
    expect(t.stops.map(s => s.name)).toEqual(steps.map(s => s.name));
    expect(t.stops.map(s => s.by).slice(1)).toEqual(steps.map(s => s.by).slice(1));
    expect(t.stops[1].traced).toBe(true);
    expect(t.stops[3].dates).toBe('1995');
  });
  it('opens photos at the right visit when a place comes up more than once', () => {
    const t = buildTrip([...shot('a', 'Rome', '1995-05-02'), ...shot('b', 'Naples', '1995-05-05'), ...shot('c', 'Rome', '1995-05-09'), ...shot('d', 'Oslo', '1988-02-01')], edits());
    expect(t.stops.map(s => s.photos.map(p => p.id).join())).toEqual(['d0', '', '', 'a0', 'b0', 'c0', '', '']);
  });
  it('adds places that were not on the list, in between, and leaves passing ones out', () => {
    const t = buildTrip([...shot('p', 'Paris', '1999-06-01', 8), ...shot('q', 'Paris', '1991-06-01', 1), ...Array.from({ length: 6 }, (_, i) => shot('o' + i, i % 2 ? 'Rome' : 'Naples', `1995-0${i + 1}-02`)).flat()], edits());
    expect(t.stops.map(s => s.name).slice(6)).toEqual(['Oslo', 'Paris', 'Bergen']);
    expect(t.quiet.map(s => s.name)).toEqual(['Paris']);
    expect(t.stops.at(-1)!.traced).toBeUndefined();
  });
  it('drops the drawn line when the way changes or the stop before goes', () => {
    expect(buildTrip([], edits({ legs: { s1: 'plane' } })).stops[1].path).toBeUndefined();
    const e = edits(); leaveOut(e, buildTrip([], e).stops[0]);
    const t = buildTrip([], e);
    expect(t.stops).toHaveLength(7);
    expect(t.stops[0].path).toBeUndefined();
  });
  it('matches out of order places by year', () => {
    const v = (p: string, d: string) => ({ lat: AT[p][0], lon: AT[p][1], from: Date.parse(d), to: Date.parse(d), weight: 5 });
    expect(match([v('Oslo', '1995-01-05'), v('Naples', '1995-03-01'), v('Rome', '1995-04-01')], steps)).toEqual([6, 4, 5]);
    expect(match([v('Rome', '1980-04-01')], steps)).toEqual([-1]);
  });
});

describe('unfolding', () => {
  const t = () => buildTrip([], edits()).stops;
  it('comes after every ten years and at the end, and only if asked', () => {
    const un = buildTimeline(t(), undefined, { unfold: true }).segs.filter(s => s.kind === 'unfold');
    expect(un.map(s => s.kind === 'unfold' && s.words)).toEqual(['The 1980s', 'The 1990s', '']);
    expect(buildTimeline(t()).segs.some(s => s.kind === 'unfold')).toBe(false);
  });
  it('moves without a jump', () => {
    for (const quick of [false, true]) {
      const stops = t(), tl = buildTimeline(stops, undefined, { unfold: true, quick }), L = layout(1280, 720, 120), z = stopZooms(stops, quick, () => 0.2);
      const g = { follow: () => null, stray: () => 0.2, fit: () => ({ lon: 10, lat: 50, x: 44, y: 31 }) };
      const at = (s: number) => cameraAt(stops, z, tl, s, L, g);
      for (const s of tl.segs.slice(1)) { const a = at(s.t0 - 1e-4), b = at(s.t0 + 1e-4); expect(Math.abs(a.lat - b.lat) + Math.abs(a.lon - b.lon) + Math.abs(a.R / b.R - 1) + Math.abs(a.cx - b.cx) / 100, s.kind).toBeLessThan(0.05); }
      const u = tl.segs.find(s => s.kind === 'unfold')!;
      expect(at(u.t0 + UNFOLD + 1).flat).toBe(1);
    }
  });
});

describe('the vault', () => {
  it('opens with the right words, however they are typed, and nothing else', async () => {
    const shut = await seal({ secret: 'Trondheim' }, 'Kari', 'Fjord 1901');
    expect(Buffer.from(shut).includes('Trondheim')).toBe(false);
    expect(await unseal(shut, 'kari', 'fjord1901')).toEqual({ secret: 'Trondheim' });
    expect(await unseal(shut, 'Kari', 'Fjord 1902')).toBeNull();
    expect(await unseal(shut, 'Ola', 'Fjord 1901')).toBeNull();
  });
});
