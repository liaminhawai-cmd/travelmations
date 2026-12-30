import { h, plural } from './dom';
import { km } from './geo';
import { thumbUrl } from './images';
import { MODES, vehicleIcon } from './transport';
import { leaveOut, type Trip } from './trip';
import type { Edits, Mode, Stop } from './types';

export interface RouteHost { trip(): Trip; edits(): Edits; change(edit: (e: Edits) => void): void; undo(): void; canUndo(): boolean; close(): void }
const WITHIN: [string, string][] = [['', 'Automatic'], ['5', '5 km'], ['15', '15 km'], ['30', '30 km, a city'], ['60', '60 km, a city and around it'], ['150', '150 km, a region']];

/** Edits to a journey hang off the photos at its far end, so they last if the stops are cut up differently. */
const set = <T>(map: Record<string, T>, s: Stop, v: T | undefined) => { for (const p of s.photos) delete map[p.id]; if (v !== undefined) map[s.key] = v; };

/** The trip laid out as places joined by lines. */
export function drawRoute(dialog: HTMLDialogElement, host: RouteHost) {
  const { stops } = host.trip(), e = host.edits(), scroll = dialog.scrollTop, focus = document.activeElement?.id;
  const redo = (edit: (e: Edits) => void) => { host.change(edit); drawRoute(dialog, host); };
  const within = h('select', { id: 'ro-within', onchange: () => redo(e => { e.reach = +within.value || undefined; }) }, WITHIN.map(([v, t]) => h('option', { value: v, selected: v === String(e.reach ?? '') }, t)));

  const rows = stops.flatMap((s, i) => {
    const cover = s.shown[0].photo, joined = s.photos.filter(p => e.joins?.[p.id]);
    const place = h('li', { className: 'node' }, h('img', { src: thumbUrl(cover) || undefined, alt: '' }), h('div', {}, h('b', {}, s.name), h('span', {}, `${s.dates}, ${plural(s.photos.length, 'photo')}`)),
      joined.length ? h('button', { id: `ro-split${i}`, onclick: () => redo(e => { for (const p of joined) delete e.joins![p.id]; }) }, 'Split up') : null,
      h('button', { id: `ro-drop${i}`, 'aria-label': `Remove ${s.name}`, disabled: stops.length < 2, onclick: () => redo(e => leaveOut(e, s)) }, 'Remove'));
    if (!i) return [place];
    const from = stops[i - 1], d = km(from, s), gap = (s.photos[0].t! - from.photos.at(-1)!.t!) / 3600_000;
    const time = gap < 0 ? '' : gap < 48 ? `, ${plural(Math.max(1, Math.round(gap)), 'hour')} between photos` : `, ${plural(Math.round(gap / 24), 'day')} between photos`;
    const line = h('i', { className: 'wire' }); line.style.borderColor = s.by === 'none' ? '#b6c2d0' : s.by === 'walk' ? '#8b9bb0' : MODES[s.by].colour; line.style.borderLeftStyle = s.by === 'none' ? 'dotted' : MODES[s.by].dash ? 'dashed' : 'solid';
    return [h('li', { className: 'link' }, line, h('div', {},
      h('p', { className: 'note' }, h('b', {}, MODES[s.by].label), `${s.guessed ? ' (a guess)' : ''}, ${Math.round(d).toLocaleString('en-AU')} km${time}`),
      h('div', { className: 'modes', role: 'group', 'aria-label': `How you got to ${s.name}` },
        (Object.keys(MODES) as Mode[]).map(m => h('button', { id: `ro-${i}-${m}`, title: MODES[m].label, 'aria-label': MODES[m].label, 'aria-pressed': String(m === s.by), onclick: () => redo(e => { set((e.legs ??= {}), s, m); }) }, vehicleIcon(m)))),
      h('button', { id: `ro-join${i}`, className: 'join', onclick: () => redo(e => { (e.joins ??= {})[s.key] = from.key; if (e.legs) set(e.legs, s, undefined); }) }, `Group with ${from.name}`))), place];
  });
  dialog.replaceChildren(h('form', { onsubmit: (e: Event) => e.preventDefault() },
    h('header', {}, h('h2', { id: 'route-title' }, 'Route'), h('button', { type: 'button', id: 'ro-undo', disabled: !host.canUndo(), onclick: () => { host.undo(); drawRoute(dialog, host); } }, 'Undo'), h('button', { type: 'button', id: 'ro-done', className: 'main', onclick: host.close }, 'Done')),
    h('label', { htmlFor: 'ro-within' }, 'Treat everything this close as one stop', within),
    h('p', { className: 'note' }, 'Lines run straight between places rather than along the actual roads or tracks.'),
    h('ol', { className: 'route' }, rows)));
  dialog.querySelectorAll('button:not([type])').forEach(b => b.setAttribute('type', 'button'));
  dialog.querySelectorAll<HTMLButtonElement>('.route button').forEach(b => { b.type = 'button'; });
  dialog.oncancel = ev => { ev.preventDefault(); host.close(); };
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = scroll;
  if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
}
