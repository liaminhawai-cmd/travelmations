import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Stop } from '../app/src/types';
import { clockOf, dateAt, spread, timeAt, trackOf, whereAt } from '../app/src/crowd';
import { TEMPLATE, findPlace, parseCsv, parseWhen, peopleFrom, placesIn, readSheet } from '../app/src/family';
import { loadWorld } from '../app/src/geography';
import { setPlaces } from '../app/src/places';
import { cast, combine, merge, pack, runs, unpack, type Person } from '../app/src/people';
import type { Photo } from '../app/src/types';
import { buildTimeline } from '../app/src/timeline';

beforeAll(async () => { setPlaces(readFileSync(new URL('../app/src/data/cities.txt', import.meta.url), 'utf8')); await loadWorld(); });
const read = (text: string) => { const s = readSheet(text); return { ...s, people: peopleFrom(s, new Map([...placesIn(s)].map(([k, v]) => [k, v.at]))) }; };
const HEAD = 'Person,What,Place,State or country,When,Until (trips only)\n';
const FAMILY = HEAD + `Joan,Born,Ballarat,Vic,14/3/1938,
,Home,Geelong,VIC,1956,
,Trip,Rome,Italy,May 1972,Jun-72
,Home,Cairns,Queensland,1990,
,Died,,,2015,
Pat,Born,Leeds,England,1970,
,Home,Traralgon,Victoria,1994,
,Home,Perth,WA,1994,
,Trip,Tokyo,Japan,2001,
`;

describe('the family sheet', () => {
  it('reads dates however they are written', () => {
    const d = (s: string) => { const w = parseWhen(s, 2026); return w && [w.year, w.month, w.day].filter(x => x !== undefined).join('-'); };
    for (const [raw, want] of [['1994', '1994'], ['about 1994', '1994'], ['1990s', '1990'], ['14/3/1938', '1938-3-14'], ['3/14/1938', '1938-3-14'], ['Mar-94', '1994-3'], ['May 1972', '1972-5'], ['14 March 1938', '1938-3-14'], ['March 14, 1938', '1938-3-14'], ['14-Mar-38', '1938-3-14'], ['3/1994', '1994-3'], ['1994-03-02', '1994-3-2'], ['2nd of June 2001', '2001-6-2'], ['Sept 2005', '2005-9'], ['mid 1980', '1980']]) expect(d(raw), raw).toBe(want);
    for (const raw of ['', 'when I was 5', '31/2/1990', '3050']) expect(d(raw), raw).toBeNull();
  });
  it('copes with what spreadsheets save', () => {
    expect(parseCsv('\ufeffa;b;c\r\n"x; ""y""";2;\r\n;;\r\n')).toEqual([['a', 'b', 'c'], ['x; "y"', '2', '']]);
    expect(read(TEMPLATE).people).toEqual([]);
    expect(() => readSheet('hello\nworld')).toThrow();
  });
  it('finds towns, and says when it is not sure', () => {
    expect(findPlace('Werribee', 'Vic')).toMatchObject({ sure: true, at: { label: 'Werribee, Victoria, Australia' } });
    expect(findPlace('Sydney', 'NSW')).toMatchObject({ sure: true });
    expect(findPlace('Sydney', 'New South Wales').sure).toBe(true);
    expect(findPlace('Leeds', 'England').at!.label).toContain('United Kingdom');
    expect(findPlace('Perth', 'Scotland').at!.label).toContain('United Kingdom');
    expect(findPlace('Vietnam', '')).toMatchObject({ sure: true, at: { label: 'Vietnam' } });
    expect(findPlace('Bali', 'Indonesia')).toMatchObject({ sure: true, at: { label: 'Denpasar, Indonesia' } });
    expect(findPlace('Bal', 'Indonesia').at).toBeUndefined();
    expect(findPlace('Richmond', '').sure).toBe(false);
    expect(findPlace('Geelnog', 'Victoria').sure).toBe(false);
    expect(findPlace('Ballarat', 'Queensland').sure).toBe(false);
  });
  it('makes a life for each person, needing no leaving dates', () => {
    const { people, problems } = read(FAMILY + 'Pat,Trip,Paris,France,who knows,\n');
    expect(problems).toEqual(['Row 11, Pat: could not read the date "who knows".']);
    expect(people.map(p => cast(p).name)).toEqual(['Joan', 'Pat']);
    const joan = cast(people[0]);
    expect(joan.stops.map(s => s.name)).toEqual(['Ballarat', 'Geelong', 'Rome', 'Geelong', 'Cairns']);
    expect(joan.stops.at(-1)!.dates).toBe('1990 to 2015');
    expect(joan.title).toBe('1938 to 2015');
    expect(new Date(joan.stops.at(-1)!.span![1]).getUTCFullYear()).toBe(2015);
    // Two moves in one year stay in the order written.
    expect(cast(people[1]).stops.map(s => s.name)).toEqual(['Leeds', 'Traralgon', 'Perth', 'Tokyo', 'Perth']);
  });
});

const page = (x: unknown) => `<html><script type="application/json" id="trip">${JSON.stringify(x).replace(/</g, '\\u003c')}</script></html>`;
const JPG = 'data:image/jpeg;base64,AAAA';
/** Weeks of photos in two towns, with home in between. */
const snaps = (): Photo[] => ([[-37.81, 144.96, 0, 40], [-33.87, 151.21, 60, 30], [-37.81, 144.96, 90, 40], [-27.47, 153.03, 150, 25]] as const).flatMap(([lat, lon, day, n]) => Array.from({ length: n }, (_, i) => { const t = Date.UTC(2015, 0, 1 + day + Math.floor(i / 5), 1, i); return { id: `secret name ${day}-${i}.jpg-99`, name: '', t, wall: t, precision: 'exact', timeSource: 'exif', placeSource: 'exif', lat, lon, modified: 0, aspect: 1.5, score: (i * 7) % 5, hash: '', view: new Blob(['x']) } as Photo; }));

describe('several people at once', () => {
  const people = () => read(FAMILY).people, led = (p: Person): Person => ({ ...p, life: { ...p.life, me: { ...p.life.me, lead: true } } });
  it('gives leads a run each, oldest first, and somebody always one', () => {
    const [a, b] = people();
    expect(runs([cast(led(b)), cast(led(a))]).map(p => p.name)).toEqual(['Joan', 'Pat']);
    expect(runs([cast(led(b)), cast(a)]).map(p => p.name)).toEqual(['Pat']);
    expect(runs([cast(b), cast(a)]).map(p => p.name)).toEqual(['Joan']);
    expect(runs([])).toEqual([]);
  });
  it('keeps everyone on the same calendar', () => {
    const [joan, pat] = people().map(cast), tl = buildTimeline(joan.stops), clock = clockOf(joan.stops, tl), year = (y: number) => Date.UTC(y, 5, 1);
    for (let i = 1; i < clock.length; i++) { expect(clock[i][0]).toBeGreaterThanOrEqual(clock[i - 1][0]); expect(clock[i][1]).toBeGreaterThanOrEqual(clock[i - 1][1]); }
    for (const y of [1945, 1960, 1980, 2000, 2010]) expect(dateAt(clock, timeAt(clock, year(y))) / 86_400_000).toBeCloseTo(year(y) / 86_400_000, 3);
    const k = trackOf(pat, clock)!;
    // Not there until born, and in the right place at the right time.
    expect(whereAt(k, timeAt(clock, year(1960))).here).toBe(0);
    expect(whereAt(k, timeAt(clock, year(1980)))).toMatchObject({ here: 1, a: { name: 'Leeds' } });
    expect(whereAt(k, timeAt(clock, year(2014))).b).toMatchObject({ name: 'Perth' });
    k.moves.reduce((end, m) => { expect(m.t0).toBeGreaterThanOrEqual(end - 1e-9); expect(m.t1).toBeGreaterThan(m.t0); return m.t1; }, 0);
    // And the other way about: Joan is already grown when Pat is born, and gone before the end.
    const theirs = buildTimeline(pat.stops), c2 = clockOf(pat.stops, theirs), j = trackOf(joan, c2)!;
    expect(whereAt(j, 0)).toMatchObject({ here: 1, a: { name: 'Geelong' } });
    expect(whereAt(j, theirs.dur).here).toBe(0);
  });
  it('puts people who travelled together in the same vehicle', () => {
    const [joan] = people(), a = cast(joan), rome = a.stops[2], tl = buildTimeline(a.stops), clock = clockOf(a.stops, tl), fly = tl.segs.find(s => s.kind === 'fly' && s.to === 2)!;
    const went = trackOf({ stops: [a.stops[1], rome] }, clock, { stops: a.stops, tl })!.moves[0];
    expect(went).toMatchObject({ ride: true, t0: fly.t0, t1: fly.t0 + fly.dur });
    const later = { ...rome, span: [rome.span![0] + 20 * 86_400_000, rome.span![1]] } as typeof rome;
    expect(trackOf({ stops: [a.stops[1], later] }, clock, { stops: a.stops, tl })!.moves[0].ride).toBeUndefined();
  });
  it('carries photos over so the journey looks the same and can go on being edited', () => {
    const me: Person = { life: { pick: {}, size: {}, stops: {}, me: { id: 'c', name: 'Cat', changed: 5 } }, photos: snaps() }, was = cast(me), names = new Map<Photo, string>();
    was.stops.forEach(s => s.shown.forEach(x => names.set(x.photo, 'p' + names.size)));
    const text = page({ files: Object.fromEntries([...names.values()].map(n => [n, JPG])), people: [pack(was, x => names.get(x), true)] }), [got] = unpack(text), now = cast(got);
    expect(text).not.toContain('secret name');
    expect(now.stops.map(s => [s.name, s.home, s.dates, s.shown.map(x => x.size)])).toEqual(was.stops.map(s => [s.name, s.home, s.dates, s.shown.map(x => x.size)]));
    // Changed over there, then brought back: the change is kept and so is every photo.
    const back: Person = { ...got, life: { ...got.life, title: 'New', me: { ...got.life.me, changed: 9 } } }, both = merge(me, back);
    expect(both.life.title).toBe('New');
    expect(both.photos.length).toBe(me.photos.length);
    expect(cast(both).stops.map(s => s.name)).toEqual(was.stops.map(s => s.name));
    expect(merge(back, me).life.title).toBe('New');
  });
  it('shows somebody newly born where they were born before they go anywhere', () => {
    const at = (name: string, lat: number, lon: number, d: number) => ({ name, lat, lon, lived: true, span: [d, d] }) as unknown as Stop;
    const y = (n: number) => Date.UTC(n, 0, 1), clock: [number, number][] = [[0, y(1980)], [20, y(2000)]];
    const k = trackOf({ born: y(1990), stops: [at('A', -37.8, 147.6, y(1990)), at('B', -37.9, 144.6, y(1990) + 30 * 864e5)] }, clock)!, m = k.moves[0];
    expect(m.t0 - k.from).toBeGreaterThanOrEqual(1.5);
    expect(m.t1 - m.t0).toBeGreaterThanOrEqual(1.3 - 1e-9);
    expect(whereAt(k, k.from + 1).a).toMatchObject({ lon: 147.6 });
  });
  it('shows a short trip there and back even when it is over in a blink', () => {
    const y = (n: number) => Date.UTC(n, 0, 1), day = 864e5, clock: [number, number][] = [[0, y(1980)], [20, y(2000)]];
    const at = (name: string, lat: number, lon: number, d: number) => ({ name, lat, lon, lived: name === 'Home', span: [d, d] }) as unknown as Stop;
    const home = [-37.8, 144.9] as const, away = [21.3, -157.9] as const;
    const k = trackOf({ stops: [at('Home', ...home, y(1980)), at('Away', ...away, y(1990)), at('Home', ...home, y(1990) + 12 * day), at('Next', -33.9, 151.2, y(1997))] }, clock)!;
    expect(k.moves.map(m => (m.b as Stop).name)).toEqual(['Away', 'Home', 'Next']);
    k.moves.reduce((end, m) => { expect(m.t0).toBeGreaterThanOrEqual(end - 1e-9); expect(m.t1).toBeGreaterThan(m.t0); return m.t1; }, 0);
  });
  it('puts together two separate write-ups of one person without losing either', () => {
    const typed = people()[0], own: Person = { life: { pick: {}, size: {}, stops: {}, me: { id: 'c', name: 'Joan', changed: Date.now() + 1 } }, photos: snaps() };
    for (const both of [combine(typed, own), combine(own, typed)]) {
      expect(both.life.homes!.map(h => h.name)).toEqual(['Ballarat', 'Geelong', 'Cairns']);
      expect(both.photos.length).toBe(own.photos.length);
      const names = cast(both).stops.map(s => s.name);
      for (const n of ['Ballarat', 'Rome', 'Cairns', 'Sydney', 'Brisbane']) expect(names).toContain(n);
      expect(cast(both).lead).toBe(true);
    }
  });
  it('spreads faces out without hiding any', () => {
    const at = Array.from({ length: 9 }, () => ({ x: 100, y: 100, r: 16 })), out = spread([{ x: 100, y: 92, r: 22, fixed: true }, ...at]);
    expect(out[0]).toMatchObject({ x: 100, y: 92 });
    for (let i = 0; i < out.length; i++) for (let j = 0; j < i; j++) expect(Math.hypot(out[i].x - out[j].x, out[i].y - out[j].y)).toBeGreaterThan((out[i].r + out[j].r) * 0.6);
    for (const p of out) expect(p.y).toBeLessThanOrEqual(100);
  });
  it('comes back from an exported page the same, and trusts nothing in it', () => {
    const face = 'data:image/jpeg;base64,AAAA', one = led(people()[0]), me: Person = { ...one, life: { ...one.life, me: { ...one.life.me, face } } };
    const [got] = unpack(page({ files: {}, people: [pack(cast(me), () => undefined, true)] })), was = cast(me);
    expect(cast(got)).toMatchObject({ id: was.id, name: 'Joan', lead: true, face });
    expect(cast(got).stops.map(s => [s.name, s.dates, s.home])).toEqual(was.stops.map(s => [s.name, s.dates, s.home]));
    // It can be worked on: the homes and trips are still homes and trips.
    expect(got.life.homes!.map(h => h.name)).toEqual(['Ballarat', 'Geelong', 'Cairns']);
    const bad = { files: { p0: 'javascript:alert(1)' }, people: [{ id: 'x', name: 5, face: 'http://x/y.png', stops: [{ lat: 'a', lon: 1 }, { lat: 1, lon: 2, by: 'rocket', shown: [{ file: 'p0' }] }] }, { id: 'y', life: { homes: [{ lat: 1, lon: 2, name: { a: 1 } }, 7], pick: { a: 'x' }, tune: 5 } }] };
    const [x, y] = unpack(page(bad));
    expect(cast(x)).toMatchObject({ name: '', face: undefined, stops: [{ shown: [] }] });
    expect(y.life).toEqual({ pick: {}, size: {}, stops: {}, legs: {}, joins: {}, homes: [{ from: null, lat: 1, lon: 2, name: '', country: '' }], me: { id: 'y', lead: false } });
    expect(() => unpack('<html></html>')).toThrow();
  });
});
