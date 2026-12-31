import { DAY } from './dates';
import { km } from './geo';
import { blur, lifeOf, renamed, short, type Person } from './people';
import { fold } from './places';
import { NAMED } from './faces';
import { MODES } from './transport';
import type { Edits, Home, Mode, Photo, Size, Stay } from './types';

type Life = Person['life'];
/** Every detail that can be changed, by name, so two copies can be compared one detail at a time. */
type Parts = Map<string, any>;
const TABLES = [['pick', 'pick'], ['size', 'size'], ['stop', 'stops'], ['leg', 'legs'], ['join', 'joins']] as const;
const PLAIN = ['title', 'from', 'to', 'target', 'reach', 'script'] as const, OF_ME = ['name', 'face', 'colour', 'lead', 'died', 'born'] as const;
/** Written before details were dated: all that is known is when the copy last changed. */
export const FLOOR = '*';
const MOST = 12;

/** Always later than what it follows, even where a computer’s clock is wrong. */
const after = (l: number[], t: number) => [...l, Math.max(t, (l.at(-1) ?? 0) + 1)].slice(-MOST);
const homeKey = (h: Home) => 'home:' + (h.id ?? `${fold(h.name)}@${h.from ?? ''}`);
function partsOf(e: Life): Parts {
  const out: Parts = new Map(), put = (k: string, v: unknown) => { if (v !== undefined) out.set(k, v); };
  for (const k of PLAIN) put(k, e[k]);
  if (e.born !== undefined) put('born', { born: e.born, bornAs: e.bornAs });
  for (const k of OF_ME) put('me.' + k, k === 'lead' ? e.me.lead !== false : e.me[k]);
  if (e.homes) { put('homes', true); for (const h of e.homes) put(homeKey(h), h); }
  for (const s of e.stays ?? []) put('stay:' + s.id, s);
  for (const [name, k] of TABLES) for (const [id, v] of Object.entries(e[k] ?? {})) put(`${name}:${id}`, v);
  return out;
}
function lifeFrom(parts: Parts, like: Life, me: Life['me']): Life {
  const of = <T>(name: string): [string, T][] => [...parts].filter(([k]) => k.startsWith(name + ':')).map(([k, v]) => [k.slice(name.length + 1), v]);
  const e = { ...like, me: { ...me } } as Life, homes = of<Home>('home').map(([, h]) => h), stays = of<Stay>('stay').map(([, s]) => s);
  for (const k of PLAIN) (e as any)[k] = parts.get(k);
  e.born = parts.get('born')?.born; e.bornAs = parts.get('born')?.bornAs;
  for (const k of OF_ME) (e.me as any)[k] = parts.get('me.' + k);
  e.homes = homes.length || parts.get('homes') ? homes.sort((a, b) => (a.from ?? -Infinity) - (b.from ?? -Infinity) || 0) : undefined;
  e.stays = stays.length ? stays : like.stays && [];
  for (const [name, k] of TABLES) { const all = Object.fromEntries(of(name)); (e as any)[k] = Object.keys(all).length || k === 'pick' || k === 'size' || k === 'stops' ? all : undefined; }
  return JSON.parse(JSON.stringify(e));
}
/** The same thing said the same way. Exports round places to a kilometre and birthdays to a month, which is not a change. */
function plainly(k: string, v: any): string {
  if (v === undefined) return '';
  if (k === 'born') return String(blur(v.born, true));
  if (k === 'me.born' || k === 'me.died') return String(blur(v, true));
  return JSON.stringify(v, (key, x) => (key === 'lat' || key === 'lon' ? +(+x).toFixed(2) : x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined && y !== false).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
}

/** Dates every detail that differs from how it was. The dates of earlier changes are kept, to tell a later copy from a rival one. */
export function mark(was: Life, now: Life, at = Date.now()) {
  const a = partsOf(was), b = partsOf(now), log = { ...now.me.at };
  for (const k of new Set([...a.keys(), ...b.keys()])) if (plainly(k, a.get(k)) !== plainly(k, b.get(k))) log[k] = after(log[k] ?? log[FLOOR] ?? [], at);
  now.me.at = log; now.me.changed = at;
}
/** Whether anything about them is not the same. */
export const differs = (x: Life, y: Life) => { const a = partsOf(x), b = partsOf(y); return [...new Set([...a.keys(), ...b.keys()])].some(k => plainly(k, a.get(k)) !== plainly(k, b.get(k))); };
/** The same for where and when photos were taken. */
export function markPhotos(e: Life, photos: Photo[], at = Date.now()) {
  e.me.at = { ...e.me.at }; e.me.changed = at;
  for (const p of photos) e.me.at['photo:' + p.id] = after(e.me.at['photo:' + p.id] ?? [], at);
}
/** Copies from before details were dated get the one date they have, for all of it. */
export function dated<T extends Life>(e: T): T { return e.me.at ? e : { ...e, me: { ...e.me, at: { [FLOOR]: [e.me.changed ?? 1] } } }; }

/** Something that was changed in both copies, in different ways. */
export interface Clash { key: string; what: string; mine: string; theirs: string; faces?: [string | undefined, string | undefined] }
/** For each clash, whether to go with the file. */
export type Said = Map<string, boolean>;

/** Small choices about photos are settled all at once, or there could be hundreds of questions. */
const LOOK = /^(pick|size|join|photo):|^(from|to|target|reach)$/;
const askKey = (k: string) => (LOOK.test(k) ? 'look' : k === 'homes' ? 'homes' : k);
const when = (t: number, by: 'year' | 'month' | 'day' = 'month') => new Date(t).toLocaleDateString('en-AU', { timeZone: 'UTC', year: 'numeric', month: by === 'year' ? undefined : 'long', day: by === 'day' ? 'numeric' : undefined });
function describe(k: string, v: any, lives: Life[]): string {
  if (k.startsWith('leg:')) return v ? MODES[v as Mode].label : 'Worked out for you';
  if (k === 'me.lead') return v ? 'Yes' : 'No';
  if (k === 'homes') return v ? 'Set by hand' : 'Worked out from photos';
  if (v === undefined) return k.startsWith('home:') || k.startsWith('stay:') ? 'Taken out' : 'Nothing';
  if (k.startsWith('home:')) return v.none ? `No fixed home${v.from === null ? '' : ` from ${when(v.from, 'year')}`}` : `${v.name}, ${v.from === null ? 'from the start' : `from ${when(v.from, v.rough ? 'year' : 'month')}`}`;
  if (k.startsWith('stay:')) { const by = (v.say ?? v.precision) as string, f = (t: number) => when(t, by === 'exact' ? 'day' : (by as 'year')); return `${v.label}, ${f(v.from)}${f(v.to) === f(v.from) ? '' : ` to ${f(v.to)}`}`; }
  if (k.startsWith('stop:')) return [v.name, v.include === false && 'left out'].filter(Boolean).join(', ') || 'As it was';
  if (k === 'born') return when(v.born, v.bornAs ?? 'day');
  if (k === 'me.born' || k === 'me.died') return when(v, 'year');
  if (k === 'me.colour') return NAMED[v] ?? v;
  if (k === 'script') return `${v.length} places`;
  return k === 'me.face' ? 'This face' : String(v);
}
function called(k: string, lives: Life[]): string {
  const id = k.slice(k.indexOf(':') + 1), place = () => lives.flatMap(e => [...(e.script ?? []).filter(s => s.id === id).map(s => `${s.name}, ${s.year}`), ...(e.stays ?? []).filter(s => s.id === id).map(s => s.label)])[0] ?? 'one of the places';
  if (k.startsWith('leg:')) return `How they got to ${place()}`;
  if (k.startsWith('stop:')) return `The name of ${place()}`;
  return k.startsWith('home:') ? 'A home' : k.startsWith('stay:') ? 'A trip' : ({ title: 'The title', born: 'Born', 'me.born': 'Born', 'me.died': 'Died', 'me.name': 'Name', 'me.face': 'Face', 'me.colour': 'Colour', 'me.lead': 'Gets a turn on camera', homes: 'Homes', script: 'The written journey' } as Record<string, string>)[k] ?? k;
}

const last = (l: number[]) => (l.length ? Math.max(...l) : 0);
const union = (a: number[], b: number[], more?: number) => { const l = [...new Set([...a, ...b])].sort((x, y) => x - y).slice(-MOST); return more ? after(l, more) : l; };
function pool(old: Person, got: Person) {
  const here = new Map(old.photos.map(x => [short(x.id), x.id])), extra = got.photos.filter(x => !here.has(short(x.id)));
  return { extra, theirs: dated(renamed(got.life, id => here.get(id) ?? id) as Life), here };
}
const LATER = (a: Life, b: Life) => (b.me.changed ?? 0) > (a.me.changed ?? 0);

/**
 * Two copies of the same person, put together one detail at a time. What only one side changed is taken as changed.
 * What both changed, not knowing of each other, is a clash: listed for somebody to settle, and until then the later one stands.
 */
export function join(old: Person, got: Person, said?: Said): { person: Person; clashes: Clash[] } {
  const { extra, theirs: b, here } = pool(old, got), a = dated(old.life), A = partsOf(a), B = partsOf(b), newer = LATER(a, b) || (!!extra.length && !old.photos.length);
  const out: Parts = new Map(), at: Record<string, number[]> = {}, clashes = new Map<string, Clash>(), now = Date.now();
  let looks = 0;
  /** Null is a clash. */
  const settle = (k: string, has: [boolean, boolean]): boolean | null => {
    const own = [a.me.at![k], b.me.at![k]], floor = k === 'script' ? [[], []] : [a.me.at![FLOOR] ?? [], b.me.at![FLOOR] ?? []], [x, y] = [own[0] ?? floor[0], own[1] ?? floor[1]];
    if (!x.length && !y.length) return newer;
    // An undated copy that lacks something may only never have heard of it.
    if (!own[0] && !has[0] && y.length) return true;
    if (!own[1] && !has[1] && x.length) return false;
    if (!x.length || y.includes(last(x))) return true;
    if (!y.length || x.includes(last(y))) return false;
    return null;
  };
  const ask = (k: string, mine: any, theirs: any): boolean => {
    const key = askKey(k), later = last(b.me.at![k] ?? b.me.at![FLOOR] ?? []) > last(a.me.at![k] ?? a.me.at![FLOOR] ?? []);
    if (key === 'look') looks++;
    if (!clashes.has(key)) clashes.set(key, key === 'look' ? { key, what: 'Photos', mine: '', theirs: '' } : { key, what: called(k, [a, b]), mine: describe(k, mine, [a, b]), theirs: describe(k, theirs, [a, b]), ...(k === 'me.face' && { faces: [mine, theirs] as [string, string] }) });
    return said?.get(key) ?? later;
  };
  const log = (k: string, settled?: number) => { const l = union(a.me.at![k] ?? [], b.me.at![k] ?? [], settled); if (l.length) at[k] = l; };
  for (const k of new Set([...A.keys(), ...B.keys()])) {
    const mine = A.get(k), theirs = B.get(k);
    if (plainly(k, mine) === plainly(k, theirs)) { out.set(k, mine); log(k); continue; }
    const s = settle(k, [A.has(k), B.has(k)]), v = (s ?? ask(k, mine, theirs)) ? theirs : mine;
    if (v !== undefined) out.set(k, v);
    log(k, s === null && said ? now : undefined);
  }
  for (const k of [...Object.keys(a.me.at!), ...Object.keys(b.me.at!)]) if (!at[k]) log(k);
  // Where a photo was taken can be put right in either copy.
  const fixed = new Map(got.photos.map(x => [here.get(short(x.id)), x]));
  const photos = old.photos.map(x => {
    const y = fixed.get(x.id), k = 'photo:' + x.id;
    if (!y || !b.me.at![k]) return x;
    const [p, q] = [a.me.at![k] ?? [], b.me.at![k]], theirs = !p.length || q.includes(last(p)) ? true : p.includes(last(q)) ? false : ask(k, x, y);
    return theirs ? { ...x, t: y.t, wall: y.wall, lat: y.lat, lon: y.lon, precision: y.precision, placeName: y.placeName, timeSource: y.timeSource, placeSource: y.placeSource } : x;
  });
  const look = clashes.get('look');
  if (look) { look.what = looks > 1 ? `Which photos show, and how (${looks} differences)` : 'Which photos show, and how'; look.mine = 'As they are here'; look.theirs = 'As in the file'; }
  const life = lifeFrom(out, newer ? { ...a, ...lifeOf(b) } : { ...b, ...a }, { ...b.me, ...a.me, id: b.me.id, at, changed: Math.max(a.me.changed ?? 0, b.me.changed ?? 0, said?.size ? now : 0) || undefined });
  return { person: { life, photos: [...photos, ...extra].map(x => ({ ...x, who: b.me.id })) }, clashes: [...clashes.values()] };
}
export const merge = (old: Person, got: Person, said?: Said) => join(old, got, said).person;

/** One person written up twice, separately. Neither copy came from the other, so what is in only one of them has not been taken out. */
export function combine(old: Person, got: Person, said?: Said): { person: Person; clashes: Clash[] } {
  const { extra, theirs: b } = pool(old, got), a = dated(old.life), later = LATER(a, b), clashes: Clash[] = [];
  const choose = <T>(key: string, what: string, x: T | undefined, y: T | undefined, tell: (v: T) => string): T | undefined => {
    if (x === undefined || y === undefined || tell(x) === tell(y)) return x ?? y;
    clashes.push({ key, what, mine: tell(x), theirs: tell(y), ...(key === 'me.face' && { faces: [x, y] as unknown as [string, string] }) });
    return said?.get(key) ?? later ? y : x;
  };
  const lived = (l?: Home[]) => (l?.length ? l : undefined), top = later ? b : a, under = later ? a : b, have = [...(top.stays ?? [])];
  for (const s of under.stays ?? []) if (!have.some(o => o.id === s.id || (km(o, s) < 25 && o.from <= s.to + 31 * DAY && s.from <= o.to + 31 * DAY))) have.push(s);
  const table = <T>(k: 'pick' | 'size' | 'stops' | 'legs' | 'joins') => ({ ...under[k], ...top[k] }) as Record<string, T>;
  const born = choose('born', 'Born', a.born === undefined ? undefined : { t: a.born, as: a.bornAs }, b.born === undefined ? undefined : { t: b.born, as: b.bornAs }, v => when(v.t, v.as ?? 'day'));
  const life: Life = {
    ...under, ...top, pick: table<boolean>('pick'), size: table<Size>('size'), stops: table<Edits['stops'][string]>('stops'), legs: table<Mode>('legs'), joins: table<string>('joins'), script: b.script ?? a.script,
    title: choose('title', 'The title', a.title, b.title, String), homes: choose('homes', 'Homes', lived(a.homes), lived(b.homes), l => l.map(h => h.name || 'nowhere fixed').join(', ')) ?? top.homes, stays: have.length ? have : undefined, born: born?.t, bornAs: born?.as,
    me: { ...under.me, ...top.me, id: b.me.id, name: b.me.name ?? a.me.name, face: choose('me.face', 'Face', a.me.face, b.me.face, String), died: choose('me.died', 'Died', a.me.died, b.me.died, t => when(t, 'year')), lead: a.me.lead !== false || b.me.lead !== false, changed: Date.now(), at: { ...a.me.at, ...b.me.at } },
  };
  const face = clashes.find(c => c.key === 'me.face');
  if (face) face.mine = face.theirs = 'This face';
  return { person: { life: JSON.parse(JSON.stringify(life)), photos: [...old.photos, ...extra].map(x => ({ ...x, who: b.me.id })) }, clashes };
}
/** Who in the list this is: the same one, or somebody by the same name who may be. */
export const findSame = (list: Person[], p: Person) => { const i = list.findIndex(o => o.life.me.id === p.life.me.id); return i >= 0 ? { i, sure: true } : { i: p.life.me.name ? list.findIndex(o => o.life.me.name && fold(o.life.me.name) === fold(p.life.me.name!)) : -1, sure: false }; };
