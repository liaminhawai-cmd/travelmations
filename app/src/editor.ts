import { vehicleIcon } from './transport';
import { leaveOut } from './trip';
import { $, h, plural } from './dom';
import { thumbUrl } from './images';
import type { Trip } from './trip';
import type { Edits, Photo, Size, Stop } from './types';

export interface EditorHost {
  trip(): Trip;
  edits(): Edits;
  missing(): number;
  selected(): string | null;
  change(edit: (e: Edits) => void): void;
  undo(): void;
  canUndo(): boolean;
  select(photo: Photo | null, stop?: Stop): void;
  details(photos: Photo[]): void;
  fixMissing(): void;
  startOver(): void;
  close(): void;
  plain(on?: boolean): boolean;
}
export const SIZES: [Size, string][] = [[1, 'Small'], [2, 'Medium'], [3, 'Large'], [4, 'Full']];
const PAGE = 120;

const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

export class Editor {
  open: string | null = null;
  private limit = PAGE;
  private sure = false;
  constructor(private host: EditorHost) {}

  show(stop: Stop | null) { if (stop && stop.key !== this.open && !stop.photos.some(p => p.id === this.open)) { this.open = stop.key; this.limit = PAGE; } this.render(); }

  render() {
    const panel = $('panel');
    if (panel.hidden) return;
    const { host } = this, t = host.trip(), e = host.edits(), top = panel.scrollTop, focus = document.activeElement?.id;
    const title = h('input', { id: 'ed-title', type: 'text', value: t.title, maxLength: 80, onchange: () => host.change(e => { e.title = title.value.trim() || undefined; }) });
    const from = h('input', { id: 'ed-from', type: 'date', value: isoDay(e.from ?? t.from), min: isoDay(t.from), max: isoDay(t.to), onchange: () => host.change(e => { const v = Date.parse(from.value); e.from = isNaN(v) || v <= t.from ? undefined : v; }) });
    const to = h('input', { id: 'ed-to', type: 'date', value: isoDay(e.to ?? t.to), min: isoDay(t.from), max: isoDay(t.to), onchange: () => host.change(e => { const v = Date.parse(to.value) + 86_399_999; e.to = isNaN(v) || v >= t.to ? undefined : v; }) });
    const count = Math.min(e.target ?? t.autoTarget, t.maxTarget), out = h('span', {}, String(count));
    const range = h('input', { id: 'ed-stops', type: 'range', min: '1', max: String(t.maxTarget), value: String(count), oninput: () => { out.textContent = range.value; }, onchange: () => host.change(e => { e.target = +range.value === t.autoTarget ? undefined : +range.value; }) });
    const missing = host.missing();

    panel.replaceChildren(...[
      h('header', {}, h('h2', {}, 'Edit the trip'), h('button', { id: 'ed-undo', disabled: !host.canUndo(), onclick: () => host.undo() }, 'Undo'), h('button', { id: 'ed-close', onclick: () => host.close() }, 'Done')),
      missing ? h('p', {}, h('button', { id: 'ed-missing', className: 'warn', onclick: () => host.fixMissing() }, `${plural(missing, 'photo')} still ${missing === 1 ? 'needs' : 'need'} a place or date`)) : null,
      h('label', { htmlFor: 'ed-title' }, 'Title', title),
      t.total > 0 && h('div', { className: 'pair' }, h('label', { htmlFor: 'ed-from' }, 'From', from), h('label', { htmlFor: 'ed-to' }, 'To', to)),
      t.maxTarget > 1 ? h('label', { htmlFor: 'ed-stops' }, t.homes.length ? 'Stops away from home: ' : 'Number of stops: ', out, range) : null,
      h('h3', {}, 'Stops'),
      ...t.stops.map(s => this.stop(s, true)),
      t.quiet.length ? h('h3', {}, 'Left out') : null,
      t.quiet.length ? h('p', { className: 'note' }, 'Places with only a few photos, or that you removed. Add any of them back.') : null,
      ...t.quiet.slice(0, 60).map(s => this.stop(s, false)),
      h('h3', {}, 'Globe'),
      h('div', { className: 'sizes', role: 'group', 'aria-label': 'Globe style' }, ([['Satellite', false], ['Drawn map', true]] as const).map(([l, v]) => h('button', { id: v ? 'ed-map' : 'ed-sat', 'aria-pressed': String(host.plain() === v), onclick: () => { host.plain(v); this.render(); } }, l))),
      h('h3', {}, 'Start over'),
      this.sure
        ? h('div', { className: 'row' }, h('button', { id: 'ed-yes', className: 'main', onclick: () => { this.sure = false; host.startOver(); } }, 'Remove every photo'), h('button', { onclick: () => { this.sure = false; this.render(); } }, 'Keep them'))
        : h('button', { id: 'ed-over', onclick: () => { this.sure = true; this.render(); $('ed-yes').focus(); } }, 'Clear this trip'),
      h('p', { className: 'note' }, 'Imagery: NASA Blue Marble. Borders: Natural Earth. Town names: GeoNames, CC BY 4.0.'),
    ].filter(e => e !== null && e !== false) as Node[]);
    panel.scrollTop = top;
    if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
  }

  private stop(s: Stop, on: boolean) {
    const { host } = this, open = s.key === this.open || s.photos.some(p => p.id === this.open), cover = (s.shown.find(x => x.size >= 3) ?? s.shown[0])?.photo ?? s.photos[0] as Photo | undefined;
    const head = h('button', { id: `st-${s.key}`, 'aria-expanded': String(open), onclick: () => {
      this.open = open ? null : s.key; this.limit = PAGE;
      if (!open && on) host.select(null, s);
      this.render();
    } }, cover ? h('img', { src: thumbUrl(cover) || undefined, alt: '' }) : vehicleIcon(s.home ? 'home' : 'place', 40), h('div', {}, h('b', {}, s.name), h('span', {}, s.dates)), h('span', {}, !s.photos.length ? '' : on ? `${s.shown.length} of ${s.photos.length}` : plural(s.photos.length, 'photo')));
    if (!open) return h('div', { className: 'place' }, head);

    const shown = new Map(s.shown.map(x => [x.photo.id, x.size])), sel = s.photos.find(p => p.id === host.selected());
    const name = h('input', { id: 'st-name', type: 'text', value: s.name, maxLength: 60, onchange: () => host.change(e => { this.override(e, s, { name: name.value.trim() || undefined }); }) });
    const set = (keep: boolean) => host.change(e => { if (keep) this.override(e, s, { include: true }); else leaveOut(e, s); });
    return h('div', { className: 'place' }, head, h('div', { className: 'inside' },
      on ? h('label', { htmlFor: 'st-name' }, 'Name', name) : null,
      on && s.photos.length ? h('p', { className: 'note' }, 'Outlined photos are in the animation. Tap one to resize it or take it out, tap a faded one to add it.') : null,
      h('div', { className: 'grid' }, s.photos.slice(0, this.limit).map(p => {
        const size = shown.get(p.id), url = thumbUrl(p);
        return h('button', { id: `ph-${p.id}`, className: 'ph' + (p === sel ? ' sel' : ''), title: p.name, 'aria-pressed': String(size !== undefined), 'aria-label': p.name, onclick: () => {
          if (size === undefined) host.change(e => { e.pick[p.id] = true; });
          host.select(p);
        } }, url ? h('img', { src: url, alt: '', loading: 'lazy' }) : null, size === 1 || size === 3 || size === 4 ? h('i', {}, { 1: 'S', 3: 'L', 4: 'Full' }[size]) : null);
      })),
      s.photos.length > this.limit ? h('button', { onclick: () => { this.limit += PAGE * 2; this.render(); } }, `Show more (${s.photos.length - this.limit} to go)`) : null,
      sel ? h('div', { className: 'chosen' },
        shown.has(sel.id) ? h('div', { className: 'sizes', role: 'group', 'aria-label': 'Size' }, SIZES.map(([n, l]) => h('button', { id: 'sz-' + n, 'aria-pressed': String(shown.get(sel.id) === n), onclick: () => host.change(e => { e.size[sel.id] = n; }) }, l))) : null,
        h('div', { className: 'row' },
          h('button', { id: 'ph-toggle', onclick: () => host.change(e => { e.pick[sel.id] = !shown.has(sel.id); }) }, shown.has(sel.id) ? 'Take out' : 'Put in'),
          h('button', { id: 'ph-details', onclick: () => host.details([sel]) }, 'Change place or date'))) : null,
      h('button', { id: 'st-toggle', onclick: () => set(!on) }, on ? 'Remove this stop' : 'Add as a stop'),
    ));
  }

  /** Overrides hang off one photo, so they follow it if the stops are cut up differently later. */
  private override(e: Edits, s: Stop, o: { name?: string; include?: boolean }) {
    const key = s.photos.find(p => e.stops[p.id])?.id ?? s.key;
    if (o.include !== undefined) for (const p of s.photos) if (e.stops[p.id]) delete e.stops[p.id].include;
    e.stops[key] = { ...e.stops[key], ...o };
  }
}
