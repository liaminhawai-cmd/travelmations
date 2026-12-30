import { buildTrip } from './trip';
import { inSongs, type Score } from './beats';
import { DAY } from './dates';
import type { Edits, Mode, Photo, Size, Stop } from './types';

/** Someone else on the map: with their own exported journey, or only a life history. */
export interface Person {
  id: string; name: string; born?: number; died?: number;
  /** A small square picture, as a data: address. */
  face?: string;
  /** The camera follows them for a run of their own. The rest move about in the background. */
  lead: boolean;
  title?: string;
  /** Homes and trips from the family sheet, worked out the same way as your own. */
  life?: Edits;
  /** From an exported page, ready made. */
  stops?: Stop[];
}
export interface Cast extends Person { title: string; stops: Stop[] }

const yearOf = (t: number) => new Date(t).getUTCFullYear();
const made = new WeakMap<Person, Cast>();
export function cast(p: Person): Cast {
  if (!made.has(p)) {
    const t = p.life && buildTrip([], p.life), stops = t?.stops ?? p.stops ?? [];
    made.set(p, { ...p, stops: p.life ? until(stops, p.died) : stops, title: p.title ?? (p.died && stops.length ? `${yearOf(stops[0].span![0])} to ${yearOf(p.died)}` : t?.title) ?? '' });
  }
  return made.get(p)!;
}
/** A life that has ended does not go on to today. */
function until(stops: Stop[], died?: number): Stop[] {
  if (!died) return stops;
  return stops.filter(s => s.span![0] <= died).map(s => (s.span![1] <= died ? s : { ...s, span: [s.span![0], died], dates: s.dates.replace(/^Since (\d+)$/, (_, y) => (+y === yearOf(died) ? y : `${y} to ${yearOf(died)}`)) }));
}

export const begins = (p: Cast) => p.born ?? p.stops[0]?.span?.[0] ?? Infinity;
/** Who gets a run of their own, oldest first. Somebody always does. */
export function runs(all: Cast[]): Cast[] {
  const can = all.filter(p => p.stops.length), sorted = [...can].sort((a, b) => begins(a) - begins(b) || a.name.localeCompare(b.name)), leads = sorted.filter(p => p.lead);
  return leads.length ? leads : sorted.slice(0, 1);
}
export const titleOf = (p: Cast, many: boolean) => (many && p.name ? `${p.name}${p.title ? `, ${p.title}` : ''}` : p.title);
/** Where the songs are when the next run starts. They carry straight on. */
export const onward = (score: Pick<Score, 'length' | 'back'>, now: number) => inSongs(score, now) ?? now;

export function blobOf(uri: string): Blob {
  const raw = atob(uri.slice(uri.indexOf(',') + 1)), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new Blob([bytes], { type: uri.slice(5, uri.indexOf(';')) });
}

// ---------- in and out of exported pages ----------
export interface PackedStop { name: string; country: string; dates: string; lat: number; lon: number; count: number; by: Mode; note?: string; home?: boolean; lived?: boolean; state?: string; town?: string; over?: { id: string; town?: boolean; at: number; lon: number; lat: number }[]; stays?: string[]; span?: [number, number]; path?: [number, number][]; shown: { file: string; aspect: number; size: Size }[] }
export interface PackedPerson { id: string; name: string; born?: number; died?: number; face?: string; lead: boolean; title: string; stops: PackedStop[] }

const two = (n: number) => +n.toFixed(2);
/** No finer than the page already says in words: the day for a trip, the month for a home. */
const blur = (t: number, home?: boolean) => { const d = new Date(t); return home ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) : Math.floor(t / DAY) * DAY; };

/** `file` gives the name a photo was packed under. Someone in the background needs only where and when. */
export function pack(p: Cast, file: ((x: Photo) => string | undefined) | null): PackedPerson {
  return {
    id: p.id, name: p.name, born: p.born === undefined ? undefined : blur(p.born, true), died: p.died === undefined ? undefined : blur(p.died, true), face: p.face, lead: p.lead, title: p.title,
    // Two decimals is about a kilometre: enough for a globe, not enough to find a front door.
    stops: p.stops.map((s): [Stop, PackedStop] => [s, {
      name: s.name, country: s.country, dates: s.dates, lat: two(s.lat), lon: two(s.lon), count: s.photos.length, by: s.by, home: s.home, lived: s.lived, stays: s.stays && ['1'],
      span: s.span?.map(t => blur(t, s.home)) as [number, number] | undefined,
      ...(file && {
        note: s.note, state: s.within?.state?.id, town: s.within?.town?.id, over: s.over?.map(o => ({ id: o.area.id, town: o.town, at: +o.at.toFixed(3), lon: two(o.lon), lat: two(o.lat) })),
        path: s.path?.map(([x, y], i, l) => (i && i < l.length - 1 ? [x, y] : [two(x), two(y)]) as [number, number]),
      }),
      shown: file ? s.shown.flatMap(x => { const f = file(x.photo); return f ? [{ file: f, aspect: +x.photo.aspect.toFixed(3), size: x.size }] : []; }) : [],
    }]).filter(([s, o]) => !file || o.shown.length || !s.shown.length).map(([, o]) => o),
  };
}

const MODES = ['plane', 'car', 'train', 'bus', 'ferry', 'bike', 'walk', 'none'];
const num = (x: unknown): number | undefined => (typeof x === 'number' && isFinite(x) ? x : undefined), str = (x: unknown) => (typeof x === 'string' ? x.slice(0, 300) : '');
const image = (x: unknown): x is string => typeof x === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(x);

/** Everybody in an exported page. It came from someone else, so nothing in it is taken on trust. */
export function unpack(html: string, name = ''): Person[] {
  const mark = html.indexOf('<script type="application/json" id="trip">'), from = html.indexOf('>', mark) + 1, to = html.indexOf('</script>', from);
  if (mark < 0 || to < 0) throw new Error('not one of ours');
  const page = JSON.parse(html.slice(from, to)), files = page.files ?? {};
  const list: any[] = Array.isArray(page.people) ? page.people : [{ id: 'page:' + str(page.title), name: '', lead: true, title: page.title, stops: page.stops }];
  return list.flatMap((p): Person[] => {
    const id = str(p.id) || 'page:' + str(p.name);
    const stops = (Array.isArray(p.stops) ? p.stops : []).flatMap((s: any, i: number): Stop[] => {
      const lat = num(s.lat), lon = num(s.lon), span = [num(s.span?.[0]), num(s.span?.[1])];
      if (lat === undefined || lon === undefined || Math.abs(lat) > 90 || Math.abs(lon) > 180) return [];
      const shown = (Array.isArray(s.shown) ? s.shown : []).flatMap((x: any): Stop['shown'] => {
        const uri = files[x.file];
        if (!image(uri)) return [];
        const view = blobOf(uri);
        return [{ size: ([1, 2, 3, 4].includes(x.size) ? x.size : 2) as Size, photo: { id: `${id}/${str(x.file)}`, name: '', aspect: Math.min(5, Math.max(0.2, num(x.aspect) ?? 1.5)), t: span[0] ?? null, wall: span[0] ?? null, precision: 'day', timeSource: 'user', placeSource: 'user', lat, lon, modified: 0, score: 0, hash: '', view, thumb: view } as Photo }];
      });
      const path = Array.isArray(s.path) ? s.path.filter((q: any) => num(q?.[0]) !== undefined && num(q?.[1]) !== undefined).map((q: any) => [q[0], q[1]] as [number, number]) : undefined;
      return [{
        key: `${id}/${i}`, name: str(s.name), country: str(s.country), dates: str(s.dates), lat, lon, density: 0, guessed: false, by: MODES.includes(s.by) ? s.by : 'plane', note: str(s.note) || undefined,
        home: !!s.home || undefined, lived: !!s.lived || undefined, stays: s.stays ? ['1'] : undefined, span: span[0] === undefined ? undefined : [span[0], Math.max(span[0], span[1] ?? span[0])],
        path: path?.length > 1 ? path : undefined, traced: path?.length > 1 || undefined, photos: shown.map((x: Stop['shown'][0]) => x.photo), shown,
      }];
    });
    return stops.length ? [{ id, name: str(p.name) || (page.people ? '' : name), born: num(p.born), died: num(p.died), face: image(p.face) ? p.face : undefined, lead: !!p.lead, title: str(p.title), stops }] : [];
  });
}
