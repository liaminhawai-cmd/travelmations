import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { collage } from '../app/src/collage';
import { DAY, HOUR, dateRange, parseExifDate, parseFilename, parseOffset, roughDate } from '../app/src/dates';
import { applyAnswer, groupMissing, likelyPlaces } from '../app/src/missing';
import { frameSize, plan } from '../app/src/presets';
import { nameFor, search, setPlaces } from '../app/src/places';
import { buildTimeline, findPhoto, paginate, segAt } from '../app/src/timeline';
import { borrowPlaces, buildTrip, pickDefaults } from '../app/src/trip';
import type { Edits, Photo } from '../app/src/types';

beforeAll(() => setPlaces(readFileSync(new URL('../app/src/data/cities.txt', import.meta.url), 'utf8')));
const T0 = Date.UTC(2024, 4, 3, 9);
let n = 0;
const photo = (t: number | null, at: [number, number] | null, more: Partial<Photo> = {}): Photo => ({
  id: 'p' + n++, name: 'x.jpg', t, wall: t, precision: 'exact', timeSource: 'exif', lat: at?.[0] ?? null, lon: at?.[1] ?? null,
  placeSource: at ? 'exif' : null, modified: 0, aspect: 1.5, score: 0, hash: '', ...more,
});
const stay = (count: number, start: number, at: [number, number]) => Array.from({ length: count }, (_, i) => photo(start + i * HOUR / 2, at));
const none = (): Edits => ({ pick: {}, size: {}, stops: {} });
const LIS: [number, number] = [38.71, -9.14], SIN: [number, number] = [38.79, -9.39], KYO: [number, number] = [35.01, 135.77], FJ: [number, number] = [-17.8, 177.4];

describe('dates', () => {
  it('reads camera, offset and filename dates', () => {
    expect(parseExifDate('2024:05:03 10:22:11')).toBe(Date.UTC(2024, 4, 3, 10, 22, 11));
    expect(parseExifDate('0000:00:00 00:00:00')).toBeNull();
    expect(parseOffset('+09:30')).toBe(9.5 * HOUR);
    expect(parseFilename('PXL_20240503_102211123.jpg')).toEqual({ wall: Date.UTC(2024, 4, 3, 10, 22, 11), precision: 'exact' });
    expect(parseFilename('IMG-20240503-WA0007.jpg')).toEqual({ wall: Date.UTC(2024, 4, 3, 12), precision: 'day' });
    expect(parseFilename('Screenshot 2024-05-03 at 10.22.11.png')?.wall).toBe(Date.UTC(2024, 4, 3, 10, 22, 11));
    expect(parseFilename('DSC_0042.jpg')).toBeNull();
    expect(parseFilename('20241399.jpg')).toBeNull();
  });
  it('keeps rough dates rough', () => {
    expect(roughDate(2019).precision).toBe('year');
    expect(dateRange(roughDate(2019).wall, roughDate(2019).wall, 'year')).toBe('2019');
    expect(new Date(roughDate(2023, 2, 31).wall).getUTCDate()).toBe(28);
    expect(dateRange(T0, T0 + 2 * DAY)).toBe('3 to 5 May 2024');
  });
});

describe('places', () => {
  it('names by the city a traveller would say', () => {
    expect(nameFor(...KYO)).toEqual({ name: 'Kyoto', country: 'Japan' });
    expect(nameFor(...LIS).name).toMatch(/^Lisbon|Lisboa$/);
  });
  it('searches with country and without accents', () => {
    expect(search('reykjavik')[0].cc).toBe('IS');
    expect(search('Paris', 'US')[0].cc).toBe('US');
    expect(search('Paris, France')[0].cc).toBe('FR');
  });
});

describe('trip', () => {
  it('finds dense places and folds a thin day trip into the stay around it', () => {
    const photos = [...stay(12, T0, LIS), ...stay(1, T0 + DAY, SIN), ...stay(9, T0 + 2 * DAY, LIS), ...stay(20, T0 + 9 * DAY, KYO), ...stay(8, T0 + 14 * DAY, FJ)];
    const far = [[10, 10], [11, 40], [12, 70], [13, 100]].map((c, i) => photo(T0 + 5 * DAY + i * HOUR, c as [number, number]));
    const t = buildTrip([...photos, ...far], none());
    expect(t.stops.map(s => s.photos.length)).toEqual([22, 20, 8]);
    expect(t.quiet.length).toBe(4);
    const e = none(); e.stops[far[1].id] = { include: true };
    expect(buildTrip([...photos, ...far], e).stops.length).toBe(4);
    e.target = 1; delete e.stops[far[1].id];
    expect(buildTrip([...photos, ...far], e).stops.length).toBe(1);
  });
  it('counts a burst once', () => {
    const burst = Array.from({ length: 30 }, (_, i) => photo(T0 + i * 1000, LIS));
    expect(buildTrip(burst, none()).stops[0].density).toBe(1);
  });
  it('borrows a place only from a photo close in time', () => {
    const near = photo(T0 + HOUR, null), late = photo(T0 + 9 * HOUR, null);
    borrowPlaces([photo(T0, LIS), near, late]);
    expect(near.lat).toBe(LIS[0]);
    expect(near.placeSource).toBe('nearby');
    expect(late.lat).toBeNull();
    const mid = photo(T0 + 9 * HOUR, null), moved = photo(T0 + 40 * HOUR, null);
    borrowPlaces([photo(T0, LIS), mid, photo(T0 + 20 * HOUR, LIS), moved, photo(T0 + 60 * HOUR, KYO)]);
    expect([mid.lat, moved.lat]).toEqual([LIS[0], null]);
  });
  it('joins a rough date to a dated stay at the same place', () => {
    const r = roughDate(2024);
    const t = buildTrip([...stay(5, T0, LIS), ...stay(5, T0 + 9 * DAY, KYO), photo(r.wall, KYO, { wall: r.wall, precision: 'year' })], none());
    expect(t.stops.map(s => s.photos.length)).toEqual([5, 6]);
  });
  it('respects picks, sizes, names and the period', () => {
    const photos = [...stay(40, T0, LIS), ...stay(5, T0 + 9 * DAY, KYO)];
    const base = buildTrip(photos, none());
    const out = base.stops[0].shown[0].photo.id;
    const e = none();
    e.pick[out] = false; e.size[base.stops[0].shown[1].photo.id] = 4; e.stops[photos[3].id] = { name: 'Home' };
    const t = buildTrip(photos, e);
    expect(t.stops[0].shown.some(s => s.photo.id === out)).toBe(false);
    expect(t.stops[0].shown[0].size).toBe(4);
    expect(t.stops[0].name).toBe('Home');
    expect(buildTrip(photos, { ...none(), from: T0 + 5 * DAY }).stops.length).toBe(1);
  });
  it('skips near-identical frames', () => {
    expect(pickDefaults(Array.from({ length: 30 }, (_, i) => photo(T0 + i, LIS, { hash: '0'.repeat(64) }))).length).toBe(1);
  });
  it('survives nothing at all', () => {
    expect(buildTrip([], none()).stops).toEqual([]);
    expect(buildTimeline([]).dur).toBe(0);
  });
});

describe('collage', () => {
  it('fills the box without overlap, and barely crops', () => {
    const items = [1.5, 0.66, 1.5, 1.33, 0.75].map((aspect, i) => ({ aspect, weight: i ? 1 : 2.2 }));
    const r = collage(items, 900, 600);
    r.forEach((a, i) => {
      expect(Math.abs(Math.log(a.w / a.h / items[i].aspect))).toBeLessThanOrEqual(0.341);
      expect(a.x).toBeGreaterThanOrEqual(-1e-6);
      expect(a.y + a.h).toBeLessThanOrEqual(600 + 1e-6);
      r.slice(i + 1).forEach(b => expect(a.x + a.w <= b.x + 1e-6 || b.x + b.w <= a.x + 1e-6 || a.y + a.h <= b.y + 1e-6 || b.y + b.h <= a.y + 1e-6).toBe(true));
    });
    expect(r.reduce((s, a) => s + a.w * a.h, 0)).toBeGreaterThan(0.75 * 900 * 600);
  });
  it('gives a heavier photo more room', () => {
    const area = (w: number) => { const r = collage([1.5, 1.5, 1.5, 1.5].map((aspect, i) => ({ aspect, weight: i ? 1 : w })), 900, 600)[0]; return r.w * r.h; };
    expect(area(2.2)).toBeGreaterThan(area(1));
    expect(area(1)).toBeGreaterThan(area(0.45));
  });
});

describe('timeline', () => {
  it('is gapless, and pages hold every photo once', () => {
    const trip = buildTrip([...stay(60, T0, LIS), ...stay(9, T0 + 9 * DAY, KYO)], none());
    const tl = buildTimeline(trip.stops);
    tl.segs.reduce((end, s) => { expect(s.t0).toBeCloseTo(end); return s.t0 + s.dur; }, 0);
    expect(tl.segs.map(s => s.kind)).toEqual(['intro', 'stop', 'fly', 'stop', 'outro']);
    expect(paginate(trip.stops[0].shown).flat()).toEqual(trip.stops[0].shown);
    const id = trip.stops[1].shown[0].photo.id;
    const seg = segAt(tl, findPhoto(tl, id)!);
    expect(seg.kind === 'stop' && seg.stop).toBe(1);
  });
});

describe('missing details', () => {
  it('batches by likely shared answer and applies rough ones', () => {
    const a = photo(T0, null), b = photo(T0 + HOUR, null), c = photo(T0 + 3 * DAY, null), d = photo(null, KYO), e = photo(null, null);
    const known = photo(T0 + 4 * DAY, KYO, { placeName: 'Kyoto, Japan' });
    const g = groupMissing([a, b, c, d, e, known]);
    expect(g.map(g => [g.photos.length, g.place, g.time])).toEqual([[2, true, false], [1, true, false], [1, false, true], [1, true, true]]);
    expect(likelyPlaces([c], [known, a], p => p.placeName ?? '')[0].label).toBe('Kyoto, Japan');
    applyAnswer([e], { place: { lat: LIS[0], lon: LIS[1], label: 'Lisbon, Portugal' }, date: { year: 2021 } });
    expect(e.precision).toBe('year');
    const s = buildTrip([e], none()).stops[0];
    expect([s.name, s.country, s.dates]).toEqual(['Lisbon', 'Portugal', '2021']);
  });
});

describe('export and screensaver', () => {
  it('sizes a video by its length, under a ceiling', () => {
    expect(plan(60, 'small').mb).toBeCloseTo(12);
    expect(plan(3600, 'standard').mb).toBeCloseTo(90, 0);
    expect(frameSize('uhd', 'wide')).toEqual({ width: 3840, height: 2160 });
    expect(frameSize('small', 'tall')).toEqual({ width: 720, height: 1280 });
  });
  it('shows different photos next lap, but leaves an edited stop alone', () => {
    const photos = stay(40, T0, LIS).map((p, i) => ({ ...p, score: (i * 7) % 10 }));
    const ids = (e: Edits, lap: number) => buildTrip(photos, e, lap).stops[0].shown.map(s => s.photo.id);
    expect(ids(none(), 1)).not.toEqual(ids(none(), 0));
    expect(new Set(ids(none(), 1)).size).toBe(ids(none(), 0).length);
    const e = none(); e.pick[ids(none(), 0)[0]] = false;
    expect(ids(e, 1)).toEqual(ids(e, 0));
  });
});

describe('the satellite globe without a graphics card', () => {
  it('puts each place where the map does', async () => {
    const { paint } = await import('../app/src/softearth');
    // A world split into red west and green east, darker in the south.
    const w = 360, h = 180, data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) { const east = i % w >= w / 2, v = i < (w * h) / 2 ? 200 : 60; data[i * 4] = east ? 0 : v; data[i * 4 + 1] = east ? v : 0; data[i * 4 + 3] = 255; }
    const out = { data: new Uint8ClampedArray(100 * 100 * 4), width: 100, height: 100 }, at = (x: number, y: number) => [...out.data.slice((y * 100 + x) * 4, (y * 100 + x) * 4 + 3)];
    paint(out, { data, w, h }, [], { lat: 0, lon: 0, R: 45, cx: 50, cy: 50 });
    const [nw, ne, sw] = [at(40, 40), at(60, 40), at(40, 60)];
    expect(nw[0]).toBeGreaterThan(nw[1] * 2); expect(ne[1]).toBeGreaterThan(ne[0] * 2); expect(nw[0]).toBeGreaterThan(sw[0] * 1.5);
    paint(out, { data, w, h }, [], { lat: 0, lon: 90, R: 45, cx: 50, cy: 50 });
    expect(at(30, 40)[1]).toBeGreaterThan(at(30, 40)[0] * 2);
    // Sharper ground goes on top, in the right square and nowhere else.
    const blue = { data: new Uint8ClampedArray(16).map((_, i) => (i % 4 >= 2 ? 255 : 0)), w: 2, h: 2 };
    paint(out, { data, w, h }, [{ pix: blue, box: [0.45, 0.45, 0.1], mix: 1 }], { lat: 0, lon: 0, R: 45, cx: 50, cy: 50 });
    expect(at(50, 50)[2]).toBeGreaterThan(200); expect(at(20, 50)[2]).toBeLessThan(80);
  });
});
