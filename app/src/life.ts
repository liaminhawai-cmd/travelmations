import { MONTHS, placeField, type Known } from './details';
import { DAY } from './dates';
import { h } from './dom';
import { newId, paint, repaint, type When } from './home';
import { MODES } from './transport';
import type { Trip } from './trip';
import type { Edits, Home, Mode, Stay } from './types';

type Redo = (edit: (e: Edits) => void) => void;
/** What is open for changing: a home by its place in the list, a stay by its id, or a new one of either. */
export type Open = { home: number | 'new' } | { stay: string } | null;
let open: Open = null;
export const setOpen = (o: Open) => { open = o; };
/** The year last typed, so the next entry starts from there. */
let lastYear: number | null = null;

const y = (t: number) => new Date(t).getUTCFullYear(), mon = (t: number) => new Date(t).getUTCMonth();
const say = (x: { from: number | null; rough?: boolean }) => (x.from === null ? '' : x.rough ? String(y(x.from)) : `${MONTHS[mon(x.from)]} ${y(x.from)}`);

/** Everywhere already on the timeline, nearest at hand first. */
export function known(t: Trip, e: Edits): Known[] {
  const all: Known[] = [
    ...t.homes.filter(h => !h.none).map(h => ({ lat: h.lat, lon: h.lon, label: [h.name, h.country].filter(Boolean).join(', ') })),
    ...(e.stays ?? []),
    ...[...t.stops, ...t.quiet].map(s => ({ lat: s.lat, lon: s.lon, label: [s.name, s.country !== s.name && s.country].filter(Boolean).join(', ') })),
  ];
  return all.filter((a, i) => all.findIndex(b => b.label === a.label) === i).slice(0, 14);
}

/** Year and month drop-downs. The year alone is enough. `extra` are answers other than a year. */
function whenField(id: string, label: string, value: When | null, extra: [string, string][], o: { day?: boolean; noDay?: boolean; chosen?: string } = {}) {
  const now = new Date().getFullYear();
  const pick = (n: string, opts: [string, string][], v: string) => h('select', { id: id + n, onchange: () => sync() }, opts.map(([k, t]) => h('option', { value: k, selected: k === v }, t)));
  const year = pick('y', [...extra, ...Array.from({ length: now - 1899 }, (_, i): [string, string] => [String(now - i), String(now - i)])], value ? String(y(value.t)) : o.chosen ?? extra[0]?.[0] ?? '');
  const month = pick('m', [['', 'Not sure'], ...MONTHS.map((m, i): [string, string] => [String(i), m])], value && !value.rough ? String(mon(value.t)) : '');
  const day = pick('d', [['', 'Not sure'], ...Array.from({ length: 31 }, (_, i): [string, string] => [String(i + 1), String(i + 1)])], o.day && !o.noDay && value && !value.rough ? String(new Date(value.t).getUTCDate()) : '');
  const sync = () => { month.disabled = !+year.value; if (month.disabled) month.value = ''; day.disabled = month.value === ''; if (day.disabled) day.value = ''; };
  sync();
  return {
    el: h('div', { className: o.day ? 'three' : 'two' }, h('label', {}, label, year), h('label', {}, 'Month', month), o.day ? h('label', {}, 'Day', day) : null),
    word: () => (+year.value ? '' : year.value),
    get: (): When | null => {
      if (!+year.value) return null;
      const m = month.value === '' ? 0 : +month.value, last = new Date(Date.UTC(+year.value, m + 1, 0)).getUTCDate();
      return { t: Date.UTC(+year.value, m, Math.min(+day.value || 1, last)), rough: month.value === '' || undefined };
    },
    month: () => month.value !== '', day: () => day.value !== '',
  };
}
const complain = () => h('p', { className: 'problem', role: 'alert' });

export function lifeSection(t: Trip, e: Edits, redo: Redo, draw: () => void) {
  const homes = t.homes, guessed = !e.homes, recent = known(t, e);
  const put = (list: Home[], next: Open = null) => { open = next; redo(e => { e.homes = list; }); };
  const born = e.born;

  // ---------- the start ----------
  const starts = whenField('li-b', 'Year', born === undefined ? null : { t: born, rough: e.bornAs === 'year' || undefined }, [['', 'Not set']], { day: true, noDay: e.bornAs === 'month' });
  starts.el.addEventListener('change', () => { const v = starts.get(); redo(e => { if (v) { e.born = v.t; e.bornAs = starts.day() ? 'day' : starts.month() ? 'month' : 'year'; } else { delete e.born; delete e.bornAs; } }); });

  // ---------- where home was ----------
  const homeForm = (i: number | 'new') => {
    const now = i === 'new' ? undefined : homes[i], gap = homes.findIndex(x => x.open), next = i === 'new' ? undefined : homes[i + 1];
    const place = placeField(() => {}, recent);
    if (now && !now.none) place.set({ lat: now.lat, lon: now.lon, label: [now.name, now.country].filter(Boolean).join(', ') });
    const from0: When | null = now ? (now.from === null ? null : { t: now.from, rough: now.rough }) : null, filling = i === 'new' && gap >= 0;
    const from = whenField('li-f', 'From', from0 ?? (filling && homes[gap].from !== null ? { t: homes[gap].from!, rough: homes[gap].rough } : null), [['start', born === undefined ? 'The start' : `The start, ${y(born)}`], ...(i === 'new' && homes.length && !filling ? [['', 'Choose'] as [string, string]] : [])],
      { chosen: i === 'new' && homes.length && !filling && !(born !== undefined && guessed) ? '' : 'start' });
    const end = next ?? (filling ? homes[gap + 1] : undefined);
    const until = whenField('li-u', 'Until', end?.from ? { t: end.from, rough: end.rough } : null, [['', 'Choose'], ['now', 'Still there']], { chosen: now && !next ? 'now' : '' });
    const roam = h('input', { id: 'li-roam', type: 'checkbox', checked: !!now?.none && !now.open, onchange: () => { place.el.hidden = roam.checked; } });
    place.el.hidden = roam.checked;
    const problem = complain();
    const save = () => {
      const p = place.get(), a = from.get(), b = until.get();
      if (!p && !roam.checked) { problem.textContent = 'Type a town, then pick it from the list.'; return; }
      if (!a && from.word() !== 'start') { problem.textContent = 'Choose the year you moved in.'; return; }
      if (!b && until.word() !== 'now') { problem.textContent = 'Choose the year you left, or Still there.'; return; }
      const f = a && (born === undefined || a.t > born) ? a : null;
      if (b && b.t <= (f?.t ?? born ?? -Infinity)) { problem.textContent = 'The year you left has to come after you moved in. Add a month if both were in the same year.'; return; }
      const bits = p?.label.split(', ') ?? [], x = roam.checked ? { lat: 0, lon: 0, name: '', country: '', none: true } : { lat: p!.lat, lon: p!.lon, name: bits[0], country: bits.at(-1)! };
      const list = i === 'new' ? paint(homes, x, f, b) : repaint(homes, i, x, f, b);
      // Straight on to the next one while there is still a gap.
      const more = list.some(h => h.open);
      put(list, more ? { home: 'new' } : null);
      if (more) document.querySelector<HTMLElement>('.homeform input[type=text]')?.focus();
    };
    return h('div', { className: 'homeform' }, h('b', {}, i !== 'new' ? 'Change this home' : filling && say(homes[gap]) ? `Where did you live from ${say(homes[gap])}?` : 'Where did you live?'), place.el, h('div', { className: 'pair' }, from.el, until.el),
      h('label', { className: 'tick' }, roam, 'Travelling, no fixed home'), problem,
      h('div', { className: 'row' }, h('button', { id: 'li-save', className: 'main', onclick: save }, 'Save'), h('button', { id: 'li-cancel', onclick: () => { open = null; draw(); } }, 'Cancel')));
  };
  const homeRows = homes.map((x, i) => {
    if (open && 'home' in open && open.home === i) return homeForm(i);
    const next = homes[i + 1], from = x.from === null ? (born !== undefined ? String(y(born)) : '') : say(x);
    const span = next ? `${from ? `${from} to` : 'Until'} ${say(next)}` : from ? `${x.open ? 'From' : 'Since'} ${from}` : 'The whole time';
    return h('div', { className: 'lived' + (x.open ? ' gap' : '') }, h('div', {}, h('b', {}, x.open ? 'Not filled in yet' : x.none ? 'No fixed home' : x.name), h('span', {}, span)),
      x.open ? h('button', { id: 'li-fill', onclick: () => { open = { home: 'new' }; draw(); } }, 'Fill in') : h('button', { id: `li-home${i}`, onclick: () => { open = { home: i }; draw(); } }, 'Change'),
      x.open ? null : h('button', { id: `li-unhome${i}`, 'aria-label': `Remove ${x.none ? 'this period' : x.name}`, onclick: () => put(homes.filter((_, k) => k !== i)) }, 'Remove'));
  });

  return [
    h('section', { className: 'homes' }, h('h3', {}, 'Where it starts'),
      h('p', { className: 'note' }, 'The date you were born, or any date you like. It can be long before your first photo, and the year alone will do.'), starts.el),
    h('section', { className: 'homes' }, h('h3', {}, 'Where you lived'),
      h('p', { className: 'note' }, !homes.length ? 'Add each town you lived in. No photos needed. Moves and trips are drawn from here.' : guessed ? 'This is a guess, from the town that keeps turning up in your photos. Earlier homes can be added on top.' : 'Trips start and end at whichever home it was at the time.'),
      ...homeRows,
      open && 'home' in open && open.home === 'new' ? homeForm('new') : h('div', { className: 'row' }, homes.length && guessed ? h('button', { id: 'li-right', onclick: () => put(homes) }, 'That is right') : null,
        h('button', { id: 'li-add', className: homes.length ? '' : 'main', onclick: () => { open = { home: 'new' }; draw(); } }, 'Add a home'),
        !guessed && t.total ? h('button', { id: 'li-guess', onclick: () => { open = null; redo(e => { delete e.homes; }); } }, 'Guess from photos') : null)),
    h('section', { className: 'homes' }, h('h3', {}, 'Trips'),
      h('p', { className: 'note' }, 'Trips with photos are already below. Add any others by hand.'),
      open && 'stay' in open ? stayForm(open.stay, e, recent, redo, draw) : h('div', { className: 'row' }, h('button', { id: 'li-trip', onclick: () => { open = { stay: 'new' }; draw(); } }, 'Add a trip'))),
  ];
}

const LENGTHS: [number, string][] = [[1, 'A day'], [4, 'A few days'], [7, 'A week'], [14, 'Two weeks'], [30, 'A month'], [90, 'Three months'], [180, 'Six months'], [365, 'A year']];
function stayForm(id: string, e: Edits, recent: Known[], redo: Redo, draw: () => void) {
  const now = e.stays?.find(s => s.id === id), place = placeField(() => {}, recent);
  if (now) place.set({ lat: now.lat, lon: now.lon, label: now.label });
  const when = whenField('st-w', 'Year', now ? { t: now.from, rough: now.precision === 'year' } : lastYear ? { t: Date.UTC(lastYear, 0, 1), rough: true } : null, [['', 'Choose']], { day: true, noDay: now?.precision === 'month' });
  const days = now ? Math.round((now.to - now.from) / DAY) : 7, near = LENGTHS.reduce((a, b) => (Math.abs(b[0] - days) < Math.abs(a[0] - days) ? b : a));
  const long = h('select', { id: 'st-long' }, LENGTHS.map(l => h('option', { value: String(l[0]), selected: l === near }, l[1])));
  const by = h('select', { id: 'st-by' }, h('option', { value: '' }, 'Guess for me'), (Object.keys(MODES) as Mode[]).map(m => h('option', { value: m, selected: !!now && e.legs?.[now.id] === m }, MODES[m].label)));
  const problem = complain();
  return h('div', { className: 'homeform' }, h('b', {}, now ? 'Change this trip' : 'Where did you go?'), place.el, when.el,
    h('div', { className: 'two' }, h('label', {}, 'For how long', long), h('label', {}, 'How you got there', by)), problem,
    h('div', { className: 'row' }, h('button', { id: 'st-save', className: 'main', onclick: () => {
      const p = place.get(), w = when.get();
      if (!p) { problem.textContent = 'Type a town, then pick it from the list.'; return; }
      if (!w) { problem.textContent = 'Choose a year.'; return; }
      lastYear = y(w.t); open = null;
      // With no month, call it the middle of the year.
      const from = w.rough ? Date.UTC(lastYear, 5, 15) : when.day() ? w.t : w.t + 9 * DAY;
      const s: Stay = { id: now?.id ?? 'stay' + newId(), lat: p.lat, lon: p.lon, label: p.label, from, to: from + +long.value * DAY, precision: w.rough ? 'year' : when.day() ? 'day' : 'month' };
      redo(e => { e.stays = [...(e.stays ?? []).filter(o => o.id !== s.id), s]; if (by.value) (e.legs ??= {})[s.id] = by.value as Mode; else if (e.legs) delete e.legs[s.id]; });
    } }, 'Save'), h('button', { id: 'st-cancel', onclick: () => { open = null; draw(); } }, 'Cancel'),
      now ? h('button', { id: 'st-gone', onclick: () => { open = null; redo(e => dropStays(e, [now.id])); } }, 'Delete trip') : null));
}
export function dropStays(e: Edits, ids: string[]) {
  e.stays = e.stays?.filter(s => !ids.includes(s.id));
  for (const id of ids) if (e.legs) delete e.legs[id];
}
/** Whether anything has been entered that is worth keeping without a single photo. */
export const hasLife = (e: Edits | null) => !!e && (e.born !== undefined || !!e.homes?.length || !!e.stays?.length);
