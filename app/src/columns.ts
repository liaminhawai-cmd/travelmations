import { faceEl } from './cast';
import { DAY } from './dates';
import { h } from './dom';
import { km } from './geo';
import { begins, type Cast } from './people';
import { vehicleIcon } from './transport';
import type { Stop } from './types';

export interface Entry { /** The stop it starts at. */ key: string; moved: boolean; stops: Stop[]; text: string; with: Cast[] }
const yearOf = (t: number) => new Date(t).getUTCFullYear();

/** What somebody did each year: every move of house, and each trip away as one thing however many places it took in. */
export function yearsOf(p: Cast, all: Cast[]): Map<number, Entry[]> {
  const out = new Map<number, Entry[]>();
  let trip: Entry | null = null, year = 0;
  p.stops.forEach((s, i) => {
    if (!s.span) return;
    const y = yearOf(s.span[0]), add = (moved: boolean) => { const e: Entry = { key: s.key, moved, stops: [s], text: '', with: [] }; out.set(y, [...(out.get(y) ?? []), e]); return e; };
    if (s.lived) { add(true); trip = null; return; }
    if (s.home) { trip = null; return; }
    if (trip && y === year) trip.stops.push(s); else trip = add(false);
    year = y;
  });
  for (const e of [...out.values()].flat()) {
    const names = [...new Set(e.stops.map(s => s.name))];
    e.text = names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
    if (!e.moved) e.with = all.filter(o => o !== p && o.stops.some(s => !s.home && !s.lived && s.span && e.stops.some(x => Math.abs(x.span![0] - s.span![0]) <= 3 * DAY && km(x, s) < 25)));
  }
  return out;
}

/** Everybody side by side, a column each, going down through the years. */
export function columns(all: Cast[], colour: (p: Cast) => string, open: (id: string, key?: string) => void): HTMLElement {
  const people = [...all].sort((a, b) => begins(a) - begins(b)), done = people.map(p => yearsOf(p, people)), years = [...new Set(done.flatMap(m => [...m.keys()]))].sort((a, b) => a - b);
  const name = (p: Cast) => p.name || 'No name yet', died = (p: Cast) => (p.died === undefined ? Infinity : yearOf(p.died));
  return h('div', { className: 'side', tabIndex: 0, role: 'region', 'aria-label': 'Everyone side by side' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}, h('span', { className: 'unseen' }, 'Year')), people.map(p => h('th', { scope: 'col' }, h('button', { type: 'button', title: `Open the timeline of ${name(p)}`, onclick: () => open(p.id) }, faceEl(p, colour(p), 40), name(p)))))),
    h('tbody', {}, years.map(y => h('tr', {}, h('th', { scope: 'row' }, String(y)), people.map((p, i) => {
      const from = Math.min(...done[i].keys()), cell = h('td', { className: y >= from && y <= died(p) ? 'alive' : '' }, (done[i].get(y) ?? []).map(e => h('button', { type: 'button', className: e.moved ? 'moved' : '', onclick: () => open(p.id, e.key) },
        vehicleIcon(e.moved ? 'home' : e.stops[0].by === 'none' ? 'place' : e.stops[0].by, 24), h('span', {}, e.text, e.with.length ? h('small', {}, `with ${e.with.length > 3 ? `${e.with.length} others` : e.with.map(name).join(', ')}`) : null))));
      cell.style.setProperty('--line', colour(p));
      return cell;
    }))))));
}
