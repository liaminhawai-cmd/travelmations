import { km } from './geo';
import { guessMode } from './transport';
import { nameFor } from './places';
import { HOME_KM, homeAt } from './home';
import { DAY } from './dates';
import { findVisits, included, isPlaced, joinAsked, makeStop, ordered, type Placed, type Trip } from './trip';
import type { Edits, Photo, Step, Visit } from './types';

/** How far a photo can be from a place on the list and still belong to it. A park or an island is wide. */
const NEAR = 60;
/** Years are all the list knows, and a summer can run over New Year. */
const SPILL = 21 * DAY;

/**
 * Which step each visit belongs to, or -1. Both lists are in order, so of all the ways to match them that never
 * go backwards, take the one that puts the most photos close to where they belong.
 */
export function match(visits: { lat: number; lon: number; from: number; to: number; weight: number }[], steps: Step[]): number[] {
  const n = steps.length, worth = (v: (typeof visits)[0], s: Step) => {
    if (v.to < Date.UTC(s.year, 0, 1) - SPILL || v.from > Date.UTC(s.year + 1, 0, 1) + SPILL) return 0;
    const d = km(v, s);
    return d > NEAR ? 0 : Math.sqrt(v.weight) * (1.05 - d / NEAR);
  };
  let best = new Float64Array(n + 1);
  const took: Uint8Array[] = [], stay: Uint8Array[] = [];
  for (const v of visits) {
    const next = new Float64Array(n + 1), t = new Uint8Array(n + 1), back = new Uint8Array(n + 1);
    next[0] = best[0];
    for (let j = 1; j <= n; j++) {
      const w = worth(v, steps[j - 1]), here = best[j] + w;
      t[j] = +(w > 0); next[j] = here;
      if (next[j - 1] >= here) { next[j] = next[j - 1]; back[j] = 1; }
    }
    took.push(t); stay.push(back); best = next;
  }
  const out = visits.map(() => -1);
  for (let i = visits.length - 1, j = n; i >= 0; i--) { while (j && stay[i][j]) j--; if (j && took[i][j]) out[i] = j - 1; }
  // The list may have a year's places in the wrong order. Close by and in the right year is still a match.
  return out.map((j, i) => {
    if (j >= 0) return j;
    let b = -1, most = 0;
    steps.forEach((s, k) => { const w = worth(visits[i], s); if (w > most) { most = w; b = k; } });
    return b;
  });
}

/** A journey written out in advance, place by place. Photos open at the places they belong to, and any others are added in between. */
export function tell(steps: Step[], photos: Photo[], edits: Edits, lap: number): Trip {
  const placed = photos.filter(isPlaced), inRange = placed.filter(p => p.wall >= (edits.from ?? -Infinity) && p.wall <= (edits.to ?? Infinity));
  const found = findVisits(inRange, edits.reach ?? 25), typed: Visit[] = (edits.stays ?? []).flatMap(s => findVisits([{ id: s.id, name: '', t: s.from, wall: s.from, precision: s.precision, say: s.say, timeSource: 'user', placeSource: 'user', lat: s.lat, lon: s.lon, placeName: s.label, modified: 0, aspect: 1, score: 0, hash: '', ghost: true } as Placed], 1));
  const years = new Map<number, number>(), nth = steps.map(s => { const k = years.get(s.year) ?? 0; years.set(s.year, k + 1); return k; });
  const time = steps.map((s, i) => s.span?.[0] ?? Date.UTC(s.year, 0, 1) + ((nth[i] + 0.5) / years.get(s.year)!) * 365 * DAY);
  const homes = edits.homes ?? [], isHome = (p: { lat: number; lon: number }, t: number) => { const h = homes[homeAt(homes, t)]; return !!h && !h.none && km(h, p) < HOME_KM / 8; };

  const to = match(found.map(v => ({ lat: v.lat, lon: v.lon, from: v.photos[0].wall!, to: v.photos.at(-1)!.wall!, weight: v.density })), steps);
  const inside = steps.map((): Placed[] => []), extra = steps.map((): Visit[] => []), before: Visit[] = [], quiet: Visit[] = [];
  let last = -1;
  const between = (v: Visit) => { const y = new Date(v.photos[0].wall!).getUTCFullYear(), at = Math.max(last, steps.findLastIndex(s => s.year < y)); (at < 0 ? before : extra[at]).push(v); };
  found.forEach((v, i) => {
    if (to[i] >= 0) { inside[to[i]].push(...(v.photos as Placed[])); last = to[i]; return; }
    const say = included(v, edits);
    if (say ?? (v.density >= 3 || found.length <= 6)) between(v); else quiet.push(v);
  });
  last = -1; typed.forEach(between);

  const visits = [...before, ...steps.flatMap((s, i) => {
    const ph = inside[i].sort((a, b) => a.t - b.t);
    const v: Visit & { step: number } = { photos: ph, lat: s.lat, lon: s.lon, density: ph.length, key: s.id, step: i, place: { name: s.name, country: nameFor(s.lat, s.lon).country }, home: isHome(s, time[i]) || undefined, label: s.dates ?? (ph.length ? undefined : String(s.year)), span: s.span ?? [time[i], time[i]] };
    return [v, ...extra[i]];
  })] as (Visit & { step?: number })[];
  const on = visits.filter(v => included(v, edits) !== false), off = visits.filter(v => included(v, edits) === false);
  const stops = joinAsked(on, edits.joins ?? {}).map(v => makeStop(v, edits, lap)).filter(s => s.shown.length || s.stays || (s as { step?: number }).step !== undefined);
  stops.forEach((s, i) => {
    const step = (s as { step?: number }).step, from = stops[i - 1] as (Visit & { step?: number }) | undefined, told = step === undefined ? undefined : steps[step], own = edits.legs?.[s.key];
    const straightOn = told && from?.step === step! - 1;
    if (i) { s.by = own ?? (told && straightOn ? told.by : guessMode(from!, s, false)); s.guessed = !own && !straightOn; }
    if (!told) return;
    s.note = told.note;
    // The way it was drawn holds only from the place before, by the same transport.
    if (straightOn && told.path && s.by === told.by) { s.path = told.path; s.traced = true; }
  });
  const walls = placed.map(p => p.wall), first = Date.UTC(steps[0].year, 0, 1);
  return {
    stops, quiet: [...quiet, ...off].map(v => makeStop(v, edits, lap)), total: inRange.length, autoTarget: 0, maxTarget: 0,
    from: Math.min(first, ...ordered(walls)), to: Math.max(time.at(-1)!, ...ordered(walls)), title: edits.title || `${steps[0].year} to ${steps.at(-1)!.year}`, homes, reach: edits.reach ?? 25,
  };
}
