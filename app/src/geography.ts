import { geoCentroid, geoContains, geoDistance } from 'd3-geo';
import { feature, mesh } from 'topojson-client';

export interface Shape { coords: number[][][] | number[][]; c: [number, number]; r: number }
export interface Country { id: string; shapes: Shape[] }

export const bound = (pts: number[][]): Pick<Shape, 'c' | 'r'> => {
  const c = geoCentroid({ type: 'MultiPoint', coordinates: pts });
  return { c, r: Math.max(...pts.map(p => geoDistance(c, p as [number, number]))) };
};
export function countriesOf(w: any): Country[] {
  return (feature(w, w.objects.countries) as any).features.filter((f: any) => f.geometry).map((f: any) => {
    const polys: number[][][][] = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    return { id: `${f.id}|${f.properties?.name}`, shapes: polys.map(p => ({ coords: p, ...bound(p[0]) })) };
  });
}

/** Each stretch of land, whichever way the file has them grouped. */
export const landOf = (g: any): number[][][][] => (g.features ?? [g]).flatMap((f: any) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates));

export interface World { borders: Shape[]; land: Shape[]; countries: Country[] }
let world: World | null = null, loading: Promise<World> | null = null;
export function loadWorld(): Promise<World> {
  return (loading ??= import('world-atlas/countries-50m.json').then(m => {
    const w = m.default as any;
    return (world = {
      borders: (mesh(w, w.objects.countries, (a, b) => a !== b) as any).coordinates.map((l: number[][]) => ({ coords: l, ...bound(l) })),
      land: landOf(feature(w, w.objects.land)).map(p => ({ coords: p, ...bound(p[0]) })), countries: countriesOf(w),
    });
  }));
}

/** Small islands and harbours can sit just off a simplified coast, so feel outwards a little before giving up. */
function feel<T>(lon: number, lat: number, test: (p: [number, number]) => T | null): T | null {
  for (const d of [0, 0.12, 0.35, 0.8]) for (let k = 0; k < (d ? 8 : 1); k++) {
    const a = (k * Math.PI) / 4, hit = test([lon + (d * Math.cos(a)) / Math.max(0.2, Math.cos((lat * Math.PI) / 180)), Math.max(-89, Math.min(89, lat + d * Math.sin(a)))]);
    if (hit) return hit;
  }
  return null;
}
const holds = (s: Shape, p: [number, number]) => geoDistance(p, s.c) <= s.r + 0.001 && geoContains({ type: 'Polygon', coordinates: s.coords as number[][][] }, p);
const placed = new WeakMap<Country[], Map<string, Country | null>>();
/** Asked about every stop whenever anything changes, so each place is worked out once. */
export function findCountry(countries: Country[], lon: number, lat: number): Country | null {
  let known = placed.get(countries);
  if (!known) placed.set(countries, (known = new Map()));
  const key = `${lon},${lat}`;
  if (!known.has(key)) known.set(key, feel(lon, lat, p => countries.find(c => c.shapes.some(s => holds(s, p))) ?? null));
  return known.get(key)!;
}

const lands = new Map<string, Shape | null>();
/** The island or continent a place is on. Null until the map has loaded, or far out at sea. */
export function landmass(lon: number, lat: number): Shape | null {
  if (!world) return null;
  const key = `${lon.toFixed(2)},${lat.toFixed(2)}`;
  if (!lands.has(key)) lands.set(key, feel(lon, lat, p => world!.land.find(s => holds(s, p)) ?? null));
  return lands.get(key)!;
}
