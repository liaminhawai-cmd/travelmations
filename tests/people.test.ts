import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { clockOf, dateAt, spread, timeAt, trackOf, whereAt } from '../app/src/crowd';
import { TEMPLATE, findPlace, parseCsv, parseWhen, peopleFrom, placesIn, readSheet } from '../app/src/family';
import { loadWorld } from '../app/src/geography';
import { setPlaces } from '../app/src/places';
import { cast, pack, runs, unpack, type Person } from '../app/src/people';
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
,Home,Werribee,Victoria,1994,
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
    expect(people.map(p => p.name)).toEqual(['Joan', 'Pat']);
    const joan = cast(people[0]);
    expect(joan.stops.map(s => s.name)).toEqual(['Ballarat', 'Geelong', 'Rome', 'Geelong', 'Cairns']);
    expect(joan.stops.at(-1)!.dates).toBe('1990 to 2015');
    expect(joan.title).toBe('1938 to 2015');
    expect(new Date(joan.stops.at(-1)!.span![1]).getUTCFullYear()).toBe(2015);
    // Two moves in one year stay in the order written.
    expect(cast(people[1]).stops.map(s => s.name)).toEqual(['Leeds', 'Werribee', 'Perth', 'Tokyo', 'Perth']);
  });
});

describe('several people at once', () => {
  const people = () => read(FAMILY).people;
  it('gives leads a run each, oldest first, and somebody always one', () => {
    const [a, b] = people();
    expect(runs([cast({ ...b, lead: true }), cast({ ...a, lead: true })]).map(p => p.name)).toEqual(['Joan', 'Pat']);
    expect(runs([cast({ ...b, lead: true }), cast(a)]).map(p => p.name)).toEqual(['Pat']);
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
  it('spreads faces out without hiding any', () => {
    const at = Array.from({ length: 9 }, () => ({ x: 100, y: 100, r: 16 })), out = spread([{ x: 100, y: 92, r: 22, fixed: true }, ...at]);
    expect(out[0]).toMatchObject({ x: 100, y: 92 });
    for (let i = 0; i < out.length; i++) for (let j = 0; j < i; j++) expect(Math.hypot(out[i].x - out[j].x, out[i].y - out[j].y)).toBeGreaterThan((out[i].r + out[j].r) * 0.6);
    for (const p of out) expect(p.y).toBeLessThanOrEqual(100);
  });
  it('comes back from an exported page the same, and trusts nothing in it', () => {
    const face = 'data:image/jpeg;base64,AAAA', me: Person = { ...people()[0], lead: true, face }, page = (x: unknown) => `<html><script type="application/json" id="trip">${JSON.stringify(x).replace(/</g, '\\u003c')}</script></html>`;
    const [got] = unpack(page({ files: {}, people: [pack(cast(me), () => undefined)] })), was = cast(me);
    expect(got).toMatchObject({ id: me.id, name: 'Joan', lead: true, face });
    expect(cast(got).stops.map(s => [s.name, s.dates, s.home])).toEqual(was.stops.map(s => [s.name, s.dates, s.home]));
    const bad = { files: { p0: 'javascript:alert(1)' }, people: [{ id: 'x', name: 5, face: 'http://x/y.png', stops: [{ lat: 'a', lon: 1 }, { lat: 1, lon: 2, by: 'rocket', shown: [{ file: 'p0' }] }] }] };
    expect(unpack(page(bad))[0]).toMatchObject({ name: '', face: undefined, stops: [{ by: 'plane', shown: [] }] });
    expect(() => unpack('<html></html>')).toThrow();
  });
});
