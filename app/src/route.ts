import { MONTHS, placeField } from './details';
import { h, plural } from './dom';
import { km } from './geo';
import { sortHomes } from './home';
import { thumbUrl } from './images';
import { lineKm } from './network';
import { MODES, vehicleIcon } from './transport';
import { leaveOut, type Trip } from './trip';
import type { Edits, Home, Mode, Stop } from './types';

export interface RouteHost { trip(): Trip; edits(): Edits; change(edit: (e: Edits) => void): void; undo(): void; canUndo(): boolean; close(): void }
const WITHIN: [string, string][] = [['', 'Automatic'], ['5', '5 km'], ['15', '15 km'], ['30', '30 km, a city'], ['60', '60 km, a city and around it'], ['150', '150 km, a region']];

/** Edits to a journey hang off the photos at its far end, so they last if the stops are cut up differently. */
const set = <T>(map: Record<string, T>, s: Stop, v: T | undefined) => { for (const p of s.photos) delete map[p.id]; if (v !== undefined) map[s.key] = v; };

const when = (t: number) => { const d = new Date(t); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
/** Which home is being changed: its place in the list, or one past the end for a new one. */
let changing: number | null = null;

function homeSection(t: Trip, e: Edits, redo: (edit: (e: Edits) => void) => void, draw: () => void) {
  const homes = t.homes, guessed = !e.homes;
  const put = (list: Home[]) => { changing = null; redo(e => { e.homes = sortHomes(list); }); };
  const rows = homes.map((x, i) => h('div', { className: 'lived' }, h('div', {}, h('b', {}, x.none ? 'No fixed home' : x.name), h('span', {}, [x.from === null ? (homes[i + 1] ? 'From the start' : 'The whole time') : `From ${when(x.from)}`, homes[i + 1] && ` to ${when(homes[i + 1].from!)}`].filter(Boolean).join(''))),
    h('button', { id: `ro-home${i}`, onclick: () => { changing = i; draw(); } }, 'Change'),
    h('button', { id: `ro-unhome${i}`, 'aria-label': `Remove home in ${x.name}`, onclick: () => put(homes.filter((_, k) => k !== i)) }, 'Remove')));
  let form: HTMLElement | null = null;
  if (changing !== null) {
    const now = homes[changing], first = changing === 0 && !homes[1] || !homes.length || now?.from === null, k = changing;
    const place = placeField(() => {});
    if (now && !now.none) place.set({ lat: now.lat, lon: now.lon, label: [now.name, now.country].filter(Boolean).join(', ') });
    const roam = h('input', { id: 'ro-roam', type: 'checkbox', checked: !!now?.none, onchange: () => { place.el.hidden = roam.checked; } });
    place.el.hidden = roam.checked;
    const at = new Date(now?.from ?? t.to), years = Array.from({ length: Math.max(1, new Date(t.to).getUTCFullYear() - new Date(t.from).getUTCFullYear() + 1) }, (_, i) => new Date(t.from).getUTCFullYear() + i);
    const month = h('select', { id: 'ro-hm' }, MONTHS.map((m, i) => h('option', { value: String(i), selected: i === at.getUTCMonth() }, m)));
    const year = h('select', { id: 'ro-hy' }, years.map(y => h('option', { value: String(y), selected: y === at.getUTCFullYear() }, String(y))));
    const problem = h('p', { className: 'note', role: 'alert' });
    form = h('div', { className: 'homeform' }, place.el, h('label', { className: 'tick' }, roam, 'Travelling, no fixed home'),
      first ? null : h('div', { className: 'two' }, h('label', {}, 'Moved in', month), h('label', {}, 'Year', year)), problem,
      h('div', { className: 'row' }, h('button', { id: 'ro-homesave', className: 'main', onclick: () => {
        const p = place.get();
        if (!p && !roam.checked) { problem.textContent = 'Pick a town from the list first.'; return; }
        const bits = p?.label.split(', ') ?? [], home: Home = { from: first ? null : Date.UTC(+year.value, +month.value, 1), lat: p?.lat ?? 0, lon: p?.lon ?? 0, name: roam.checked ? '' : bits[0], country: roam.checked ? '' : bits.at(-1)!, ...(roam.checked ? { none: true } : {}) };
        put([...homes.filter((_, i) => i !== k), home]);
      } }, 'Save'), h('button', { onclick: () => { changing = null; draw(); } }, 'Cancel')));
  }
  const known = homes.length > 0;
  return h('section', { className: 'homes' }, h('h3', {}, 'Home'),
    h('p', { className: 'note' }, known ? (guessed ? 'This is a guess, from the town that keeps turning up. Trips start and end here.' : 'Trips start and end here.') : 'Add where you lived and every trip will start and end there.'),
    ...rows, form,
    changing === null ? h('div', { className: 'row' }, known && guessed ? h('button', { id: 'ro-right', onclick: () => put(homes) }, 'That is right') : null,
      h('button', { id: 'ro-moved', onclick: () => { changing = homes.length; draw(); } }, known ? 'I moved house' : 'Add home'),
      !guessed ? h('button', { id: 'ro-guess', onclick: () => redo(e => { delete e.homes; }) }, 'Guess for me') : null) : null);
}

/** The trip laid out as places joined by lines. */
export function drawRoute(dialog: HTMLDialogElement, host: RouteHost) {
  const { stops } = host.trip(), e = host.edits(), scroll = dialog.scrollTop, focus = document.activeElement?.id;
  const redo = (edit: (e: Edits) => void) => { host.change(edit); drawRoute(dialog, host); };
  const within = h('select', { id: 'ro-within', onchange: () => redo(e => { e.reach = +within.value || undefined; }) }, WITHIN.map(([v, t]) => h('option', { value: v, selected: v === String(e.reach ?? '') }, t)));

  const rows = stops.flatMap((s, i) => {
    const cover = s.shown[0]?.photo, joined = s.photos.filter(p => e.joins?.[p.id]);
    const place = h('li', { className: 'node' }, cover ? h('img', { src: thumbUrl(cover) || undefined, alt: '' }) : vehicleIcon('home', 56), h('div', {}, h('b', {}, s.name), h('span', {}, s.photos.length ? `${s.home ? 'Home, ' : ''}${s.dates}, ${plural(s.photos.length, 'photo')}` : 'Home, no photos')),
      joined.length ? h('button', { id: `ro-split${i}`, onclick: () => redo(e => { for (const p of joined) delete e.joins![p.id]; }) }, 'Split up') : null,
      h('button', { id: `ro-drop${i}`, 'aria-label': `Remove ${s.name}`, disabled: stops.length < 2, onclick: () => redo(e => leaveOut(e, s)) }, 'Remove'));
    if (!i) return [place];
    const from = stops[i - 1], d = s.path ? lineKm(s.path) : km(from, s), gap = ((s.photos[0]?.t ?? NaN) - (from.photos.at(-1)?.t ?? NaN)) / 3600_000;
    const time = !(gap >= 0) ? '' : gap < 48 ? `, ${plural(Math.max(1, Math.round(gap)), 'hour')} between photos` : `, ${plural(Math.round(gap / 24), 'day')} between photos`;
    const line = h('i', { className: 'wire' }); line.style.borderColor = s.by === 'none' ? '#b6c2d0' : s.by === 'walk' ? '#8b9bb0' : MODES[s.by].colour; line.style.borderLeftStyle = s.by === 'none' ? 'dotted' : MODES[s.by].dash ? 'dashed' : 'solid';
    return [h('li', { className: 'link' }, line, h('div', {},
      h('p', { className: 'note' }, h('b', {}, MODES[s.by].label), `${s.guessed ? ' (a guess)' : ''}, ${Math.round(d).toLocaleString('en-AU')} km${s.path ? { train: ' by rail', ferry: ' by sea and road' }[s.by as string] ?? ' by road' : s.pathless ? ` in a straight line, as no ${{ train: 'railway', ferry: 'ferry' }[s.by as string] ?? 'road'} was found` : ''}${time}`),
      h('div', { className: 'modes', role: 'group', 'aria-label': `How you got to ${s.name}` },
        (Object.keys(MODES) as Mode[]).map(m => h('button', { id: `ro-${i}-${m}`, title: MODES[m].label, 'aria-label': MODES[m].label, 'aria-pressed': String(m === s.by), onclick: () => redo(e => { set((e.legs ??= {}), s, m); }) }, vehicleIcon(m)))),
      h('button', { id: `ro-join${i}`, className: 'join', onclick: () => redo(e => { (e.joins ??= {})[s.key] = from.key; if (e.legs) set(e.legs, s, undefined); }) }, `Group with ${from.name}`))), place];
  });
  dialog.replaceChildren(h('form', { onsubmit: (e: Event) => e.preventDefault() },
    h('header', {}, h('h2', { id: 'route-title' }, 'Route'), h('button', { type: 'button', id: 'ro-undo', disabled: !host.canUndo(), onclick: () => { host.undo(); drawRoute(dialog, host); } }, 'Undo'), h('button', { type: 'button', id: 'ro-done', className: 'main', onclick: () => { changing = null; host.close(); } }, 'Done')),
    homeSection(host.trip(), e, redo, () => drawRoute(dialog, host)),
    h('label', { htmlFor: 'ro-within' }, 'Treat everything this close as one stop', within),
    h('p', { className: 'note' }, 'Cars, buses, trains and ferries follow real roads, railways and ferry lines. The way is the likeliest one, not a record of the one you took.'),
    h('ol', { className: 'route' }, rows)));
  dialog.querySelectorAll('button:not([type])').forEach(b => b.setAttribute('type', 'button'));
  dialog.querySelectorAll<HTMLButtonElement>('.route button, .homes button').forEach(b => { b.type = 'button'; });
  dialog.oncancel = ev => { ev.preventDefault(); host.close(); };
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = scroll;
  if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
}
