import { HOUR, roughDate, zoneFromLon } from './dates';
import { km } from './geo';
import { isPlaced } from './trip';
import type { Photo, Precision } from './types';

export interface Group { photos: Photo[]; place: boolean; time: boolean }
const GAP = 10 * HOUR;

/** Sorts photos lacking a place or date into batches that most likely share an answer. */
export function groupMissing(photos: Photo[]): Group[] {
  const split = (list: Photo[], key: (p: Photo) => number, flags: Omit<Group, 'photos'>) => {
    const out: Group[] = [];
    for (const p of [...list].sort((a, b) => key(a) - key(b) || a.name.localeCompare(b.name, undefined, { numeric: true }))) {
      const g = out.at(-1);
      if (g && key(p) - key(g.photos.at(-1)!) <= GAP) g.photos.push(p); else out.push({ photos: [p], ...flags });
    }
    return out;
  };
  const noPlace = photos.filter(p => p.lat === null && p.t !== null), noTime = photos.filter(p => p.lat !== null && p.t === null);
  const byPlace: Group[] = [];
  for (const p of noTime) {
    const g = byPlace.find(g => km(g.photos[0] as any, p as any) < 30);
    if (g) g.photos.push(p); else byPlace.push({ photos: [p], place: false, time: true });
  }
  return [
    ...split(noPlace, p => p.t!, { place: true, time: false }), ...byPlace,
    ...split(photos.filter(p => p.lat === null && p.t === null), p => p.modified, { place: true, time: true }),
  ];
}

/** Placed photos closest in time first, one per place: the likely answers to "where was this?". */
export function likelyPlaces(group: Photo[], all: Photo[], name: (p: Photo) => string, max = 4) {
  const t = group.find(p => p.t !== null)?.t ?? null, out: { label: string; photo: Photo }[] = [];
  const known = all.filter(p => isPlaced(p) && !group.includes(p));
  if (t !== null) known.sort((a, b) => Math.abs(a.t! - t) - Math.abs(b.t! - t));
  const seen: Photo[] = [];
  for (const p of known) {
    if (seen.some(s => km(s as any, p as any) < 15)) continue;
    seen.push(p);
    out.push({ label: name(p), photo: p });
    if (out.length >= max) break;
  }
  return out;
}

export interface Answer { place?: { lat: number; lon: number; label: string }; date?: { year: number; month?: number; day?: number; hour?: number } }

export function applyAnswer(photos: Photo[], a: Answer) {
  photos.forEach((p, i) => {
    if (a.place) {
      p.lat = a.place.lat; p.lon = a.place.lon; p.placeName = a.place.label; p.placeSource = 'user';
    }
    if (a.date) {
      const d: { wall: number; precision: Precision } = roughDate(a.date.year, a.date.month, a.date.day, a.date.hour);
      // A minute apart keeps the batch in file order.
      p.wall = d.wall + i * 60_000; p.precision = d.precision; p.timeSource = 'user';
      p.t = p.wall - (p.lon !== null ? zoneFromLon(p.lon) : 0);
    }
  });
}
