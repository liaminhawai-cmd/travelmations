import { buildTrip, type Trip } from './trip';
import { inSongs, type Score } from './beats';
import { DAY } from './dates';
import { km } from './geo';
import { fold } from './places';
import { NORMAL } from './tune';
import type { Edits, Home, Me, Mode, Photo, Precision, Size, Stay, Step, Stop } from './types';

/** One person's whole journey, as it can be worked on. Everybody is one of these, whoever has the page open. */
export interface Person { life: Edits & { me: Me }; photos: Photo[] }
/** The same, worked out and ready to show. */
export interface Cast { id: string; name: string; born?: number; died?: number; face?: string; lead: boolean; title: string; stops: Stop[]; from?: Person }

/** Settings for the whole show, not for any one person. */
const STYLE = ['speed', 'sync', 'volume', 'playout', 'plain', 'unfold', 'quick', 'tune'] as const;
export const styleOf = (e: Edits): Partial<Edits> => Object.fromEntries(STYLE.filter(k => e[k] !== undefined).map(k => [k, e[k]]));
export const lifeOf = <T extends Edits>(e: T): T => Object.fromEntries(Object.entries(e).filter(([k]) => !(STYLE as readonly string[]).includes(k))) as T;
/** What of all this belongs to the person, to tell whether they have been changed. */
export const inkOf = (e: Edits) => JSON.stringify({ ...lifeOf(e), me: { ...e.me, changed: 0 } });

const yearOf = (t: number) => new Date(t).getUTCFullYear();
export function castOf(p: Person, trip: Trip): Cast {
  const { me } = p.life, stops = until(trip.stops, me.died);
  return {
    id: me.id, name: me.name ?? '', face: me.face, born: p.life.born ?? me.born, died: me.died, lead: me.lead !== false, stops, from: p,
    title: me.died && stops.length && !p.life.title ? `${yearOf(p.life.born ?? me.born ?? stops[0].span![0])} to ${yearOf(me.died)}` : trip.title,
  };
}
const made = new WeakMap<Person, Cast>();
export function cast(p: Person): Cast {
  if (!made.has(p)) made.set(p, castOf(p, buildTrip(p.photos, p.life)));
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
interface PackedPhoto { id: string; file: string; t: number; wall: number; lat: number; lon: number; place?: string; aspect: number }
/** `stops` is for playing the page. `life` and `photos` are for carrying on with it in the app. */
export interface PackedPerson { id: string; name: string; born?: number; died?: number; face?: string; lead: boolean; title: string; stops: PackedStop[]; life?: Edits & { me: Me }; photos?: PackedPhoto[] }

const two = (n: number) => +n.toFixed(2);
/** No finer than the page already says in words: the day for a trip, the month for a home. */
const blur = (t: number, home?: boolean) => { const d = new Date(t); return home ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) : Math.floor(t / DAY) * DAY; };

/** Stands for a photo without giving away its file name, and comes out the same on every computer. */
export function short(id: string): string {
  if (/^x[0-9a-f]{14}$/.test(id)) return id;
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < id.length; i++) { const c = id.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 'x' + ((4294967296 * (2097151 & b) + (a >>> 0)).toString(16)).padStart(14, '0');
}
/** Everything kept by photo, under other names for the photos. Those with no name to go by are dropped. */
function renamed(e: Edits, name: (id: string) => string | undefined): Edits {
  // A return home is known by the photo that comes after it.
  const key = (k: string) => { const i = k.startsWith('home:') ? k.lastIndexOf(':') : -1; return i > 4 ? k.slice(0, i + 1) + (name(k.slice(i + 1)) ?? k.slice(i + 1)) : name(k); };
  const all = <T>(r: Record<string, T> | undefined) => Object.fromEntries(Object.entries(r ?? {}).flatMap(([k, v]) => { const n = key(k); return n ? [[n, v]] : []; }));
  return { ...e, pick: all(e.pick), size: all(e.size), stops: all(e.stops), legs: e.legs && all(e.legs), joins: e.joins && Object.fromEntries(Object.entries(all(e.joins)).flatMap(([k, v]) => { const n = key(v); return n && n !== k ? [[k, n]] : []; })) };
}

/** A journey to carry on with elsewhere. Only the photos that are shown go along, so what they settled is written down. */
function portable(p: Cast, file: (x: Photo) => string | undefined): { life: Edits & { me: Me }; photos: PackedPhoto[] } {
  const { life } = p.from!, name = new Map<string, string>(), photos: PackedPhoto[] = [], fixed: Pick<Edits, 'pick' | 'size' | 'stops'> & { legs: Record<string, Mode> } = { pick: {}, size: {}, stops: {}, legs: {} };
  const shown = p.stops.flatMap(s => s.shown.filter(x => file(x.photo)).map(x => ({ ...x, s }))).sort((a, b) => a.photo.t! - b.photo.t!);
  shown.forEach(({ photo: x, size }, i) => {
    const id = short(x.id);
    name.set(x.id, id); fixed.pick[id] = true; fixed.size[id] = size;
    // The day, and the order within it.
    photos.push({ id, file: file(x)!, t: blur(x.t!) + i * 1000, wall: blur(x.wall!) + i * 1000, lat: two(x.lat!), lon: two(x.lon!), place: x.placeName, aspect: +x.aspect.toFixed(3) });
  });
  for (const s of p.stops) {
    const mine = s.photos.filter(x => name.has(x.id)), have = shown.filter(x => x.s === s);
    for (const x of s.photos) if (!name.has(x.id) && mine.length) name.set(x.id, name.get(mine.reduce((a, b) => (Math.abs(b.t! - x.t!) < Math.abs(a.t! - x.t!) ? b : a)).id)!);
    if (have.length && !s.home && !life.script) fixed.stops[short(have[0].photo.id)] = { name: s.name, include: true };
    if (!s.guessed && have.length) fixed.legs[short(have[0].photo.id)] = s.by;
  }
  const real = new Set(p.from!.photos.map(x => x.id)), e = renamed(lifeOf(life), id => (real.has(id) ? name.get(id) : id));
  const spot = <T extends { lat: number; lon: number }>(l?: T[]) => l?.map(x => ({ ...x, lat: two(x.lat), lon: two(x.lon) }));
  const trip = photos.length && !life.script ? buildTrip(p.from!.photos, life) : null;
  const born = e.born !== undefined && e.bornAs !== 'year' ? { born: blur(e.born, true), bornAs: 'month' as const } : {};
  return {
    photos,
    life: {
      ...e, ...born, homes: spot(e.homes), stays: spot(e.stays), script: spot(e.script), base: life.homes || !trip ? spot(e.base) : spot(trip.homes), reach: life.reach ?? trip?.reach,
      pick: { ...e.pick, ...fixed.pick }, size: { ...e.size, ...fixed.size }, stops: { ...fixed.stops, ...e.stops }, legs: { ...e.legs, ...fixed.legs },
      me: { id: p.id, name: p.name || undefined, face: p.face, lead: p.lead, changed: life.me.changed, born: life.me.born === undefined ? undefined : blur(life.me.born, true), died: p.died === undefined ? undefined : blur(p.died, true) },
    },
  };
}

/** `file` gives the name a photo was packed under. `full` is for those the camera follows. The rest need only where and when. */
export function pack(p: Cast, file: (x: Photo) => string | undefined, full: boolean): PackedPerson {
  return {
    id: p.id, name: p.name, born: p.born === undefined ? undefined : blur(p.born, true), died: p.died === undefined ? undefined : blur(p.died, true), face: p.face, lead: p.lead, title: p.title,
    ...(p.from && portable(p, file)),
    // Two decimals is about a kilometre: enough for a globe, not enough to find a front door.
    stops: p.stops.map((s): [Stop, PackedStop] => [s, {
      name: s.name, country: s.country, dates: s.dates, lat: two(s.lat), lon: two(s.lon), count: s.photos.length, by: s.by, home: s.home, lived: s.lived, stays: s.stays && ['1'],
      span: s.span?.map(t => blur(t, s.home)) as [number, number] | undefined,
      ...(full && {
        note: s.note, state: s.within?.state?.id, town: s.within?.town?.id, over: s.over?.map(o => ({ id: o.area.id, town: o.town, at: +o.at.toFixed(3), lon: two(o.lon), lat: two(o.lat) })),
        path: s.path?.map(([x, y], i, l) => (i && i < l.length - 1 ? [x, y] : [two(x), two(y)]) as [number, number]),
      }),
      shown: full ? s.shown.flatMap(x => { const f = file(x.photo); return f ? [{ file: f, aspect: +x.photo.aspect.toFixed(3), size: x.size }] : []; }) : [],
    }]).filter(([s, o]) => !full || o.shown.length || !s.shown.length).map(([, o]) => o),
  };
}

const MODES = ['plane', 'car', 'train', 'bus', 'ferry', 'bike', 'walk', 'none'], EXACT = ['exact', 'day', 'month', 'year'];
const num = (x: unknown): number | undefined => (typeof x === 'number' && isFinite(x) ? x : undefined), str = (x: unknown) => (typeof x === 'string' ? x.slice(0, 300) : '');
const image = (x: unknown): x is string => typeof x === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(x);
const list = (x: unknown): any[] => (Array.isArray(x) ? x.filter(o => o && typeof o === 'object') : []);
const spotted = (x: any) => num(x?.lat) !== undefined && num(x?.lon) !== undefined && Math.abs(x.lat) <= 90 && Math.abs(x.lon) <= 180;
const line = (x: unknown) => { const p = list(x).filter(q => num(q[0]) !== undefined && num(q[1]) !== undefined).map(q => [q[0], q[1]] as [number, number]); return p.length > 1 ? p : undefined; };
const pair = (x: any): [number, number] | undefined => (num(x?.[0]) === undefined ? undefined : [x[0], Math.max(x[0], num(x[1]) ?? x[0])]);
const table = <T>(x: unknown, ok: (v: any) => T | undefined): Record<string, T> => Object.fromEntries(Object.entries(x && typeof x === 'object' ? x : {}).flatMap(([k, v]) => { const o = ok(v); return o === undefined || k === '__proto__' ? [] : [[k.slice(0, 300), o]]; }));
const flag = (x: unknown) => (typeof x === 'boolean' ? x : undefined), mode = (x: unknown) => (MODES.includes(x as string) ? (x as Mode) : undefined), sizeOf = (x: unknown) => ([1, 2, 3, 4].includes(x as number) ? (x as Size) : undefined);
const exact = (x: unknown) => (EXACT.includes(x as string) ? (x as Precision) : undefined);

/** Only what a journey is made of, each part checked, whatever else was in the file. */
function clean(x: any, p: any, id: string, name: string): Edits & { me: Me } {
  const home = (h: any): Home[] => (h.none || spotted(h) ? [{ from: num(h.from) ?? null, lat: num(h.lat) ?? 0, lon: num(h.lon) ?? 0, name: str(h.name), country: str(h.country), none: h.none ? true : undefined, open: h.open ? true : undefined, rough: h.rough ? true : undefined, id: str(h.id) || undefined }] : []);
  const e: Edits & { me: Me } = {
    title: str(x.title) || undefined, from: num(x.from), to: num(x.to), target: num(x.target), reach: num(x.reach), born: num(x.born), bornAs: ['year', 'month', 'day'].includes(x.bornAs) ? x.bornAs : undefined,
    homes: Array.isArray(x.homes) ? list(x.homes).flatMap(home) : undefined, base: Array.isArray(x.base) ? list(x.base).flatMap(home) : undefined,
    stays: Array.isArray(x.stays) ? list(x.stays).flatMap((s): Stay[] => (spotted(s) && num(s.from) !== undefined ? [{ id: str(s.id), lat: s.lat, lon: s.lon, label: str(s.label), from: s.from, to: Math.max(s.from, num(s.to) ?? s.from), precision: exact(s.precision) ?? 'day', say: exact(s.say) }] : [])) : undefined,
    script: list(x.script).length ? list(x.script).flatMap((s, i): Step[] => (spotted(s) && num(s.year) !== undefined ? [{ id: str(s.id) || 's' + i, name: str(s.name), lat: s.lat, lon: s.lon, year: s.year, by: mode(s.by) ?? 'car', path: line(s.path), note: str(s.note) || undefined, span: pair(s.span), dates: str(s.dates) || undefined }] : [])) : undefined,
    pick: table(x.pick, flag), size: table(x.size, sizeOf), legs: table(x.legs, mode), joins: table(x.joins, v => str(v) || undefined), stops: table(x.stops, v => (v && typeof v === 'object' ? { name: str(v.name) || undefined, include: flag(v.include) } : undefined)),
    me: { id, name: str(p.name) || name || undefined, born: num(x.me?.born ?? (x.born === undefined ? p.born : undefined)), died: num(p.died), face: image(p.face) ? p.face : undefined, lead: !!p.lead, changed: num(x.me?.changed) },
  };
  return JSON.parse(JSON.stringify(e));
}

function read(html: string): any {
  const mark = html.indexOf('<script type="application/json" id="trip">'), from = html.indexOf('>', mark) + 1, to = html.indexOf('</script>', from);
  if (mark < 0 || to < 0) throw new Error('not one of ours');
  return JSON.parse(html.slice(from, to));
}
/** How the page was set to look and move. */
export function styleIn(html: string): Partial<Edits> {
  const p = read(html), on = (x: unknown) => (x === true ? true : undefined), tune = p.tune && Object.keys(NORMAL).every(k => num(p.tune[k]) !== undefined) ? Object.fromEntries(Object.keys(NORMAL).map(k => [k, p.tune[k]])) as unknown as Edits['tune'] : undefined;
  return JSON.parse(JSON.stringify({ plain: on(p.plain), unfold: on(p.unfold), quick: on(p.quick), speed: num(p.speed) && p.speed >= 0.1 && p.speed <= 10 ? p.speed : undefined, tune }));
}
/** Everybody in an exported page. It came from someone else, so nothing in it is taken on trust. */
export function unpack(html: string, name = ''): Person[] {
  const page = read(html), files = page.files ?? {};
  return (Array.isArray(page.people) ? list(page.people) : [{ id: 'page:' + str(page.title), lead: true, title: page.title, stops: page.stops }]).flatMap((p): Person[] => {
    const id = str(p.id) || 'page:' + str(p.name), called = page.people ? '' : name;
    const photo = (x: any, uri: unknown): Photo[] => {
      if (!image(uri) || !spotted(x) || num(x.t) === undefined) return [];
      const view = blobOf(uri);
      return [{ who: id, id: short(str(x.id)), name: '', aspect: Math.min(5, Math.max(0.2, num(x.aspect) ?? 1.5)), t: x.t, wall: num(x.wall) ?? x.t, precision: 'day', timeSource: 'user', placeSource: 'user', placeName: str(x.place) || undefined, lat: x.lat, lon: x.lon, modified: 0, score: 0, hash: '', view, thumb: view }];
    };
    if (p.life && typeof p.life === 'object') {
      const life = clean(p.life, p, id, called), photos = list(p.photos).flatMap(x => photo(x, files[str(x.file)]));
      return photos.length || life.homes?.length || life.stays?.length || life.script?.length ? [{ life, photos }] : [];
    }
    // From before pages could be worked on again: all there is to go by is the stops.
    const stops = list(p.stops).filter(spotted), photos: Photo[] = [], pins: any = { pick: {}, size: {} }, script: Step[] = [];
    stops.forEach((s, i) => {
      const span = pair(s.span) ?? [i * DAY, i * DAY];
      script.push({ id: 's' + i, name: str(s.name), lat: s.lat, lon: s.lon, year: yearOf(span[0]), by: mode(s.by) ?? 'plane', path: line(s.path), note: str(s.note) || undefined, span, dates: str(s.dates) || undefined });
      for (const x of list(s.shown)) for (const got of photo({ ...x, id: `${id}/${str(x.file)}`, t: span[0] + photos.length * 1000, lat: s.lat, lon: s.lon }, files[str(x.file)])) { photos.push(got); pins.pick[got.id] = true; pins.size[got.id] = sizeOf(x.size) ?? 2; }
    });
    const homes = stops.filter(s => s.lived).map((s, i) => ({ from: i ? pair(s.span)?.[0] ?? null : null, lat: s.lat, lon: s.lon, name: str(s.name), country: str(s.country) }));
    return script.length ? [{ life: clean({ title: p.title, script, homes, ...pins }, p, id, called), photos }] : [];
  });
}

// ---------- putting copies together ----------
/** The same person twice. The newer copy is kept, along with every photo from either, and whatever one knew that the other did not. */
export function merge(old: Person, got: Person): Person {
  const here = new Map(old.photos.map(x => [short(x.id), x.id])), extra = got.photos.filter(x => !here.has(short(x.id))), a = old.life.me, b = got.life.me;
  const newer = (b.changed ?? 0) > (a.changed ?? 0) || (!!extra.length && !old.photos.length), pick = newer ? got.life : old.life, top = newer ? b : a, under = newer ? a : b;
  const life = { ...(newer ? (renamed(pick, id => here.get(id) ?? id) as Person['life']) : pick) };
  // Exports give only the month someone was born. If the day is known here, it still is.
  if (newer && life.born !== undefined && old.life.born !== undefined && blur(old.life.born, true) === blur(life.born, true)) { life.born = old.life.born; life.bornAs = old.life.bornAs; }
  // Photos an older copy brings are in, but do not change what was chosen.
  life.me = { ...under, ...Object.fromEntries(Object.entries(top).filter(([, v]) => v !== undefined)), id: b.id, lead: top.lead };
  return { life, photos: [...old.photos, ...extra].map(x => ({ ...x, who: b.id })) };
}
/** One person written up twice, separately. Neither copy came from the other, so what is in only one of them has not been taken out. */
export function combine(old: Person, got: Person): Person {
  const both = merge(old, got), [a, b] = [old.life, got.life], top = (b.me.changed ?? 0) > (a.me.changed ?? 0) ? b : a, under = top === b ? a : b;
  const first = <K extends keyof Edits>(k: K) => top[k] ?? under[k], have = [...(top.stays ?? [])];
  for (const s of under.stays ?? []) if (!have.some(o => o.id === s.id || (km(o, s) < 25 && o.from <= s.to + 31 * DAY && s.from <= o.to + 31 * DAY))) have.push(s);
  const table = <T>(k: 'pick' | 'size' | 'stops' | 'legs' | 'joins') => ({ ...under[k], ...top[k], ...both.life[k] }) as Record<string, T>;
  const life: Person['life'] = { ...both.life, pick: table('pick'), size: table('size'), stops: table('stops'), legs: table('legs'), joins: table('joins'), title: first('title'), script: b.script ?? a.script, homes: top.homes?.length ? top.homes : under.homes ?? top.homes, stays: have.length ? have : undefined, born: first('born'), bornAs: first('bornAs'), me: { ...both.life.me, lead: a.me.lead !== false || b.me.lead !== false, changed: Date.now() } };
  return { ...both, life: JSON.parse(JSON.stringify(life)) };
}
/** Who in the list this is: the same one, or somebody by the same name who may be. */
export const findSame = (list: Person[], p: Person) => { const i = list.findIndex(o => o.life.me.id === p.life.me.id); return i >= 0 ? { i, sure: true } : { i: p.life.me.name ? list.findIndex(o => o.life.me.name && fold(o.life.me.name) === fold(p.life.me.name!)) : -1, sure: false }; };
