import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { DAY, HOUR } from '../app/src/dates';
import { findCountry, landmass, loadWorld } from '../app/src/geography';
import { setPlaces } from '../app/src/places';
import { buildTrip, leaveOut } from '../app/src/trip';
import type { Edits, Photo } from '../app/src/types';

let countries: Awaited<ReturnType<typeof loadWorld>>['countries'];
beforeAll(async () => { setPlaces(readFileSync(new URL('../app/src/data/cities.txt', import.meta.url), 'utf8')); countries = (await loadWorld()).countries; });
const T0 = Date.UTC(2024, 4, 3, 9);
type At = [number, number];
const stay = (id: string, count: number, day: number, at: At) => Array.from({ length: count }, (_, i) => ({
  id: id + i, name: 'x.jpg', t: T0 + day * DAY + i * HOUR / 2, wall: T0 + day * DAY + i * HOUR / 2, precision: 'exact', timeSource: 'exif', lat: at[0], lon: at[1], placeSource: 'exif', modified: 0, aspect: 1.5, score: 0, hash: '',
}) as Photo);
const none = (): Edits => ({ pick: {}, size: {}, stops: {} });
const MEL: At = [-37.81, 144.96], GEE: At = [-38.15, 144.36], BAL: At = [-37.56, 143.85], SYD: At = [-33.87, 151.21], DEV: At = [-41.18, 146.35], AKL: At = [-36.85, 174.76], BAR: At = [41.39, 2.17], PAR: At = [48.86, 2.35], NOR: At = [-36.0, 145.0];
const names = (p: Photo[], e = none()) => buildTrip(p, e).stops.map(s => s.name);

describe('transport', () => {
  const by = (a: At, b: At, days = 2) => buildTrip([...stay('a', 5, 0, a), ...stay('b', 5, days, b)], none()).stops[1].by;
  it('guesses', () => {
    expect(by(MEL, BAL)).toBe('car');
    expect(by(MEL, SYD)).toBe('plane');
    expect(by(MEL, AKL)).toBe('plane');
    expect(by(MEL, DEV)).toBe('plane');
    expect(by(BAR, PAR)).toBe('plane');
    expect(by([-41.29, 174.0], [-41.29, 174.78])).toBe('ferry');
    // 330 km in under an hour was not a drive.
    const a = stay('a', 5, 0, MEL), b = stay('b', 5, 0, [-35.28, 149.13]).map(p => ({ ...p, t: p.t! + 3 * HOUR, wall: p.wall! + 3 * HOUR }));
    expect(buildTrip([...a, ...b], none()).stops[1].by).toBe('plane');
  });
  it('keeps your choice, until the stop is inside another', () => {
    const p = [...stay('n', 5, 0, SYD), ...stay('a', 5, 2, MEL), ...stay('b', 5, 3, GEE)], e = none();
    e.legs = { b0: 'train' };
    let s = buildTrip(p, e).stops;
    expect(s.map(x => x.by).slice(1)).toEqual(['plane', 'train']);
    expect(s[2].guessed).toBe(false);
    e.joins = { b0: 'a0' };
    s = buildTrip(p, e).stops;
    expect(s.length).toBe(2);
    expect(s[1].by).toBe('plane');
  });
});

describe('grouping', () => {
  const photos = [...stay('m', 9, 0, MEL), ...stay('g', 5, 2, GEE), ...stay('b', 5, 4, BAL), ...stay('s', 5, 6, SYD)];
  it('groups, chains and comes out whole', () => {
    expect(names(photos).length).toBe(4);
    const e = none();
    e.joins = { g0: 'm0', b0: 'm0' };
    const t = buildTrip(photos, e);
    expect(t.stops.length).toBe(2);
    expect(t.stops[0].name).toBe('Melbourne');
    expect(t.stops[0].photos.length).toBe(19);
    leaveOut(e, t.stops[0]);
    expect(names(photos, e)).toEqual(['Sydney']);
  });
  it('does not slide onto another stop when the one it was grouped with goes', () => {
    const e = none();
    e.joins = { b0: 'g0' }; e.stops = { g0: { include: false } };
    expect(names(photos, e).length).toBe(3);
  });
  it('groups by distance', () => {
    const suburbs = [[-37.95, 145.15], [-37.74, 144.8], [-37.7, 144.77], [-38.07, 145.12]].flatMap((at, i) => stay('u' + i, 5, i, at as At));
    expect(names(suburbs).length).toBeGreaterThan(1);
    expect(names(suburbs, { ...none(), reach: 60 })).toEqual(['Melbourne']);
    expect(buildTrip(photos, { ...none(), reach: 150 }).stops.length).toBeLessThan(4);
  });
});

it('finds countries and islands, coast included', () => {
  const at = (p: At) => findCountry(countries, p[1], p[0])?.id.split('|')[1];
  expect([MEL, AKL, BAR, PAR, [1.29, 103.85], [-17.8, 177.4], [22.3, 114.17]].map(p => at(p as At))).toEqual(['Australia', 'New Zealand', 'Spain', 'France', 'Singapore', 'Fiji', 'Hong Kong']);
  expect(findCountry(countries, -150, 0)).toBeNull();
  expect(landmass(MEL[1], MEL[0])).toBe(landmass(NOR[1], NOR[0]));
});
