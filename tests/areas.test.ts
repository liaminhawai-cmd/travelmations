import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { geoArea, geoContains } from 'd3-geo';
import { describe, expect, it } from 'vitest';
import { areaAt, crossed, decodeAreas, outline, thin } from '../app/src/areas';
import { decode, evenly, findRoute, lineKm } from '../app/src/network';

const open = (n: string) => decodeAreas(gunzipSync(readFileSync(new URL(`../earth/${n}.bin`, import.meta.url))));
const states = open('states'), towns = open('towns');
const P: Record<string, [number, number]> = { Melbourne: [-37.81, 144.96], Geelong: [-38.15, 144.36], Sydney: [-33.87, 151.21], London: [51.51, -0.13], Leeds: [53.8, -1.55], Edinburgh: [55.95, -3.19], LosAngeles: [34.05, -118.24], SanFrancisco: [37.77, -122.42], LasVegas: [36.17, -115.14], Toronto: [43.65, -79.38], Lyon: [45.76, 4.84], Grenoble: [45.19, 5.72], Hobart: [-42.88, 147.33], Suva: [-18.14, 178.44] };
const st = (n: string) => areaAt(states, P[n][1], P[n][0], 30), tn = (n: string) => areaAt(towns, P[n][1], P[n][0], 6);
/** Share of the globe, in thousands of square km. */
const size = (i: number, a = states) => (geoArea({ type: 'MultiPolygon', coordinates: outline(a, i) }) * 6371 ** 2) / 1000;

describe('states and towns', () => {
  it('finds a state for every place, the same one for neighbours', () => {
    for (const n of Object.keys(P)) expect(st(n), n).toBeGreaterThanOrEqual(0);
    for (const [a, b] of [['Melbourne', 'Geelong'], ['LosAngeles', 'SanFrancisco'], ['London', 'Leeds'], ['Lyon', 'Grenoble']]) expect(st(a)).toBe(st(b));
    for (const [a, b] of [['Melbourne', 'Sydney'], ['London', 'Edinburgh'], ['LosAngeles', 'LasVegas'], ['Melbourne', 'Hobart']]) expect(st(a)).not.toBe(st(b));
  });
  it('has them the right size and the right way out', () => {
    expect(Math.abs(size(st('Melbourne')) / 227 - 1)).toBeLessThan(0.05);
    expect(Math.abs(size(st('LosAngeles')) / 410 - 1)).toBeLessThan(0.06);
    expect(Math.abs(size(st('London')) / 130 - 1)).toBeLessThan(0.06);
    for (let i = 0; i < states.areas.length; i++) for (const p of outline(states, i)) expect(geoArea({ type: 'Polygon', coordinates: p })).toBeLessThan(1);
  });
  it('knows cities by their outline, and open country has none', () => {
    expect(tn('Melbourne')).toBeGreaterThanOrEqual(0);
    expect(tn('Melbourne')).not.toBe(tn('Geelong'));
    expect(size(tn('Melbourne'), towns)).toBeGreaterThan(0.8);
    expect(areaAt(towns, 131.03, -25.34, 6)).toBe(-1);
    expect(areaAt(states, -150, 0, 30)).toBe(-1);
  });
  it('thins without losing the shape', () => {
    const full = outline(states, st('Melbourne')), less = thin(full, 0.09), count = (a: number[][][][]) => a.flat(2).length;
    expect(count(less)).toBeLessThan(count(full) * 0.6);
    expect(geoContains({ type: 'MultiPolygon', coordinates: less }, [144.96, -37])).toBe(true);
  });
  it('lights every state a drive goes through, in order, and none it only runs beside', () => {
    const roads = decode(gunzipSync(readFileSync(new URL('../earth/roads.bin', import.meta.url))));
    const drive = (a: [number, number], b: [number, number]) => { const l = findRoute(roads, 'car', { lat: a[0], lon: a[1] }, { lat: b[0], lon: b[1] })!, n = Math.round(lineKm(l)); return crossed(states, evenly(l, n), lineKm(l) / n, 5); };
    const at = (lat: number, lon: number) => areaAt(states, lon, lat, 30), Brisbane: [number, number] = [-27.47, 153.03];
    const north = drive(P.Melbourne, Brisbane);
    expect(north.map(c => c.i)).toEqual([st('Melbourne'), at(-32.25, 148.6), at(...Brisbane)]);
    expect(north[0].at).toBeLessThan(0.02);
    for (let i = 1; i < north.length; i++) expect(north[i].at).toBeGreaterThan(north[i - 1].at);
    for (const c of north) expect(areaAt(states, c.lon, c.lat, 0)).toBe(c.i);
    expect(drive(P.Melbourne, P.Geelong).map(c => c.i)).toEqual([st('Melbourne')]);
    // Los Angeles to Denver goes by way of Nevada and Utah, or Arizona and New Mexico.
    expect(drive(P.LosAngeles, [39.74, -104.99]).length).toBeGreaterThanOrEqual(4);
  });
});
