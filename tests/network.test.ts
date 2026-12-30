import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decode, evenly, findRoute, lineKm } from '../app/src/network';
import type { Mode } from '../app/src/types';

const open = (n: string) => decode(gunzipSync(readFileSync(new URL(`../earth/${n}.bin`, import.meta.url))));
const roads = open('roads'), rails = open('rails');
const P: Record<string, [number, number]> = {
  Melbourne: [-37.81, 144.96], Sydney: [-33.87, 151.21], Devonport: [-41.18, 146.35], Perth: [-31.95, 115.86], Paris: [48.86, 2.35], Lyon: [45.76, 4.84], London: [51.51, -0.13], Edinburgh: [55.95, -3.19],
  Tokyo: [35.68, 139.76], Kyoto: [35.01, 135.77], Hanoi: [21.03, 105.85], Saigon: [10.78, 106.7], LosAngeles: [34.05, -118.24], LasVegas: [36.17, -115.14], Rome: [41.9, 12.5], Florence: [43.77, 11.26], Auckland: [-36.85, 174.76], Honolulu: [21.31, -157.86], Wellington: [-41.29, 174.78], Picton: [-41.29, 174.0], Geelong: [-38.15, 144.36], Lisbon: [38.72, -9.14], Porto: [41.15, -8.61], Delhi: [28.61, 77.21], Agra: [27.18, 78.01], Cusco: [-13.53, -71.97], Lima: [-12.05, -77.04],
};
const go = (m: Mode, a: string, b: string) => { const at = (n: string) => ({ lat: P[n][0], lon: P[n][1] }); return findRoute(m === 'train' ? rails : roads, m, at(a), at(b)); };

describe('real routes', () => {
  // Known distances by road or rail, in km. Rome to Florence is the old line: the fast one is not in the data.
  it.each<[Mode, string, string, number]>([
    ['car', 'Melbourne', 'Sydney', 878], ['bus', 'Melbourne', 'Geelong', 75], ['car', 'Melbourne', 'Perth', 3420], ['car', 'LosAngeles', 'LasVegas', 435], ['car', 'Paris', 'Lyon', 465], ['bus', 'Lisbon', 'Porto', 313], ['car', 'Delhi', 'Agra', 210],
    ['train', 'Paris', 'Lyon', 430], ['train', 'London', 'Edinburgh', 632], ['train', 'Tokyo', 'Kyoto', 476], ['train', 'Hanoi', 'Saigon', 1726], ['train', 'Rome', 'Florence', 314], ['train', 'Melbourne', 'Sydney', 960], ['train', 'London', 'Paris', 492],
  ])('%s from %s to %s', (m, a, b, km) => {
    const l = go(m, a, b);
    expect(l).not.toBeNull();
    expect(Math.abs(lineKm(l!) / km - 1)).toBeLessThan(0.15);
  });
  it('takes the ferry where there is one, and gives up where there is no way', () => {
    expect(go('ferry', 'Wellington', 'Picton')).not.toBeNull();
    expect(go('car', 'Melbourne', 'Devonport')).not.toBeNull();
    expect(go('car', 'Auckland', 'Honolulu')).toBeNull();
    expect(go('train', 'Auckland', 'Sydney')).toBeNull();
    expect(go('ferry', 'Paris', 'Lyon')).toBeNull();
    expect(go('plane', 'Paris', 'Lyon')).toBeNull();
  });
  it('comes up short on mountain switchbacks, which the data smooths out', () => {
    const km = lineKm(go('bus', 'Lima', 'Cusco')!); // 1,105 km in life
    expect(km).toBeGreaterThan(650);
    expect(km).toBeLessThan(1105);
  });
  it('spaces points evenly', () => {
    const l = go('car', 'Melbourne', 'Sydney')!, p = evenly(l, 200), gaps = p.slice(1).map((q, i) => lineKm([[p[i].lon, p[i].lat], [q.lon, q.lat]]));
    expect(p.length).toBe(201);
    expect(Math.max(...gaps)).toBeLessThan((lineKm(l) / 200) * 1.01);
  });
});
