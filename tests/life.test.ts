import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { DAY } from '../app/src/dates';
import { loadWorld } from '../app/src/geography';
import { moveIn, paint } from '../app/src/home';
import { nameFor, placeLabel, search, setPlaces } from '../app/src/places';
import { buildTimeline } from '../app/src/timeline';
import { buildTrip } from '../app/src/trip';
import type { Edits, Home, Photo, Stay } from '../app/src/types';

beforeAll(async () => { setPlaces(readFileSync(new URL('../app/src/data/cities.txt', import.meta.url), 'utf8')); await loadWorld(); });
const Y = (y: number, m = 1) => ({ t: Date.UTC(y, m - 1, 1) });
const town = (name: string, lat: number, lon: number) => ({ name, country: 'Australia', lat, lon });
const GEE = town('Geelong', -38.15, 144.36), BAL = town('Ballarat', -37.56, 143.85), MEL = town('Melbourne', -37.81, 144.96);
const said = (h: Home[]) => h.map(x => `${x.open ? 'open' : x.none ? 'none' : x.name} ${x.from === null ? 'start' : new Date(x.from).getUTCFullYear()}`);
const childhood = () => paint(paint(paint([], GEE, null, Y(1994)), BAL, Y(1994), Y(2003)), MEL, Y(2003), null);
const stay = (id: string, label: string, lat: number, lon: number, y: number, m: number, days = 7): Stay => ({ id, label, lat, lon, from: Date.UTC(y, m - 1, 5), to: Date.UTC(y, m - 1, 5) + days * DAY, precision: 'month' });
const life = (more: Partial<Edits> = {}): Edits => ({ pick: {}, size: {}, stops: {}, born: Date.UTC(1987, 5, 9), homes: childhood(), ...more });
const BALI = stay('s1', 'Denpasar, Indonesia', -8.65, 115.22, 1999, 7), APOLLO = stay('s2', 'Apollo Bay, Australia', -38.76, 143.67, 1990, 1);

describe('painting homes', () => {
  it('fills in a childhood in order, leaving a gap to fill as it goes', () => {
    expect(said(paint([], GEE, null, Y(1994)))).toEqual(['Geelong start', 'open 1994']);
    expect(said(childhood())).toEqual(['Geelong start', 'Ballarat 1994', 'Melbourne 2003']);
  });
  it('goes underneath a guess without losing it', () => {
    const guess: Home[] = [{ ...MEL, from: null }];
    expect(said(paint(guess, GEE, null, Y(1994)))).toEqual(['Geelong start', 'Melbourne 1994']);
    expect(said(paint(guess, GEE, Y(2000), Y(2002)))).toEqual(['Melbourne start', 'Geelong 2000', 'Melbourne 2002']);
    expect(said(paint(guess, MEL, Y(2000), Y(2002)))).toEqual(['Melbourne start']);
  });
  it('needs only when you moved in, in any order', () => {
    const add = (h: Home[], t: typeof MEL, from: { t: number } | null) => moveIn(h, null, t, from).homes!;
    const h = add(add(add([], GEE, null), MEL, Y(2003)), BAL, Y(1994));
    expect(said(h)).toEqual(['Geelong start', 'Ballarat 1994', 'Melbourne 2003']);
    expect(said(moveIn(h, 1, BAL, Y(1996)).homes!)).toEqual(['Geelong start', 'Ballarat 1996', 'Melbourne 2003']);
    expect(said(moveIn(h, 1, BAL, Y(2010)).homes!)).toEqual(['Geelong start', 'Melbourne 2003', 'Ballarat 2010']);
    expect(said(moveIn(h, 0, MEL, null).homes!)).toEqual(['Melbourne start', 'Ballarat 1994', 'Melbourne 2003']);
  });
  it('asks only when two homes start together', () => {
    const guess: Home[] = [{ ...MEL, from: null }];
    expect(moveIn(guess, null, GEE, null).clash?.name).toBe('Melbourne');
    expect(said(moveIn(guess, null, GEE, null, Y(1994)).homes!)).toEqual(['Geelong start', 'Melbourne 1994']);
    expect(moveIn(childhood(), null, MEL, Y(1994)).clash?.name).toBe('Ballarat');
    expect(said(moveIn(paint([], GEE, null, Y(1994)), null, BAL, Y(1994)).homes!)).toEqual(['Geelong start', 'Ballarat 1994']);
  });
});

describe('finding a town', () => {
  const names = (q: string, used: { lat: number; lon: number; label: string }[] = []) => search(q, '', 7, used).map(p => placeLabel(p));
  it('knows suburbs and small towns, and which state', () => {
    expect(names('Werribee')[0]).toBe('Werribee, Victoria, Australia');
    expect(names('Prahran')).toContain('Prahran, Victoria, Australia');
    expect(names('Abbotsford, vic')).toEqual(['Abbotsford, Victoria, Australia']);
  });
  it('puts places near ones already used first', () => {
    expect(names('Richmond', [{ ...MEL, label: 'Melbourne, Australia' }])[0]).toBe('Richmond, Victoria, Australia');
  });
  it('still names stops for the city, not the suburb', () => {
    expect(nameFor(-37.85, 144.99, 30).name).toBe('Melbourne');
  });
});

describe('a life with no photos', () => {
  it('moves house', () => {
    const t = buildTrip([], life());
    expect(t.stops.map(s => [s.name, s.dates])).toEqual([['Geelong', '1987 to 1994'], ['Ballarat', '1994 to 2003'], ['Melbourne', 'Since 2003']]);
    expect(t.stops.map(s => s.by).slice(1)).toEqual(['car', 'car']);
    expect(t.title).toMatch(/^1987 to 20\d\d$/);
    expect(buildTimeline(t.stops).segs.every(s => Number.isFinite(s.dur) && s.dur > 1)).toBe(true);
  });
  it('goes on trips from whichever home it was, and back', () => {
    const t = buildTrip([], life({ stays: [BALI, APOLLO] }));
    expect(t.stops.map(s => s.name)).toEqual(['Geelong', 'Apollo Bay', 'Geelong', 'Ballarat', 'Denpasar', 'Ballarat', 'Melbourne']);
    expect(t.stops.map(s => s.by).slice(1)).toEqual(['car', 'car', 'car', 'plane', 'plane', 'car']);
    expect(t.stops[1].dates).toBe('January 1990');
    expect(t.stops.every(s => s.photos.length === 0)).toBe(true);
    expect(new Date(t.stops.at(-1)!.span![1]).getUTCFullYear()).toBe(new Date().getUTCFullYear());
    expect(buildTrip([], life({ stays: [stay('s9', 'Sydney, Australia', -33.87, 151.21, 2010, 6)] })).title).toBe(`1987 to ${new Date().getUTCFullYear()}`);
    const all = t.stops.flatMap(s => s.span!);
    expect(all).toEqual([...all].sort((a, b) => a - b));
  });
  it('comes back the way it went, until told otherwise', () => {
    const e = life({ stays: [APOLLO], legs: { s2: 'bus' } });
    expect(buildTrip([], e).stops.map(s => s.by).slice(1, 3)).toEqual(['bus', 'bus']);
    e.legs![buildTrip([], e).stops[2].key] = 'train';
    expect(buildTrip([], e).stops.map(s => s.by).slice(1, 3)).toEqual(['bus', 'train']);
  });
  it('keeps the vehicle for a move when an earlier trip is added', () => {
    const e = life({ stays: [BALI] }), key = buildTrip([], e).stops.find(s => s.name === 'Ballarat')!.key;
    e.legs = { [key]: 'train' };
    e.stays!.push(APOLLO);
    expect(buildTrip([], e).stops.find(s => s.key === key)!.by).toBe('train');
  });
  it('allows a long stay without going home in the middle', () => {
    const t = buildTrip([], life({ stays: [stay('s3', 'London, United Kingdom', 51.51, -0.13, 2006, 2, 300)] }));
    expect(t.stops.map(s => s.name)).toEqual(['Geelong', 'Ballarat', 'Melbourne', 'London', 'Melbourne']);
  });
});

it('mixes with photos', () => {
  const p = Array.from({ length: 12 }, (_, i) => ({ id: 'x' + i, name: '', t: Date.UTC(1999, 6, 6) + i * 6 * 3600_000, wall: Date.UTC(1999, 6, 6) + i * 6 * 3600_000, precision: 'exact', timeSource: 'exif', lat: -8.65, lon: 115.21, placeSource: 'exif', modified: 0, aspect: 1.5, score: 0, hash: '' }) as Photo);
  const t = buildTrip(p, life({ stays: [BALI] })), bali = t.stops.filter(s => s.name === 'Denpasar');
  expect(bali.length).toBe(1);
  expect(bali[0].photos.length).toBe(12);
  expect(t.stops.map(s => s.name)).toEqual(['Geelong', 'Ballarat', 'Denpasar', 'Ballarat', 'Melbourne']);
});
