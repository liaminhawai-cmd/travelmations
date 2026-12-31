import { faceEl } from './cast';
import { columns } from './columns';
import { h, plural } from './dom';
import { km } from './geo';
import { dropStays, lifeSection, setOpen } from './life';
import { thumbUrl } from './images';
import { lineKm } from './network';
import type { Cast } from './people';
import { MODES, vehicleIcon } from './transport';
import { leaveOut, type Trip } from './trip';
import type { Edits, Mode, Stop } from './types';

export interface RouteHost { /** Whose it is, if there is more than one person. */ who(): string; people(): Cast[]; on(): string; colour(p: Cast): string; follow(id: string): void; bring(): void; trip(): Trip; edits(): Edits; change(edit: (e: Edits) => void): void; undo(): void; canUndo(): boolean; close(): void }
const WITHIN: [string, string][] = [['', 'Automatic'], ['5', '5 km'], ['15', '15 km'], ['30', '30 km, a city'], ['60', '60 km, a city and around it'], ['150', '150 km, a region']];

/** Edits to a journey hang off the photos at its far end, so they last if the stops are cut up differently. */
const set = <T>(map: Record<string, T>, s: Stop, v: T | undefined) => { for (const p of s.photos) delete map[p.id]; if (v !== undefined) map[s.key] = v; };

/** Everybody side by side, rather than one person at a time. */
let side = false;
/** The place somebody came here to see. */
let here: string | undefined;
/** The trip laid out as places joined by lines. */
export function drawRoute(dialog: HTMLDialogElement, host: RouteHost, listOnly = false) {
  const everyone = host.people();
  if (everyone.length < 2) side = false;
  if (side && listOnly) return;
  const { stops } = host.trip(), e = host.edits(), scroll = dialog.scrollTop, focus = document.activeElement?.id;
  const redo = (edit: (e: Edits) => void) => { host.change(edit); drawRoute(dialog, host); };
  const within = h('select', { id: 'ro-within', onchange: () => redo(e => { e.reach = +within.value || undefined; }) }, WITHIN.map(([v, t]) => h('option', { value: v, selected: v === String(e.reach ?? '') }, t)));

  const rows = stops.flatMap((s, i) => {
    const cover = s.shown[0]?.photo, joined = [s.key, ...s.photos.map(p => p.id), ...(s.stays ?? [])].filter((id, k, all) => e.joins?.[id] && all.indexOf(id) === k);
    const place = h('li', { className: s.key === here ? 'node here' : 'node' }, cover ? h('img', { src: thumbUrl(cover) || undefined, alt: '' }) : vehicleIcon(s.home ? 'home' : 'place', 56), h('div', {}, h('b', {}, s.name), h('span', {}, [s.home && (s.lived ? 'Lived here' : 'Back home'), (!s.home || s.lived || s.photos.length > 0) && s.dates !== 'Home' && s.dates, s.photos.length > 0 && plural(s.photos.length, 'photo')].filter(Boolean).join(', '))),
      joined.length ? h('button', { id: `ro-split${i}`, onclick: () => redo(e => { for (const id of joined) delete e.joins![id]; }) }, 'Split up') : null,
      s.stays ? h('button', { id: `ro-edit${i}`, onclick: () => { setOpen({ stay: s.stays![0] }); drawRoute(dialog, host); dialog.querySelector('.homeform')?.scrollIntoView({ block: 'center' }); } }, 'Change') : null,
      h('button', { id: `ro-drop${i}`, 'aria-label': `Remove ${s.name}`, disabled: stops.length < 2, onclick: () => redo(e => { if (s.stays) dropStays(e, s.stays); if (s.photos.length || !s.stays) leaveOut(e, s); }) }, 'Remove'));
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
  const list = h('ol', { className: 'route' }, rows);
  list.querySelectorAll<HTMLButtonElement>('button').forEach(b => { b.type = 'button'; });
  // Roads turn up a moment later. That must not disturb a form being filled in above.
  if (listOnly) { dialog.querySelector('.route')?.replaceWith(list); if (focus && !dialog.contains(document.activeElement)) document.getElementById(focus)?.focus({ preventScroll: true }); return; }
  /** Somebody else's timeline, at one of their places if there is one to go to. */
  const turnTo = (id: string, key?: string) => {
    setOpen(null); side = false; here = key; host.follow(id); drawRoute(dialog, host);
    const at = dialog.querySelector('.node.here');
    if (at) at.scrollIntoView({ block: 'center' }); else dialog.scrollTop = 0;
  };
  const whose = everyone.length > 1 && h('div', { className: 'turnto', role: 'group', 'aria-label': 'Whose timeline' },
    h('button', { id: 'ro-side', 'aria-pressed': String(side), onclick: () => { setOpen(null); side = true; drawRoute(dialog, host); dialog.scrollTop = 0; } }, 'Side by side'),
    everyone.map((p, i) => h('button', { id: `ro-who${i}`, 'aria-pressed': String(!side && p.id === host.on()), onclick: () => turnTo(p.id) }, faceEl(p, host.colour(p), 32), p.name || 'No name yet')));
  dialog.classList.toggle('broad', side);
  dialog.replaceChildren(h('form', { onsubmit: (e: Event) => e.preventDefault() },
    h('header', {}, h('h2', { id: 'route-title' }, side ? 'Timeline: everyone' : host.who() ? `Timeline: ${host.who()}` : 'Timeline'), h('button', { type: 'button', id: 'ro-import', title: 'Family files, spreadsheets, photos or songs', onclick: host.bring }, 'Import'), h('button', { type: 'button', id: 'ro-undo', disabled: !host.canUndo(), onclick: () => { host.undo(); drawRoute(dialog, host); } }, 'Undo'), h('button', { type: 'button', id: 'ro-done', className: 'main', onclick: () => { setOpen(null); here = undefined; host.close(); } }, 'Done')),
    whose, ...(side ? [columns(everyone, host.colour, turnTo)] : [
    ...lifeSection(host.trip(), e, redo, () => drawRoute(dialog, host)),
    stops.length ? h('h3', {}, 'The journey') : null,
    host.trip().total > 0 && h('label', { htmlFor: 'ro-within' }, 'Treat everything this close as one stop', within),
    stops.length > 1 && h('p', { className: 'note' }, 'Pick how you travelled on each line. Cars, buses, trains and ferries follow real roads, railways and ferry lines. The way is the likeliest one, not a record of the one you took.'),
    list])));
  dialog.querySelectorAll('button:not([type])').forEach(b => b.setAttribute('type', 'button'));
  dialog.querySelectorAll<HTMLButtonElement>('.route button, .homes button').forEach(b => { b.type = 'button'; });
  dialog.oncancel = ev => { ev.preventDefault(); setOpen(null); host.close(); };
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = scroll;
  if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
}
