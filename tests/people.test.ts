import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Stop } from '../app/src/types';
import { along, clockOf, dateAt, spread, timeAt, trackOf, whereAt } from '../app/src/crowd';
import { TEMPLATE, findPlace, parseCsv, parseWhen, peopleFrom, placesIn, readSheet } from '../app/src/family';
import { loadWorld } from '../app/src/geography';
import { setPlaces } from '../app/src/places';
import { combine, join, mark, merge } from '../app/src/merge';
import { yearsOf } from '../app/src/columns';
import { together, showing } from '../app/src/together';
import { cast, pack, runs, unpack, type Person } from '../app/src/people';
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
    for (const both of [combine(typed, own).person, combine(own, typed).person]) {
      expect(both.life.homes!.map(h => h.name)).toEqual(['Ballarat', 'Geelong', 'Cairns']);
      expect(both.photos.length).toBe(own.photos.length);
      const names = cast(both).stops.map(s => s.name);
      for (const n of ['Ballarat', 'Rome', 'Cairns', 'Sydney', 'Brisbane']) expect(names).toContain(n);
      expect(cast(both).lead).toBe(true);
    }
  });
  describe('two copies of one person', () => {
    const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
    let clock = Date.UTC(2030, 0, 1);
    const edit = (p: Person, f: (e: Person['life']) => void): Person => { const life = copy(p.life); f(life); mark(p.life, life, (clock += 60_000)); return { ...p, life }; };
    const send = (p: Person): Person => unpack(page({ files: {}, people: [pack(cast(p), () => undefined, true)] }))[0];
    const start = () => send(edit(led(people()[0]), e => { e.title = 'Joan'; }));
    const homes = (p: Person) => p.life.homes!.map(h => h.name);
    it('keeps what each side changed when they changed different things', () => {
      const base = start(), here = edit(edit(base, e => { e.homes![1].name = 'Colac'; }), e => { e.legs = { ...e.legs, [e.stays![0].id]: 'ferry' }; });
      const there = send(edit(base, e => { e.homes![2].name = 'Mossman'; e.stays!.push({ id: 'new', lat: 48.9, lon: 2.35, label: 'Paris, France', from: Date.UTC(1980, 4, 1), to: Date.UTC(1980, 4, 9), precision: 'day' }); }));
      for (const { person, clashes } of [join(here, there), join(there, here)]) {
        expect(clashes).toEqual([]);
        expect(homes(person)).toEqual(['Ballarat', 'Colac', 'Mossman']);
        expect(person.life.stays!.map(s => s.label)).toContain('Paris, France');
        expect(person.life.legs![base.life.stays![0].id]).toBe('ferry');
      }
    });
    it('lists what both changed, and does as it is told', () => {
      const base = start(), here = edit(base, e => { e.homes![1].name = 'Colac'; }), there = send(edit(base, e => { e.homes![1].name = 'Lorne'; e.title = 'Mum'; })), { clashes } = join(here, there);
      expect(clashes).toHaveLength(1);
      expect(clashes[0]).toMatchObject({ what: 'A home', mine: 'Colac, from 1956', theirs: 'Lorne, from 1956' });
      const mine = join(here, there, new Map([[clashes[0].key, false]])).person, theirs = join(here, there, new Map([[clashes[0].key, true]])).person;
      expect(homes(mine)[1]).toBe('Colac'); expect(homes(theirs)[1]).toBe('Lorne');
      // The change nobody argued about comes along either way.
      expect(mine.life.title).toBe('Mum');
      // Sent back, the answer stands and nobody is asked again.
      const back = join(there, send(mine));
      expect(back.clashes).toEqual([]); expect(homes(back.person)[1]).toBe('Colac');
      expect(join(mine, there).clashes).toEqual([]); expect(homes(join(mine, there).person)[1]).toBe('Colac');
    });
    it('does not ask when one change was made knowing of the other', () => {
      const one = edit(start(), e => { e.homes![1].name = 'Colac'; }), two = edit(edit(send(one), e => { e.homes![1].name = 'Lorne'; }), e => { e.homes![1].name = 'Torquay'; });
      expect(join(one, send(two))).toMatchObject({ clashes: [] }); expect(homes(join(one, send(two)).person)[1]).toBe('Torquay');
      expect(homes(join(two, send(one)).person)[1]).toBe('Torquay');
    });
    it('lets things stay taken out, and asks if the other side changed them', () => {
      const base = start(), gone = edit(base, e => { e.stays = []; });
      expect(join(gone, send(edit(base, e => { e.title = 'Later'; }))).person.life.stays ?? []).toEqual([]);
      const { clashes } = join(gone, send(edit(base, e => { e.stays![0].label = 'Milan, Italy'; })));
      expect(clashes).toMatchObject([{ what: 'A trip', mine: 'Taken out' }]);
    });
    it('does not lose changes made before changes were dated', () => {
      const base = start(), old = copy(base); old.life.homes![1].name = 'Colac'; old.life.legs = { x: 'bus' }; delete old.life.me.at; old.life.me.changed = 1000;
      const there = copy(base); there.life.me.at = {}; there.life.me.changed = clock + 1e9;
      const { person, clashes } = join(old, there);
      expect(clashes).toEqual([]); expect(homes(person)[1]).toBe('Colac'); expect(person.life.legs).toEqual({ x: 'bus' });
    });
    it('asks about homes when two separate write-ups disagree', () => {
      const other: Person = { life: { pick: {}, size: {}, stops: {}, homes: [{ id: 'q', from: null, lat: -38, lon: 145, name: 'Lorne', country: 'Australia' }], me: { id: 'z', name: 'Joan', at: {} } }, photos: [] };
      const { clashes } = combine(people()[0], other);
      expect(clashes).toMatchObject([{ key: 'homes', mine: 'Ballarat, Geelong, Cairns', theirs: 'Lorne' }]);
      expect(homes(combine(people()[0], other, new Map([['homes', true]])).person)).toEqual(['Lorne']);
    });
  });
  it('follows everyone as one story, in order, with nobody jumping', () => {
    const all = people().map(cast), us = together(all), first = us.stops[0];
    expect(first).toMatchObject({ name: 'Ballarat', note: 'Joan born in Ballarat' });
    us.stops.reduce((t, s) => { expect(s.span![0]).toBeGreaterThanOrEqual(t); return s.span![0]; }, -Infinity);
    // Whoever travels sets off from where the camera is.
    const moves = all.flatMap(p => p.stops.slice(1).map((s, i) => [p.stops[i].name, s.name].join('>')));
    const seen = us.stops.flatMap((s, i) => (i && !s.pan ? [[us.stops[i - 1].name, s.name].join('>')] : []));
    expect([...seen].sort()).toEqual([...moves].sort());
    expect(us.stops.find(s => s.name === 'Tokyo')!.note).toMatch(/^Pat: /);
    const tl = buildTimeline(us.stops), k = trackOf(all[1], clockOf(us.stops, tl), { stops: us.stops, tl })!;
    expect(k.moves.every(m => m.ride)).toBe(true);
  });
  it('takes people who travelled together once, and names them all', () => {
    const [joan] = people(), twin: Person = { ...joan, life: { ...joan.life, me: { ...joan.life.me, id: 'twin', name: 'Jean' } } }, one = cast(joan).stops.length, us = together([cast(joan), cast(twin)]);
    expect(us.stops.length).toBe(one);
    expect(us.stops.find(s => s.name === 'Rome')!.note).toMatch(/^Joan and Jean: /);
    expect(showing([cast(joan), cast(twin)], 'one', 'twin').map(p => p.name)).toEqual(['Jean']);
    expect(showing([cast(joan)], 'all').map(p => p.name)).toEqual(['Joan']);
  });
  it('sets everyone out by year, one trip as one thing', () => {
    const [joan, pat] = people().map(cast), y = yearsOf(joan, [joan, pat, { ...joan, id: 'j2', name: 'Jean' }]);
    expect([...y].map(([year, l]) => [year, l.map(e => (e.moved ? 'home ' : '') + e.text).join()])).toEqual([[1938, 'home Ballarat'], [1956, 'home Geelong'], [1972, 'Rome'], [1990, 'home Cairns']]);
    expect(y.get(1972)![0].with.map(p => p.name)).toEqual(['Jean']);
  });
  it('shows photos however many trips were typed in', () => {
    const y = Date.UTC(1980, 0, 1), stays = Array.from({ length: 120 }, (_, i) => ({ id: 's' + i, lat: 40 + (i % 5) * 3, lon: 10 + (i % 7) * 4, label: `Town ${i}`, from: y + i * 90 * 864e5, to: y + (i * 90 + 5) * 864e5, precision: 'day' as const }));
    const p: Person = { life: { pick: {}, size: {}, stops: {}, homes: people()[0].life.homes, stays, me: { id: 'c', name: 'Joan' } }, photos: snaps() };
    const seen = (o: Person) => cast(o).stops.flatMap(s => s.shown).length;
    expect(seen(p)).toBeGreaterThanOrEqual(seen({ ...p, life: { ...p.life, stays: undefined } }));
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
    expect(y.life).toEqual({ pick: {}, size: {}, stops: {}, legs: {}, joins: {}, homes: [{ from: null, lat: 1, lon: 2, name: '', country: '' }], me: { id: 'y', lead: false, at: { '*': [1] } } });
    expect(() => unpack('<html></html>')).toThrow();
  });
});

describe('a colour each', () => {
  it('keeps what was chosen and shares out the rest without repeats', async () => {
    const { COLOURS, coloursOf, hue } = await import('../app/src/faces');
    const got = coloursOf([{}, { colour: COLOURS[0] }, {}, {}]);
    expect(got[1]).toBe(COLOURS[0]); expect(new Set(got).size).toBe(4);
    expect(new Set(coloursOf(Array.from({ length: 10 }, () => ({})))).size).toBe(10);
    expect(['#3d9bff', '#ff4b33', '#3ecf6b', '#ffd02e'].sort((a, b) => hue(a) - hue(b))).toEqual(['#ff4b33', '#ffd02e', '#3ecf6b', '#3d9bff']);
  });
});

describe('a stretch of somebody else’s travels that goes by in a moment', () => {
  it('is drawn through the places they really went, without the round trips', () => {
    const DAYS = 864e5, stop = (name: string, lat: number, lon: number, t: number) => ({ key: name + t, name, lat, lon, span: [t, t], photos: [], shown: [] }) as unknown as Stop, t0 = Date.UTC(2004, 0, 1);
    const home: [number, number] = [-37.8, 145], far: [number, number] = [34, -118];
    const other = [stop('Far', ...far, t0), stop('Home', ...home, t0 + 100 * DAYS), stop('Side', -36.9, 174.8, t0 + 120 * DAYS), stop('Home', ...home, t0 + 130 * DAYS), stop('South', -34.9, 138.6, t0 + 140 * DAYS), stop('Middle', -23.7, 133.9, t0 + 150 * DAYS), stop('North', -12.5, 130.8, t0 + 160 * DAYS)];
    // The one being followed sat at home through all of it.
    const k = trackOf({ stops: other }, [[0, t0 - DAYS], [3, t0 + 90 * DAYS], [3.3, t0 + 161 * DAYS], [9, t0 + 300 * DAYS]])!, m = k.moves.at(-1)!;
    expect(m.way.map(p => (p as Stop).name)).toEqual(['Far', 'Home', 'South', 'Middle', 'North']);
    expect(along(m.way, 1).lat).toBeCloseTo(-12.5); expect(along(m.way, 0).lat).toBeCloseTo(34);
    // No straight line from the first to the last: it goes by home.
    expect(Math.min(...Array.from({ length: 101 }, (_, i) => along(m.way, i / 100)).map(p => Math.hypot(p.lat - home[0], p.lon - home[1])))).toBeLessThan(3);
  });
});
