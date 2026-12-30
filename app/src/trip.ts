import { HOUR, dateRange, slack } from './dates';
import { centre, clamp, km } from './geo';
import { guessMode } from './transport';
import { nameFor } from './places';
import { AWAY_MAX, HOME_KM, homeAt, inferHomes } from './home';
import type { Edits, Home, Photo, Size, Stop, Visit } from './types';

export type Placed = Photo & { t: number; wall: number; lat: number; lon: number };
export const isPlaced = (p: Photo): p is Placed => p.t !== null && p.wall !== null && p.lat !== null && p.lon !== null;

/** A burst of ten frames is one moment, not ten. */
const BURST = 40_000;
/** Longest gap over which one photo may borrow another's location without asking. */
const BORROW = 2 * HOUR;
/** Or, if the photos before and after were both taken in one place, how far apart those two can be. */
const BRACKET = 48 * HOUR;
export const MAX_AUTO_STOPS = 16;

/** Photos with a time but no place take the place of a photo shot shortly before or after. */
export function borrowPlaces(photos: Photo[]) {
  const known = photos.filter(p => isPlaced(p) && p.precision === 'exact' && p.placeSource !== 'nearby').sort((a, b) => a.t! - b.t!);
  if (!known.length) return;
  for (const p of photos) {
    if (p.lat !== null || p.t === null || p.precision !== 'exact') continue;
    const { before, after } = around(known, p.t);
    const near = !before ? after : !after ? before : p.t - before.t! <= after.t! - p.t ? before : after;
    const between = before && after && after.t! - before.t! <= BRACKET && km(before as Placed, after as Placed) < 30;
    if (near && (between || Math.abs(near.t! - p.t) <= BORROW)) {
      p.lat = near.lat; p.lon = near.lon; p.placeName = near.placeName; p.placeSource = 'nearby';
    }
  }
}
function around(sorted: Photo[], t: number): { before?: Photo; after?: Photo } {
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m].t! < t) lo = m + 1; else hi = m; }
  return { before: sorted[lo - 1], after: sorted[lo] };
}

/** How far apart two photos can be and still count as one place. Grows with the size of the trip. */
export function reach(photos: Placed[]) {
  const c = centre(photos);
  const d = photos.map(p => km(c, p)).sort((a, b) => a - b);
  return clamp((d[Math.floor(d.length * 0.95)] ?? 0) * 0.03, 2, 60);
}

function visit(photos: Placed[]): Visit {
  let density = 0, last = -Infinity;
  for (const p of photos) {
    if (p.precision !== 'exact' || p.t - last > BURST) density++;
    last = p.t;
  }
  return { photos, ...centre(photos), density };
}

/** Splits the photos, in time order, into stays in one place. */
export function findVisits(all: Placed[], R: number): Visit[] {
  const visits: Visit[] = [];
  const byTime = (a: Placed, b: Placed) => a.t - b.t || a.lat - b.lat || a.lon - b.lon;
  let cur: Placed[] = [], c = { lat: 0, lon: 0 };
  for (const p of all.filter(p => slack[p.precision] < 2 * 24 * HOUR).sort(byTime)) {
    if (cur.length && km(c, p) > R) { visits.push(visit(cur)); cur = []; }
    cur.push(p);
    // Running mean is plenty at this scale, except across the date line.
    const n = cur.length;
    c = n === 1 || Math.abs(p.lon - c.lon) > 90 ? { lat: p.lat, lon: p.lon } : { lat: c.lat + (p.lat - c.lat) / n, lon: c.lon + (p.lon - c.lon) / n };
  }
  if (cur.length) visits.push(visit(cur));

  // "Sometime in 2019" joins a dated stay at the same place if there is one, else stands alone.
  const loose: { photos: Placed[]; at: Placed }[] = [];
  for (const p of all.filter(p => slack[p.precision] >= 2 * 24 * HOUR).sort(byTime)) {
    const s = slack[p.precision];
    const i = visits.findIndex(v => km(v, p) <= R && (v.photos[0].t ?? 0) - s <= p.t && (v.photos.at(-1)!.t ?? 0) + s >= p.t);
    if (i >= 0) { visits[i] = visit([...(visits[i].photos as Placed[]), p]); continue; }
    const g = loose.find(g => km(g.at, p) <= R && Math.abs(g.at.t - p.t) <= s);
    if (g) g.photos.push(p); else loose.push({ photos: [p], at: p });
  }
  return [...visits, ...loose.map(g => visit(g.photos))].sort((a, b) => a.photos[0].t! - b.photos[0].t!);
}

/** Joins neighbours in the list that are the same place, so a dropped day trip leaves one stay, not two. */
function joinNeighbours(visits: Visit[], R: number, apart: (a: Visit, b: Visit) => boolean = () => false): Visit[] {
  const out: Visit[] = [];
  for (const v of visits) {
    const last = out.at(-1);
    if (last && km(last, v) <= R && !apart(last, v)) out[out.length - 1] = visit([...last.photos, ...v.photos] as Placed[]);
    else out.push(v);
  }
  return out;
}

/** Joins the stops the user grouped by hand, however far apart they are. */
function joinAsked(visits: Visit[], joins: Record<string, string>): Visit[] {
  const out: Visit[] = [];
  const ids = (v: Visit) => [...(v.key ? [v.key] : []), ...v.photos.map(p => p.id)];
  for (const v of visits) {
    const last = out.at(-1);
    if (last && ids(v).some(id => joins[id] && ids(last).includes(joins[id]))) {
      // The pin and the name stay with home, or else the bigger of the two, not some paddock halfway between.
      const big = last.home ? last : v.home || v.density > last.density ? v : last, photos = [...last.photos, ...v.photos] as Placed[];
      out[out.length - 1] = photos.length ? { ...visit(photos), lat: big.lat, lon: big.lon, place: big.place } : last;
    } else out.push(v);
  }
  return out;
}

/** Cuts a stay in two wherever you must have gone home in the middle of it. */
function splitReturns(v: Visit, apart: (a: Photo, b: Photo) => boolean): Visit[] {
  if (v.photos.some(p => slack[p.precision] >= 2 * 24 * HOUR)) return [v];
  const parts: Placed[][] = [[]];
  (v.photos as Placed[]).forEach((p, i) => { if (i && apart(v.photos[i - 1], p)) parts.push([]); parts.at(-1)!.push(p); });
  return parts.length > 1 ? parts.map(visit) : [v];
}

/** Puts home at both ends and between trips, with whatever photos were taken there in the meantime. */
function addHomes(away: Visit[], atHome: Placed[], homes: Home[], returned: (a: Photo, b: Photo) => boolean): Visit[] {
  const out: Visit[] = [];
  for (let i = 0; i <= away.length; i++) {
    const before = away[i - 1]?.photos.at(-1), after = away[i]?.photos[0];
    if (!before || !after || returned(before, after)) {
      const here = atHome.filter(p => (!before || p.t >= before.t!) && (!after || p.t < after.t!));
      const a = before ? homeAt(homes, before.wall!) : -1, b = after ? homeAt(homes, after.wall!) : -1;
      homes.forEach((h, k) => {
        const photos = here.filter(p => homeAt(homes, p.wall) === k);
        if (h.none || (!photos.length && k !== a && k !== b)) return;
        out.push({ photos, lat: h.lat, lon: h.lon, density: photos.length ? visit(photos).density : 0, home: true, place: h, key: photos[0]?.id ?? `home:${k}:${after?.id ?? 'end'}` });
      });
    }
    if (away[i]) out.push(away[i]);
  }
  return out;
}

const hamming = (a: string, b: string) => {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
  return n;
};
export const showCount = (n: number) => (n <= 5 ? n : clamp(Math.round(1.6 * Math.sqrt(n)), 5, 14));

/** Even spread through the stay, best frame of each slice, near-duplicates skipped. */
export function pickDefaults(photos: Photo[], lap = 0): Photo[] {
  const k = showCount(photos.length);
  const out: Photo[] = [];
  for (let i = 0; i < k; i++) {
    const slice = photos.slice(Math.floor((i * photos.length) / k), Math.floor(((i + 1) * photos.length) / k)).sort((a, b) => b.score - a.score);
    // Each lap of the screensaver leads with the next-best frame. Unranked ones (below -5) only have a small copy.
    const good = slice.filter(p => p.score > -5).length;
    if (lap && good > 1) slice.unshift(...slice.splice(lap % good, good - (lap % good)));
    const fresh = slice.find(p => !p.hash || !out.some(o => o.hash && hamming(o.hash, p.hash) < 7));
    if (fresh) out.push(fresh);
    else if (!out.length) out.push(slice[0]);
  }
  return out;
}

const AT_HOME = 3;
function makeStop(v: Visit, edits: Edits, lap: number): Stop {
  const override = [edits.stops[v.key ?? ''], ...v.photos.map(p => edits.stops[p.id])].find(o => o?.name !== undefined);
  const auto = v.place ?? nameFor(v.lat, v.lon, edits.reach);
  // A name the user typed for the place wins over the nearest town.
  const typed = v.photos.find(p => p.placeName)?.placeName?.split(', ');
  const auto2 = v.place ?? (typed ? { name: typed[0], country: typed.length > 1 ? typed.at(-1)! : '' } : auto);
  const defaults = new Set(pickDefaults(v.photos, v.photos.some(p => edits.pick[p.id] !== undefined || edits.size[p.id]) ? 0 : lap));
  // Home is where you pass through: a few photos, unless you ask for more.
  if (v.home && defaults.size > AT_HOME) { const d = [...defaults]; defaults.clear(); for (let i = 0; i < AT_HOME; i++) defaults.add(d[Math.floor(((i + 0.5) * d.length) / AT_HOME)]); }
  const chosen = v.photos.filter(p => edits.pick[p.id] ?? defaults.has(p));
  const best = chosen.length >= 3 ? chosen.reduce((a, b) => (b.score > a.score ? b : a)) : null;
  const first = v.photos[0], last = v.photos.at(-1)!;
  const rough = v.photos.reduce((m, p) => (slack[p.precision] < slack[m] ? p.precision : m), first?.precision);
  return {
    ...v,
    key: v.key ?? first.id, by: 'plane', guessed: true,
    name: override?.name || auto2.name,
    country: auto2.country,
    dates: first ? dateRange(first.wall!, last.wall!, rough) : 'Home',
    shown: chosen.map(photo => ({ photo, size: edits.size[photo.id] ?? ((photo === best ? 3 : 2) as Size) })),
  };
}

/** Takes a stop out, and with it anything grouped into it. */
export function leaveOut(e: Edits, s: Stop) {
  for (const p of s.photos) if (e.stops[p.id]) delete e.stops[p.id].include;
  for (const id of [s.key, ...s.photos.map(p => p.id).filter(id => e.joins?.[id])]) e.stops[id] = { ...e.stops[id], include: false };
}

export interface Trip { stops: Stop[]; quiet: Stop[]; total: number; autoTarget: number; maxTarget: number; from: number; to: number; title: string; homes: Home[] }

const included = (v: Visit, edits: Edits) => [edits.stops[v.key ?? '']?.include, ...v.photos.map(p => edits.stops[p.id]?.include)].find(x => x !== undefined);

export function buildTrip(photos: Photo[], edits: Edits, lap = 0): Trip {
  const placed = photos.filter(isPlaced);
  const walls = placed.map(p => p.wall).sort((a, b) => a - b);
  const from = walls[0] ?? 0, to = walls.at(-1) ?? 0;
  const inRange = placed.filter(p => p.wall >= (edits.from ?? -Infinity) && p.wall <= (edits.to ?? Infinity));
  const R = edits.reach ?? (inRange.length ? reach(inRange) : 1);
  const homes = edits.homes ?? inferHomes(placed);
  const isHome = (p: Placed) => { const h = homes[homeAt(homes, p.wall)]; return !!h && !h.none && km(h, p) <= HOME_KM; };
  const out = homes.length ? inRange.filter(p => !isHome(p)) : inRange;
  // With no trips to come back from, home is just the place the photos are.
  const based = out.length > 0 && out.length < inRange.length || (out.length > 0 && !!edits.homes?.length);
  const atHome = based ? inRange.filter(isHome).sort((a, b) => a.t - b.t) : [];
  const returned = (a: Photo, b: Photo) => {
    if (!based) return false;
    let lo = 0, hi = atHome.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (atHome[m].t < a.t!) lo = m + 1; else hi = m; }
    if (atHome[lo] && atHome[lo].t < b.t!) return true;
    const h = homes[homeAt(homes, b.wall!)];
    return !!h && !h.none && b.t! - a.t! > AWAY_MAX;
  };
  const apart = (a: Visit, b: Visit) => returned(a.photos.at(-1)!, b.photos[0]);
  const raw = joinNeighbours(findVisits(based ? out : inRange, R).flatMap(v => (based ? splitReturns(v, returned) : [v])).sort((a, b) => a.photos[0].t! - b.photos[0].t!), R, apart);

  // Passing places first: a couple of frames from a train window is not a stop, unless that is all there is.
  const enough = raw.length <= 6 ? 1 : 3;
  const forced = (v: Visit) => included(v, edits) === true;
  const banned = (v: Visit) => included(v, edits) === false;
  const major = joinNeighbours(raw.filter(v => v.density >= enough || forced(v)), R, apart);
  const pool = major.length ? major : raw;
  const autoTarget = Math.min(pool.length, MAX_AUTO_STOPS);
  const want = edits.target ?? autoTarget;
  const ranked = [...pool].sort((a, b) => +forced(b) - +forced(a) || b.density - a.density);
  const keep = new Set(ranked.slice(0, Math.max(want, ranked.filter(forced).length)).filter(v => !banned(v)));
  const away = joinNeighbours(pool.filter(v => keep.has(v)), R, apart);
  const whole = based ? addHomes(away, atHome, homes, returned) : away;
  const kept = joinAsked(whole.filter(v => !v.home || !banned(v)), edits.joins ?? {});
  const used = new Set(kept.flatMap(v => v.photos));
  const quiet = [...raw.filter(v => !v.photos.every(p => used.has(p))), ...whole.filter(v => v.home && banned(v))];

  const stops = kept.map(v => makeStop(v, edits, lap)).filter(s => s.shown.length || s.home);
  stops.forEach((s, i) => {
    if (!i) return;
    // A choice made for a stop now inside a bigger one must not take over the bigger one's journey.
    const near = s.photos.find(p => edits.legs?.[p.id] && p.t! - s.photos[0].t! < 2 * HOUR);
    const chosen = near ? edits.legs![near.id] : edits.legs?.[s.key], from = stops[i - 1];
    s.by = chosen ?? guessMode(from, s, !!from.country && !!s.country && from.country !== s.country);
    s.guessed = !chosen;
  });
  // A stop with every photo switched off still has to be reachable in the editor.
  const empty = kept.map(v => makeStop(v, edits, lap)).filter(s => !s.shown.length && !s.home);
  return {
    stops, quiet: [...quiet.map(v => makeStop(v, edits, lap)), ...empty], total: inRange.length,
    autoTarget, maxTarget: pool.length, from, to,
    title: edits.title || autoTitle(stops), homes: based || edits.homes ? homes : [],
  };
}

function autoTitle(all: Stop[]): string {
  const trips = all.filter(s => !s.home), stops = trips.length ? trips : all;
  const c = [...new Set(stops.map(s => s.country).filter(Boolean))];
  if (stops.length === 1) return stops[0].name;
  if (c.length === 1) return c[0];
  if (c.length === 2) return `${c[0]} and ${c[1]}`;
  if (c.length === 3) return `${c[0]}, ${c[1]} and ${c[2]}`;
  return stops.length ? `${stops[0].name} to ${stops.at(-1)!.name}` : 'Your trip';
}
