import { clamp, km } from './geo';

export interface Place { name: string; cc: string; lat: number; lon: number; pop: number; key: string; /** Only where one name covers a dozen towns. */ state?: string; suburb?: boolean }

let places: Place[] = [];
export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const regions = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'code' });
export const countryName = (cc: string) => (cc ? regions.of(cc) ?? cc : '');

export function setPlaces(raw: string) {
  named.clear();
  places = raw.split('\n').map(row => {
    const [name, cc, lat, lon, pop, state, suburb] = row.split('|');
    return { name, cc, lat: +lat, lon: +lon, pop: +pop, key: fold(name), state: state || undefined, suburb: !!suburb };
  });
}
export async function loadPlaces() {
  if (!places.length) setPlaces((await import('./data/cities.txt?raw')).default);
}

export function countries(): { cc: string; name: string }[] {
  return [...new Set(places.map(p => p.cc))].map(cc => ({ cc, name: countryName(cc) })).sort((a, b) => a.name.localeCompare(b.name));
}
export const placeLabel = (p: Place) => [p.name, p.state, countryName(p.cc)].filter((s, i, a) => s && a.indexOf(s) === i).join(', ');
/** The biggest town stands in for a country when that is all the user remembers. */
export const mainTown = (cc: string) => places.find(p => p.cc === cc);

/** The likeliest towns first: an exact name, then countries already on the map, then size. */
export function search(query: string, cc = '', limit = 7, used: { lat: number; lon: number; label: string }[] = []): Place[] {
  const [head, ...rest] = query.split(',');
  const q = fold(head.trim());
  const tail = fold(rest.join(',').trim());
  if (!q) return [];
  const starts: Place[] = [], inside: Place[] = [];
  for (const p of places) {
    if (cc && p.cc !== cc) continue;
    if (tail && !fold(countryName(p.cc)).startsWith(tail) && !(p.state && fold(p.state).startsWith(tail))) continue;
    if (p.key.startsWith(q)) starts.push(p);
    else if (inside.length < limit && p.key.includes(' ' + q)) inside.push(p);
    if (starts.length >= limit * 30) break;
  }
  const lands = new Set(used.map(u => u.label.split(', ').at(-1)));
  // Near somewhere already used counts for a lot: the next suburb lived in is likelier than a namesake overseas.
  const pull = new Map(starts.map(p => [p, Math.sqrt(p.pop + 1) * (lands.has(countryName(p.cc)) ? 6 : 1) * (used.some(u => km(u, p) < 120) ? 6 : 1)]));
  starts.sort((a, b) => +(b.key === q) - +(a.key === q) || pull.get(b)! - pull.get(a)!);
  return [...starts, ...inside].slice(0, limit);
}

/** A name a traveller would use: a well-known city beats the suburb a kilometre closer. */
/** `within` is how wide the stop is: the wider, the more it is named for the big town rather than the suburb in the middle. */
/** Asked for every stop each time anything changes, and it goes through every town there is. */
const named = new Map<string, { name: string; country: string }>();
export function nameFor(lat: number, lon: number, within = 0): { name: string; country: string } {
  const key = `${lat},${lon},${within}`;
  let was = named.get(key);
  if (!was) { was = lookUp(lat, lon, within); if (places.length) { if (named.size > 5000) named.clear(); named.set(key, was); } }
  return { ...was };
}
function lookUp(lat: number, lon: number, within: number): { name: string; country: string } {
  let best: Place | null = null, bestScore = 0, nearest: Place | null = null, nearestKm = Infinity;
  const latWindow = 4;
  for (const p of places) {
    if (p.suburb || Math.abs(p.lat - lat) > latWindow) continue;
    const d = km({ lat, lon }, p);
    if (d < nearestKm) { nearestKm = d; nearest = p; }
    if (d > Math.max(30, within)) continue;
    const score = Math.sqrt(p.pop) / (1 + (d / Math.max(6, within / 3)) ** 2);
    if (score > bestScore) { bestScore = score; best = p; }
  }
  if (best) return { name: best.name, country: countryName(best.cc) };
  if (nearest && nearestKm < 250) return { name: `Near ${nearest.name}`, country: countryName(nearest.cc) };
  const c = (v: number, pos: string, neg: string) => `${Math.abs(clamp(v, -180, 180)).toFixed(1)}°${v < 0 ? neg : pos}`;
  return { name: `${c(lat, 'N', 'S')} ${c(lon, 'E', 'W')}`, country: '' };
}
