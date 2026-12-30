import { dateRange } from './dates';
import { h, plural } from './dom';
import { thumbUrl } from './images';
import { applyAnswer, likelyPlaces, type Answer, type Group } from './missing';
import { countries, countryName, mainTown, placeLabel, search } from './places';
import { isPlaced } from './trip';
import type { Photo } from './types';
import { km } from './geo';

let uid = 0;
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const TIMES: [string, string][] = [['', 'Any time'], ['8', 'Morning'], ['12', 'Midday'], ['15', 'Afternoon'], ['19', 'Evening'], ['22', 'Night']];

/** A place already used elsewhere, offered before anything is typed. */
export interface Known { lat: number; lon: number; label: string }

/** `onYear` lets the year be typed after the town, as in "Paris 1992". */
export function placeField(onPick: () => void, recent: Known[] = [], onYear?: (year: number) => void) {
  let picked: Answer['place'], touched = true;
  const id = 'where' + ++uid;
  const all = countries(), lands = [...new Set(recent.map(r => r.label.split(', ').at(-1)))].flatMap(n => all.filter(c => c.name === n)).slice(0, 8);
  const country = h('select', { id: id + 'c', onchange: () => { input.value = ''; picked = undefined; usual(); onPick(); } }, h('option', { value: '' }, 'Any country'),
    lands.length ? h('optgroup', { label: 'Used before' }, lands.map(c => h('option', { value: c.cc }, c.name))) : null, h('optgroup', { label: 'All' }, all.map(c => h('option', { value: c.cc }, c.name))));
  const input = h('input', { id, type: 'text', autocomplete: 'off', placeholder: onYear ? 'Town or suburb, and the year if you like' : 'Start typing a town or suburb', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': id + 'l', 'aria-autocomplete': 'list' });
  const list = h('ul', { id: id + 'l', className: 'list', role: 'listbox', hidden: true });
  let hits: Known[] = [], at = -1;
  // A country alone is a fair answer: use its biggest town, under the country's name.
  const usual = () => { const t = country.value && mainTown(country.value); if (t) picked = { lat: t.lat, lon: t.lon, label: countryName(t.cc) }; touched = true; };
  const show = (open: boolean) => { list.hidden = !open; input.setAttribute('aria-expanded', String(open)); };
  const mark = () => { [...list.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === at))); if (at >= 0) { input.setAttribute('aria-activedescendant', `${id}o${at}`); list.children[at].scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant'); };
  const choose = (p: Known) => { picked = { lat: p.lat, lon: p.lon, label: p.label }; touched = true; input.value = picked.label; show(false); onPick(); };
  const fill = (none: string) => {
    list.replaceChildren(...(hits.length ? hits.map((p, i) => h('li', { id: `${id}o${i}`, role: 'option', onpointerdown: (e: Event) => { e.preventDefault(); choose(p); } }, p.label)) : [h('li', {}, none)]));
    show(hits.length > 0 || !!input.value.trim()); mark();
  };
  // Nothing typed yet: offer the places already used.
  const offer = () => { if (!input.value.trim() && recent.length > 8) { hits = recent; at = -1; fill(''); } };
  input.addEventListener('focus', offer); input.addEventListener('click', offer);
  input.addEventListener('input', () => {
    picked = undefined; touched = true; if (!input.value.trim()) usual();
    const y = onYear && input.value.match(/^(.*\p{L}.*?)[\s,]+((?:19|20)\d\d)\s*$/u), typed = (y ? y[1] : input.value).trim();
    if (y) onYear!(+y[2]);
    if (!input.value.trim()) { show(false); offer(); onPick(); return; }
    const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), used = recent.filter(r => plain(r.label).startsWith(plain(typed)));
    hits = [...used, ...search(typed, country.value, 7, recent).map(p => ({ lat: p.lat, lon: p.lon, label: placeLabel(p) })).filter(p => !used.some(u => u.label === p.label || km(u, p) < 3))].slice(0, 8); at = hits.length ? 0 : -1;
    fill('No town by that name. Try a bigger one nearby.'); onPick();
  });
  input.addEventListener('keydown', e => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % Math.max(1, hits.length); mark(); }
    else if (e.key === 'Enter' && hits[at]) { e.preventDefault(); choose(hits[at]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); show(false); }
  });
  input.addEventListener('blur', () => { show(false); if (!picked && hits[at] && input.value.trim()) choose(hits[at]); });
  // The ones used before are a tap away, with nothing to open or type.
  const quick = recent.length ? h('div', { className: 'chips', role: 'group', 'aria-label': 'Places used before' }, recent.slice(0, 8).map(r => h('button', { type: 'button', onclick: () => choose(r) }, r.label.split(', ')[0]))) : null;
  return {
    el: h('div', { className: 'where' }, quick, h('div', { className: 'two' }, h('label', { htmlFor: id + 'c' }, 'Country', country), h('div', { className: 'combo' }, h('label', { htmlFor: id }, 'Town or city', input), list))),
    input,
    get: () => (touched ? picked : undefined),
    set: (p: Answer['place'], touch = true) => { picked = p; touched = touch; input.value = p?.label ?? ''; country.value = ''; show(false); onPick(); },
  };
}

function dateField(onPick: () => void) {
  const id = 'when' + ++uid, now = new Date().getFullYear();
  let touched = false;
  const change = () => { touched = true; sync(); onPick(); };
  const sel = (n: string, opts: [string, string][]) => h('select', { id: id + n, onchange: change }, opts.map(([v, t]) => h('option', { value: v }, t)));
  const year = sel('y', [['', 'Year'], ...Array.from({ length: now - 1949 }, (_, i): [string, string] => [String(now - i), String(now - i)])]);
  const month = sel('m', [['', 'Not sure'], ...MONTHS.map((m, i): [string, string] => [String(i + 1), m])]);
  const day = sel('d', [['', 'Not sure'], ...Array.from({ length: 31 }, (_, i): [string, string] => [String(i + 1), String(i + 1)])]);
  const time = sel('t', TIMES);
  const sync = () => {
    month.disabled = !year.value; if (month.disabled) month.value = '';
    day.disabled = !month.value; if (day.disabled) day.value = '';
    time.disabled = !day.value; if (time.disabled) time.value = '';
    const n = month.value ? new Date(Date.UTC(+year.value, +month.value, 0)).getUTCDate() : 31;
    [...day.options].forEach(o => { o.hidden = +o.value > n; });
    if (+day.value > n) day.value = '';
  };
  sync();
  const l = (t: string, s: HTMLElement) => h('label', {}, t, s);
  return {
    el: h('div', { className: 'four' }, l('Year', year), l('Month', month), l('Day', day), l('Time of day', time)),
    get: (): Answer['date'] => (touched && year.value ? { year: +year.value, month: +month.value || undefined, day: +day.value || undefined, hour: time.value ? +time.value : undefined } : undefined),
    set: (wall: number, touch: boolean) => { const d = new Date(wall); year.value = String(d.getUTCFullYear()); sync(); month.value = String(d.getUTCMonth() + 1); sync(); day.value = String(d.getUTCDate()); sync(); touched = touch; onPick(); },
  };
}

export interface Ask { recent?: Known[]; /** Name of the place already known, if any. */ here: string; group: Group; all: Photo[]; title: string; intro?: string; skip: string; onSave: (undo: () => void) => void; onSkip: () => void; onClose: () => void }

/** One batch of photos, two questions: where, and when. */
export function askDetails(dialog: HTMLDialogElement, ask: Ask) {
  const { group } = ask, chosen = new Set(group.photos);
  const label = (p: Photo) => p.placeName ?? '';
  const save = h('button', { type: 'submit', className: 'main' });
  const refresh = () => {
    const place = where.get(), date = when.get(), one = group.photos.length === 1;
    save.disabled = !chosen.size || (!place && !date);
    save.textContent = one ? 'Save' : chosen.size === group.photos.length ? `Save for all ${chosen.size}` : `Save for ${plural(chosen.size, 'photo')}`;
  };
  const where = placeField(() => refresh(), ask.recent), when = dateField(() => refresh());
  const first = group.photos[0];

  const places = group.place ? likelyPlaces(group.photos, ask.all, label) : [];
  const dates: { label: string; wall: number }[] = [];
  if (group.time) {
    const same = first.lat !== null ? ask.all.filter(p => isPlaced(p) && p.precision !== 'year' && km(p, first as any) < 30).sort((a, b) => a.t! - b.t!) : [];
    if (same.length) dates.push({ label: `${dateRange(same[0].wall!, same[0].wall!)}, same as your other photos there`, wall: same[0].wall! });
    const m = first.modified - new Date(first.modified).getTimezoneOffset() * 60_000;
    if (first.modified && Date.now() - first.modified > 36 * 3600_000) dates.push({ label: `${dateRange(m, m)}, from the file itself`, wall: m });
  }
  const strip = group.photos.length > 1 && h('div', { className: 'strip', role: 'group', 'aria-label': 'Photos in this batch' }, group.photos.map(p => {
    const b = h('button', { type: 'button', className: 'ph', title: p.name, 'aria-pressed': 'true', onclick: () => { if (chosen.has(p)) chosen.delete(p); else chosen.add(p); b.setAttribute('aria-pressed', String(chosen.has(p))); refresh(); } }, h('img', { src: thumbUrl(p), alt: p.name, loading: 'lazy' }));
    return b;
  }));
  const only = group.photos.length === 1 && h('div', { className: 'strip' }, h('div', { className: 'ph', 'aria-pressed': 'true' }, h('img', { src: thumbUrl(first), alt: first.name })));

  const form = h('form', { method: 'dialog', onsubmit: (e: Event) => {
    e.preventDefault();
    const list = [...chosen], before = list.map(p => ({ ...p })), a = { place: where.get(), date: when.get() };
    if (!list.length || (!a.place && !a.date)) return;
    applyAnswer(list, a);
    ask.onSave(() => list.forEach((p, i) => { const { t, wall, precision, timeSource, lat, lon, placeSource, placeName } = before[i]; Object.assign(p, { t, wall, precision, timeSource, lat, lon, placeSource, placeName }); }));
  } },
    h('h2', { id: 'fix-title' }, ask.title),
    ask.intro && h('p', { className: 'note' }, ask.intro),
    strip || only,
    strip && h('p', { className: 'note' }, 'Not all from the same place? Tap photos to leave them out, and you will be asked about those next.'),
    h('fieldset', {}, h('legend', {}, 'Where?'),
      places.length > 0 && h('div', { className: 'chips' }, places.map(s => h('button', { type: 'button', onclick: () => where.set({ lat: s.photo.lat!, lon: s.photo.lon!, label: s.label }) }, s.label))), where.el),
    h('fieldset', {}, h('legend', {}, 'When?'),
      dates.length > 0 && h('div', { className: 'chips' }, dates.map(d => h('button', { type: 'button', onclick: () => when.set(d.wall, true) }, d.label))),
      when.el, h('p', { className: 'note' }, 'A rough answer is fine. The year alone will do.')),
    h('div', { className: 'end' }, h('button', { type: 'button', className: 'left', onclick: ask.onClose }, 'Close'), h('button', { type: 'button', onclick: ask.onSkip }, ask.skip), save),
  );
  if (first.wall !== null) when.set(first.wall, false);
  if (first.lat !== null && ask.here) where.set({ lat: first.lat, lon: first.lon!, label: ask.here }, false);
  refresh();
  dialog.replaceChildren(form);
  dialog.oncancel = e => { e.preventDefault(); ask.onClose(); };
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
