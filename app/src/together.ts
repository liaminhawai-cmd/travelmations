import { DAY } from './dates';
import { km } from './geo';
import { begins, runs, type Cast } from './people';
import type { Stop } from './types';

/** What the camera does: stays on one person, gives each of them a turn, or goes wherever anybody goes. */
export type Watch = 'one' | 'turns' | 'all';
export const WATCH: Record<Watch, [label: string, about: string]> = {
  one: ['One person', 'One main character, over and over, with everyone else in the background. Pick whose with the faces beside these buttons.'],
  turns: ['Person to person', 'One main character’s whole story, then the next, oldest first, round and round. Tick who gets a turn below. The rest stay in the background.'],
  all: ['Whoever is travelling', 'One story of the whole family from start to finish. Any time somebody travels, the camera follows them.'],
};

const near = (a: Stop, b: Stop) => km(a, b) < 25, SAME = 3 * DAY;
const names = (l: Cast[]) => { const n = l.map(p => p.name).filter(Boolean); return n.length > 5 ? `${n.slice(0, 4).join(', ')} and ${n.length - 4} others` : n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : n[0] ?? ''; };
interface Go { p: Cast; from: Stop | null; to: Stop; t: number }

/** Everybody's moves as one journey, in the order they happened. People who went together go once. */
export function together(all: Cast[]): Cast {
  const cast = all.filter(p => p.stops.length).sort((a, b) => begins(a) - begins(b));
  const goes = cast.flatMap(p => { let t = -Infinity; return p.stops.filter(s => s.span).map((to, i, l): Go => { t = Math.max(t, i ? to.span![0] : Math.min((to.lived ? p.born : undefined) ?? Infinity, to.span![0])); return { p, from: l[i - 1] ?? null, to, t }; }); }).sort((a, b) => a.t - b.t);
  const groups: Go[][] = [], latest = new Map<Cast, number>();
  for (const g of goes) {
    let at = -1;
    for (let i = groups.length - 1; i > (latest.get(g.p) ?? -1) && g.t - groups[i][0].t <= SAME; i--) {
      const o = groups[i][0];
      if (near(o.to, g.to) && (o.from && g.from ? near(o.from, g.from) : o.from === g.from)) at = i;
    }
    if (at < 0) at = groups.push([]) - 1;
    groups[at].push(g); latest.set(g.p, at);
  }
  const stops: Stop[] = [], end = Math.max(...cast.flatMap(p => p.stops.map(s => s.span?.[1] ?? -Infinity)));
  // Read through to the original, whose roads and outlines may still be on their way.
  const like = (s: Stop, own: Partial<Stop>): Stop => Object.assign(Object.create(s), own);
  for (const g of groups) {
    const { p, from, to, t } = g.reduce((a, b) => (b.to.shown.length > a.to.shown.length || (b.to.shown.length === a.to.shown.length && !!(b.to.note || b.to.path) && !(a.to.note || a.to.path)) ? b : a)), cam = stops.at(-1), who = names(g.map(x => x.p));
    const shown = g.length > 1 ? g.flatMap(x => x.to.shown) : to.shown, about = { span: [t, t] as [number, number], who: p.id, crew: g.map(x => x.p.id) };
    // Pottering about at home is not worth a trip across the world to see.
    if (from && km(from, to) < 3 && !shown.length && !to.path) continue;
    if (cam && from && km(cam, from) > 5) stops.push(like(from, { ...about, key: `${p.id}/${to.key}<`, own: from.key, shown: [], photos: [], by: 'none', note: undefined, path: undefined, over: undefined, traced: true, pan: 'through' }));
    const born = !from && p.born !== undefined && to.lived, said = from ? to.note?.replace(/^\d{4}: /, '') ?? (km(from, to) < 3 ? to.name : `${from.name} to ${to.name}`) : born ? `born in ${to.name}` : to.name;
    stops.push(like(to, { ...about, key: `${p.id}/${to.key}`, own: to.key, shown, ...(from ? {} : { by: 'none' as const, path: undefined, over: undefined, pan: 'to' as const }), note: who ? `${who}${born ? ' ' : ': '}${said}` : said }));
  }
  if (stops.length) stops.at(-1)!.span = [stops.at(-1)!.span![0], end];
  const y = (t: number) => new Date(t).getUTCFullYear(), a = stops.length ? y(stops[0].span![0]) : 0, z = y(end);
  return { id: 'everyone', name: '', lead: true, title: `Everyone, ${a === z ? a : `${a} to ${z >= new Date().getUTCFullYear() ? 'now' : z}`}`, stops };
}
/** What there is to play, in order. */
export function showing(all: Cast[], watch: Watch = 'turns', who?: string): Cast[] {
  const can = all.filter(p => p.stops.length);
  if (can.length < 2) return runs(all);
  if (watch === 'all') return [together(can)];
  if (watch === 'one') return [can.find(p => p.id === who) ?? runs(all)[0]];
  return runs(all);
}
