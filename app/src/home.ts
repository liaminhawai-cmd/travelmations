import { DAY } from './dates';
import { km } from './geo';
import { nameFor } from './places';
import type { Home, Photo } from './types';

/** Anywhere this close to home counts as being home. */
export const HOME_KM = 40;
/** This long without a photo and you probably went home in between. */
export const AWAY_MAX = 21 * DAY;
/** Months of evidence needed, how much one month can add, and what a change of address has to beat. */
const MONTHS = 4, MOST = 4, MOVE = 6;

type At = Photo & { lat: number; lon: number; t: number; wall: number };
const monthOf = (wall: number) => { const d = new Date(wall); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };

/**
 * Home is the town that keeps turning up, month after month. A month counts for a few days at most,
 * so a fortnight and 2,000 photos in Japan cannot outweigh an ordinary year of a few photos a month.
 * Moving house has to be worth two changes, so a long trip is not mistaken for one.
 */
export function inferHomes(photos: At[]): Home[] {
  const cells = new Map<string, { lat: number; lon: number; days: Set<number> }>();
  for (const p of photos) {
    if (p.precision === 'year') continue;
    const key = `${p.lat.toFixed(1)},${p.lon.toFixed(1)}`;
    let c = cells.get(key);
    if (!c) cells.set(key, (c = { lat: p.lat, lon: p.lon, days: new Set() }));
    c.days.add(Math.floor(p.wall / DAY));
  }
  const towns: { lat: number; lon: number; days: Set<number> }[] = [];
  for (const c of [...cells.values()].sort((a, b) => b.days.size - a.days.size)) {
    const t = towns.find(t => km(t, c) <= HOME_KM);
    if (t) c.days.forEach(d => t.days.add(d)); else towns.push({ ...c, days: new Set(c.days) });
  }
  const found = towns.map(t => {
    const months = new Map<number, number>();
    for (const d of t.days) { const m = monthOf(d * DAY); months.set(m, (months.get(m) ?? 0) + 1); }
    return { ...t, months };
  }).filter(t => t.months.size >= MONTHS).sort((a, b) => b.months.size - a.months.size).slice(0, 8);
  if (!found.length) return [];

  const all = [...new Set(found.flatMap(t => [...t.months.keys()]))].sort((a, b) => a - b);
  let score = found.map(() => 0);
  const back: number[][] = [];
  for (const m of all) {
    const best = score.indexOf(Math.max(...score));
    back.push(score.map((s, i) => (s >= score[best] - MOVE ? i : best)));
    score = score.map((s, i) => Math.max(s, score[best] - MOVE) + Math.min(MOST, found[i].months.get(m) ?? 0));
  }
  const path: number[] = [];
  for (let i = all.length - 1, at = score.indexOf(Math.max(...score)); i >= 0; at = back[i][at], i--) path[i] = at;

  const homes: Home[] = [];
  path.forEach((k, i) => {
    if (i && k === path[i - 1]) return;
    const t = found[k], n = nameFor(t.lat, t.lon, 30);
    // The move is the first day seen in the new town.
    const from = i ? Math.min(...[...t.days].filter(d => monthOf(d * DAY) >= all[i])) * DAY : null;
    homes.push({ from, lat: t.lat, lon: t.lon, name: n.name, country: n.country });
  });
  return homes;
}

/** Which home applied at a time: its place in the list, or -1. */
export function homeAt(homes: Home[], wall: number): number {
  let at = -1;
  homes.forEach((h, i) => { if (h.from === null || h.from <= wall) at = i; });
  return at;
}

const start = (h: Home) => h.from ?? -Infinity;
const same = (a: Home, b: Home) => (a.none || b.none ? !!a.none && !!b.none && !!a.open === !!b.open : a.lat === b.lat && a.lon === b.lon);
export const newId = () => Math.random().toString(36).slice(2, 9);
/** A date, and whether only its year is known. */
export interface When { t: number; rough?: boolean }

/** Sets where home was for a stretch of time. Whatever was there before or after it stays put. */
export function paint(homes: Home[], h: Omit<Home, 'from' | 'rough'>, from: When | null, until: When | null): Home[] {
  const F = from?.t ?? -Infinity, U = until?.t ?? Infinity;
  const kept = homes.filter(x => start(x) < F || start(x) >= U);
  const out: Home[] = [...kept, { ...h, id: h.id ?? newId(), from: from?.t ?? null, rough: from?.rough }];
  if (until && !kept.some(x => start(x) === U)) {
    const under = homes[homeAt(homes, U)];
    out.push(under ? { ...under, id: newId(), from: U, rough: until.rough } : { from: U, rough: until.rough, lat: 0, lon: 0, name: '', country: '', none: true, open: true });
  }
  out.sort((a, b) => start(a) - start(b));
  return out.filter((x, i) => !i || !same(x, out[i - 1]));
}

/**
 * Adds a home, or changes the one at `i`, knowing only when it began: you lived there until the next move.
 * If another began at the same moment there is no telling which came first, so that one is handed back instead.
 */
export function moveIn(homes: Home[], i: number | null, h: Omit<Home, 'from' | 'rough'>, from: When | null, until: When | null = null): { homes?: Home[]; clash?: Home } {
  const F = from?.t ?? -Infinity, rest = homes.filter((x, k) => k !== i && !(x.open && start(x) === F)), clash = rest.find(x => start(x) === F);
  if (clash && !until) return { clash };
  const next = rest.find(x => start(x) > F);
  return { homes: paint(rest, { ...h, id: h.id ?? (i === null ? undefined : homes[i].id) }, from, until ?? (next ? { t: next.from!, rough: next.rough } : null)) };
}
