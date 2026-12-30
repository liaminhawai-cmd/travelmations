import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { DAY, HOUR } from '../app/src/dates';
import { loadWorld } from '../app/src/geography';
import { setPlaces } from '../app/src/places';
import { buildTimeline } from '../app/src/timeline';
import { buildTrip, leaveOut } from '../app/src/trip';
import type { Edits, Photo } from '../app/src/types';

beforeAll(async () => { setPlaces(readFileSync(new URL('../app/src/data/cities.txt', import.meta.url), 'utf8')); await loadWorld(); });
type At = [number, number];
const MEL: At = [-37.81, 144.96], TOK: At = [35.68, 139.69], KYO: At = [35.01, 135.77], FIJ: At = [-17.8, 177.4], LON: At = [51.51, -0.13], ROM: At = [41.9, 12.5], PAR: At = [48.86, 2.35];
let n = 0;
const D = (y: number, m: number, d = 1) => Date.UTC(y, m - 1, d, 10);
const shot = (t: number, [lat, lon]: At) => ({ id: 'q' + n++, name: 'x.jpg', t, wall: t, precision: 'exact', timeSource: 'exif', lat, lon, placeSource: 'exif', modified: 0, aspect: 1.5, score: 0, hash: '' }) as Photo;
const trip = (t: number, at: At, days = 6, perDay = 10) => Array.from({ length: days * perDay }, (_, i) => shot(t + Math.floor(i / perDay) * DAY + (i % perDay) * HOUR / 2, at));
/** A couple of photos every so often, as at home. */
const living = (from: number, to: number, at: At, every = 17) => { const out: Photo[] = []; for (let t = from; t < to; t += every * DAY) out.push(shot(t, at)); return out; };
const without = (home: Photo[], ...trips: Photo[][]) => [...home.filter(h => !trips.some(t => h.t! >= t[0].t! - DAY && h.t! <= t.at(-1)!.t! + DAY)), ...trips.flat()];
const none = (): Edits => ({ pick: {}, size: {}, stops: {} });
const names = (p: Photo[], e = none()) => buildTrip(p, e).stops.map(s => s.name);

const japan = trip(D(2016, 4), TOK, 8, 40), fiji = trip(D(2018, 7), FIJ), italy = trip(D(2020, 1), ROM);
const life = without(living(D(2015, 1), D(2021, 6), MEL), japan, fiji, italy);

describe('home', () => {
  it('goes back and forth', () => {
    expect(names(life)).toEqual(['Melbourne', 'Tokyo', 'Melbourne', 'Nadi', 'Melbourne', 'Rome', 'Melbourne']);
    const t = buildTrip(life, none());
    expect(t.homes.map(h => [h.name, h.from])).toEqual([['Melbourne', null]]);
    expect(t.stops.filter(s => s.home).every(s => s.shown.length > 0 && s.shown.length <= 3)).toBe(true);
    expect(t.stops.slice(1).every(s => s.by === 'plane')).toBe(true);
  });
  it('returns home between trips even with no photos from there', () => {
    const sparse = [...living(D(2015, 1), D(2015, 8), MEL), ...japan, ...fiji, ...italy], t = buildTrip(sparse, none());
    expect(t.stops.map(s => s.name)).toEqual(['Melbourne', 'Tokyo', 'Melbourne', 'Nadi', 'Melbourne', 'Rome', 'Melbourne']);
    expect(t.stops.map(s => s.photos.length > 0)).toEqual([true, true, false, true, false, true, false]);
    const tl = buildTimeline(t.stops);
    expect(tl.segs.every(s => s.dur > 0.5 && Number.isFinite(s.dur))).toBe(true);
  });
  it('keeps one trip in one piece', () => {
    const p = without(living(D(2015, 1), D(2018, 1), MEL), [...trip(D(2016, 4), TOK), ...trip(D(2016, 4, 8), KYO)]);
    expect(names(p)).toEqual(['Melbourne', 'Tokyo', 'Kyoto', 'Melbourne']);
  });
  it('tells two holidays in the same place apart', () => {
    expect(names(without(living(D(2015, 1), D(2019, 1), MEL), trip(D(2016, 7), FIJ), trip(D(2017, 7), FIJ)))).toEqual(['Melbourne', 'Nadi', 'Melbourne', 'Nadi', 'Melbourne']);
  });
  it('notices a move, and a visit back', () => {
    const paris = trip(D(2019, 5), PAR), visit = trip(D(2020, 2), MEL);
    const p = without([...living(D(2015, 1), D(2018, 3), MEL), ...living(D(2018, 3, 5), D(2021, 1), LON)], japan, paris, visit), t = buildTrip(p, none());
    expect(t.homes.map(h => h.name)).toEqual(['Melbourne', 'London']);
    expect(Math.abs(t.homes[1].from! - D(2018, 3, 5))).toBeLessThan(40 * DAY);
    expect(t.stops.map(s => s.name)).toEqual(['Melbourne', 'Tokyo', 'Melbourne', 'London', 'Paris', 'London', 'Melbourne', 'London']);
  });
  it('does not take a long trip for a move, or a single trip for a home', () => {
    const long = trip(D(2017, 3), KYO, 80, 5);
    expect(buildTrip(without(living(D(2015, 1), D(2019, 1), MEL), long), none()).homes.length).toBe(1);
    expect(names([...trip(D(2016, 4), TOK), ...trip(D(2016, 4, 8), KYO), ...trip(D(2016, 5), ROM)])).toEqual(['Tokyo', 'Kyoto', 'Rome']);
  });
  it('does what it is told', () => {
    const home = (at: At, name: string, from: number | null) => ({ from, lat: at[0], lon: at[1], name, country: 'X' });
    expect(names([...japan, ...fiji], { ...none(), homes: [home(MEL, 'Melbourne', null), home(LON, 'London', D(2017, 1))] })).toEqual(['Melbourne', 'Tokyo', 'Melbourne', 'London', 'Nadi', 'London']);
    expect(names(life, { ...none(), homes: [] }).length).toBeGreaterThan(3);
    const e = none(), t = buildTrip(life, e);
    leaveOut(e, t.stops[2]);
    expect(names(life, e)).toEqual(['Melbourne', 'Tokyo', 'Nadi', 'Melbourne', 'Rome', 'Melbourne']);
    e.joins = { [t.stops[1].key]: t.stops[0].key };
    expect(names(life, e)).toEqual(['Melbourne', 'Nadi', 'Melbourne', 'Rome', 'Melbourne']);
  });
  it('leaves a library that never left town alone', () => {
    const t = buildTrip(living(D(2015, 1), D(2016, 1), MEL), none());
    expect(t.stops.length).toBeGreaterThan(0);
    expect(t.stops[0].shown.length).toBeGreaterThan(3);
  });
});
