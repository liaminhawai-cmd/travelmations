import { MONTHS, placeField, type Known } from './details';
import { DAY } from './dates';
import { h } from './dom';
import { moveIn, newId, type When } from './home';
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

const type = () => document.querySelector<HTMLElement>('.homeform input[type=text]')?.focus();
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
function whenField(id: string, label: string, value: When | null, extra: [string, string][], o: { day?: boolean; noDay?: boolean; chosen?: string; since?: number } = {}) {
  // From birth, earliest first, if that is known. Otherwise back from today.
  const now = new Date().getFullYear(), years = o.since !== undefined ? Array.from({ length: Math.max(1, now - y(o.since) + 1) }, (_, i) => y(o.since!) + i) : Array.from({ length: now - 1899 }, (_, i) => now - i);
  if (value && !years.includes(y(value.t))) years.unshift(y(value.t));
  const pick = (n: string, opts: [string, string][], v: string) => h('select', { id: id + n, onchange: () => sync() }, opts.map(([k, t]) => h('option', { value: k, selected: k === v }, t)));
  const year = pick('y', [...extra, ...years.map((v): [string, string] => [String(v), String(v)])], value ? String(y(value.t)) : o.chosen ?? extra[0]?.[0] ?? '');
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
    setYear: (v: number) => { if (years.includes(v)) { year.value = String(v); sync(); } },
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
    const now = i === 'new' ? undefined : homes[i], gap = i === 'new' ? homes.find(x => x.open) : undefined, first = i === 'new' && (!homes.length || (guessed && born !== undefined));
    const place = placeField(() => {}, recent, v => from.setYear(v));
    if (now && !now.none) place.set({ lat: now.lat, lon: now.lon, label: [now.name, now.country].filter(Boolean).join(', ') });
    const since = now ?? gap, extra: [string, string][] = [...(since || first ? [] : [['', 'Choose'] as [string, string]]), ['start', born === undefined ? 'The start' : `The start, ${y(born)}`]];
    const from = whenField('li-f', 'Moved in', since && since.from !== null ? { t: since.from, rough: since.rough } : null, extra, { chosen: since || first ? 'start' : '', since: born });
    // Only needed if two homes both claim the start.
    const until = whenField('li-u', 'Moved out', null, [['', 'Choose']], { since: born });
    until.el.hidden = true;
    const roam = h('input', { id: 'li-roam', type: 'checkbox', checked: !!now?.none && !now.open, onchange: () => { place.el.hidden = roam.checked; } });
    place.el.hidden = roam.checked;
    const problem = complain();
    const save = () => {
      const p = place.get(), a = from.get(), b = until.el.hidden ? null : until.get();
      if (!p && !roam.checked) { problem.textContent = 'Type a town, then pick it from the list.'; return; }
      if (!a && from.word() !== 'start') { problem.textContent = 'Choose the year you moved in.'; return; }
      const f = a && (born === undefined || a.t > born) ? a : null;
      if (b && b.t <= (f?.t ?? born ?? -Infinity)) { problem.textContent = 'You left before you moved in. Check the years, or add a month.'; return; }
      const bits = p?.label.split(', ') ?? [], x = roam.checked ? { lat: 0, lon: 0, name: '', country: '', none: true } : { lat: p!.lat, lon: p!.lon, name: bits[0], country: bits.at(-1)! };
      const got = moveIn(homes, i === 'new' ? null : i, x, f, b);
      if (got.clash) {
        const other = got.clash.name || 'your travels';
        if (f) problem.textContent = `You already moved to ${other} at that time. Add a month so it is clear which came first.`;
        else { until.el.hidden = false; problem.textContent = `${other} is down as the start already. When did you leave ${bits[0] || 'on your travels'}?`; }
        return;
      }
      // Ready for the next one straight away.
      put(got.homes!, i === 'new' ? { home: 'new' } : null);
      if (i === 'new') type();
    };
    const go = (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.defaultPrevented && !(e.target as HTMLElement).matches('button')) { e.preventDefault(); save(); } };
    return h('div', { className: 'homeform', onkeydown: go }, h('b', {}, i !== 'new' ? 'Change this home' : homes.length && !first ? 'Where did you move next?' : 'Where did you live first?'), place.el, from.el, until.el,
      h('label', { className: 'tick' }, roam, 'Travelling, no fixed home'), problem,
      h('div', { className: 'row' }, h('button', { id: 'li-save', className: 'main', onclick: save }, i === 'new' ? 'Add' : 'Save'), h('button', { id: 'li-cancel', onclick: () => { open = null; draw(); } }, i === 'new' && homes.length ? 'That is all' : 'Cancel')));
  };
  const homeRows = homes.map((x, i) => {
    if (open && 'home' in open && open.home === i) return homeForm(i);
    const next = homes[i + 1], from = x.from === null ? (born !== undefined ? String(y(born)) : '') : say(x);
    const span = next ? from === say(next) ? from : `${from ? `${from} to` : 'Until'} ${say(next)}` : from ? `${x.open ? 'From' : 'Since'} ${from}` : 'The whole time';
    return h('div', { className: 'lived' + (x.open ? ' gap' : '') }, h('div', {}, h('b', {}, x.open ? 'Not filled in yet' : x.none ? 'No fixed home' : x.name), h('span', {}, span)),
      x.open ? h('button', { id: 'li-fill', onclick: () => { open = { home: 'new' }; draw(); type(); } }, 'Fill in') : h('button', { id: `li-home${i}`, onclick: () => { open = { home: i }; draw(); } }, 'Change'),
      x.open ? null : h('button', { id: `li-unhome${i}`, 'aria-label': `Remove ${x.none ? 'this period' : x.name}`, onclick: () => put(homes.filter((_, k) => k !== i)) }, 'Remove'));
  });

  return [
    h('section', { className: 'homes' }, h('h3', {}, 'Where it starts'),
      h('p', { className: 'note' }, 'The date you were born, or any date you like. It can be long before your first photo, and the year alone will do.'), starts.el),
    h('section', { className: 'homes' }, h('h3', {}, 'Where you lived'),
      h('p', { className: 'note' }, !homes.length ? 'Add each town and the year you moved in. You are taken to have stayed until the next move. No photos needed.' : guessed ? 'This is a guess, from the town that keeps turning up in your photos. Earlier homes can be added on top.' : 'Trips start and end at whichever home it was at the time.'),
      ...homeRows,
      open && 'home' in open && open.home === 'new' ? homeForm('new') : h('div', { className: 'row' }, homes.length && guessed ? h('button', { id: 'li-right', onclick: () => put(homes) }, 'That is right') : null,
        h('button', { id: 'li-add', className: homes.length ? '' : 'main', onclick: () => { open = { home: 'new' }; draw(); type(); } }, 'Add a home'),
        !guessed && t.total ? h('button', { id: 'li-guess', onclick: () => { open = null; redo(e => { delete e.homes; }); } }, 'Guess from photos') : null)),
    h('section', { className: 'homes' }, h('h3', {}, 'Trips'),
      h('p', { className: 'note' }, 'Trips with photos are already below. Add any others by hand.'),
      open && 'stay' in open ? stayForm(open.stay, e, recent, redo, draw) : h('div', { className: 'row' }, h('button', { id: 'li-trip', onclick: () => { open = { stay: 'new' }; draw(); type(); } }, 'Add a trip'))),
  ];
}

const LENGTHS: [number, string][] = [[1, 'A day'], [4, 'A few days'], [7, 'A week'], [14, 'Two weeks'], [30, 'A month'], [90, 'Three months'], [180, 'Six months'], [365, 'A year']];
function stayForm(id: string, e: Edits, recent: Known[], redo: Redo, draw: () => void) {
  const now = e.stays?.find(s => s.id === id), place = placeField(() => {}, recent, v => when.setYear(v));
  if (now) place.set({ lat: now.lat, lon: now.lon, label: now.label });
  const when = whenField('st-w', 'Year', now ? { t: now.from, rough: now.precision === 'year' } : lastYear ? { t: Date.UTC(lastYear, 0, 1), rough: true } : null, [['', 'Choose']], { day: true, noDay: now?.precision === 'month', since: e.born });
  const days = now ? Math.round((now.to - now.from) / DAY) : 7, near = LENGTHS.reduce((a, b) => (Math.abs(b[0] - days) < Math.abs(a[0] - days) ? b : a));
  const long = h('select', { id: 'st-long' }, LENGTHS.map(l => h('option', { value: String(l[0]), selected: l === near }, l[1])));
  const by = h('select', { id: 'st-by' }, h('option', { value: '' }, 'Guess for me'), (Object.keys(MODES) as Mode[]).map(m => h('option', { value: m, selected: !!now && e.legs?.[now.id] === m }, MODES[m].label)));
  const problem = complain();
  const save = () => {
      const p = place.get(), w = when.get();
      if (!p) { problem.textContent = 'Type a town, then pick it from the list.'; return; }
      if (!w) { problem.textContent = 'Choose a year.'; return; }
      lastYear = y(w.t); open = now ? null : { stay: 'new' };
      // With no month, call it the middle of the year.
      const from = w.rough ? Date.UTC(lastYear, 5, 15) : when.day() ? w.t : w.t + 9 * DAY;
      const s: Stay = { id: now?.id ?? 'stay' + newId(), lat: p.lat, lon: p.lon, label: p.label, from, to: from + +long.value * DAY, precision: w.rough ? 'year' : when.day() ? 'day' : 'month' };
      redo(e => { e.stays = [...(e.stays ?? []).filter(o => o.id !== s.id), s]; if (by.value) (e.legs ??= {})[s.id] = by.value as Mode; else if (e.legs) delete e.legs[s.id]; });
      if (!now) type();
  };
  const go = (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.defaultPrevented && !(e.target as HTMLElement).matches('button')) { e.preventDefault(); save(); } };
  return h('div', { className: 'homeform', onkeydown: go }, h('b', {}, now ? 'Change this trip' : 'Where did you go?'), place.el, when.el,
    h('div', { className: 'two' }, h('label', {}, 'For how long', long), h('label', {}, 'How you got there', by)), problem,
    h('div', { className: 'row' }, h('button', { id: 'st-save', className: 'main', onclick: save }, now ? 'Save' : 'Add'), h('button', { id: 'st-cancel', onclick: () => { open = null; draw(); } }, now ? 'Cancel' : 'Close'),
      now ? h('button', { id: 'st-gone', onclick: () => { open = null; redo(e => dropStays(e, [now.id])); } }, 'Delete trip') : null));
}
export function dropStays(e: Edits, ids: string[]) {
  e.stays = e.stays?.filter(s => !ids.includes(s.id));
  for (const id of ids) if (e.legs) delete e.legs[id];
}
/** Whether anything has been entered that is worth keeping without a single photo. */
export const hasLife = (e: Edits | null) => !!e && (e.born !== undefined || !!e.homes?.length || !!e.script?.length || !!e.stays?.length);
