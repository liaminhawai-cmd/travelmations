import { h, $ } from './dom';
import { placeField, type Known } from './details';
import { thumbUrl, picture } from './images';
import type { Clash, Said } from './merge';
import type { Cast } from './people';
import { WATCH, type Watch } from './together';
import { TEMPLATE, type Spot } from './family';

import { coloursOf, initials } from './faces';

export function faceEl(p: { name: string; face?: string }, colour: string, size: number) {
  const e = p.face ? h('img', { className: 'face', src: p.face, alt: '' }) : h('span', { className: 'face', 'aria-hidden': 'true' }, initials(p.name));
  e.style.cssText = `width:${size}px;height:${size}px;border-color:${colour};font-size:${Math.round(size * 0.36)}px;background-color:${colour}`;
  return e;
}

type Change = { name?: string; born?: number; died?: number; face?: string; colour?: string; lead?: boolean };
export interface CastHost {
  people(): Cast[]; on(): string; colour(p: Cast): string;
  set(id: string, change: Change): void; edit(id: string): void; create(name: string): void;
  watch(): Watch; setWatch(w: Watch): void;
  remove(id: string): void; bring(): void; close(): void; start(): void;
}
export function sheet() {
  const url = URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/csv' }));
  h('a', { href: url, download: 'family sheet.csv' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Who is on the map, and which of them the camera follows. */
export function drawCast(dialog: HTMLDialogElement, host: CastHost) {
  const all = host.people(), focus = document.activeElement?.id, top = dialog.scrollTop, latest = new Date().getFullYear();
  const row = (p: Cast, i: number) => {
    const year = (id: string, label: string, t: number | undefined, put: (t?: number) => void) => {
      const box = h('input', { id, type: 'number', min: '1800', max: String(latest), placeholder: 'Year', value: t === undefined ? '' : String(new Date(t).getUTCFullYear()), onchange: () => { if (!box.value) put(); else if (+box.value >= 1800 && +box.value <= latest) put(+box.value); } });
      return h('label', { htmlFor: id }, label, box);
    };
    const name = h('input', { id: `ca-name${i}`, type: 'text', value: p.name, placeholder: 'Their name', autocomplete: 'off', onchange: () => host.set(p.id, { name: name.value.trim() || undefined }) });
    return h('div', { className: 'person' },
      h('button', { id: `ca-face${i}`, className: 'facebtn', title: 'Choose a face', 'aria-label': `Choose a face for ${p.name || 'this person'}`, onclick: () => askFace($('face') as HTMLDialogElement, p, face => host.set(p.id, { face })) }, faceEl(p, host.colour(p), 56), h('span', {}, p.face ? 'Change' : 'Add face')),
      h('div', { className: 'who' }, h('label', { htmlFor: `ca-name${i}` }, 'Name', name), year(`ca-born${i}`, 'Born', p.born, y => host.set(p.id, { born: y === undefined ? undefined : Date.UTC(y, 0, 1) })), year(`ca-died${i}`, 'Died', p.died, y => host.set(p.id, { died: y === undefined ? undefined : Date.UTC(y, 11, 31) })),
        h('label', { htmlFor: `ca-dye${i}` }, 'Colour', h('input', { id: `ca-dye${i}`, type: 'color', value: host.colour(p), onchange: (e: Event) => host.set(p.id, { colour: (e.target as HTMLInputElement).value }) }))),
      h('div', { className: 'does' },
        h('label', { className: 'tick', htmlFor: `ca-lead${i}` }, h('input', { id: `ca-lead${i}`, type: 'checkbox', checked: p.lead, onchange: (e: Event) => host.set(p.id, { lead: (e.target as HTMLInputElement).checked }) }), 'Gets a turn on camera'),
        h('button', { id: `ca-edit${i}`, onclick: () => host.edit(p.id) }, 'Edit their journey'),
        all.length > 1 && h('button', { id: `ca-out${i}`, onclick: () => host.remove(p.id) }, 'Remove')));
  };
  const fresh = h('input', { id: 'ca-new', type: 'text', placeholder: 'Name', autocomplete: 'off', onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); make(); } } }), make = () => { if (fresh.value.trim()) host.create(fresh.value.trim()); else fresh.focus(); };
  dialog.replaceChildren(h('form', { method: 'dialog', onsubmit: (e: Event) => e.preventDefault() },
    h('h2', { id: 'kin-title' }, 'People'),
    all.length > 1 && h('fieldset', { className: 'watching' }, h('legend', {}, 'The camera'), (Object.keys(WATCH) as Watch[]).map(w => h('label', { htmlFor: 'ca-watch-' + w }, h('input', { type: 'radio', name: 'ca-watch', id: 'ca-watch-' + w, checked: host.watch() === w, onchange: () => host.setWatch(w) }), h('span', {}, h('b', {}, WATCH[w][0]), WATCH[w][1])))),
    ...all.map(row),
    h('fieldset', {}, h('legend', {}, 'Add people'),
      h('p', {}, h('b', {}, 'From their file: '), 'Export, Web page makes a file with everybody in it. Anyone can add that here, change or add to any of it, and send theirs back. Changes from both copies are kept, and all the photos. If the same thing was changed in both, you are asked which is right.'),
      h('p', {}, h('b', {}, 'From a spreadsheet: '), 'send the family sheet to relatives. It opens in Excel, Numbers or Google Sheets, and one sheet can hold the whole family. They save it as CSV and send it back.'),
      h('div', { className: 'row start' }, h('button', { id: 'ca-add', type: 'button', className: 'main', onclick: host.bring }, 'Add their files'), h('button', { id: 'ca-sheet', type: 'button', onclick: sheet }, 'Get the family sheet')),
      h('p', {}, h('b', {}, 'By hand: '), 'type a name, then their homes and trips.'), h('div', { className: 'row start' }, fresh, h('button', { id: 'ca-make', type: 'button', onclick: make }, 'Add them'))),
    h('div', { className: 'end' }, h('button', { id: 'ca-done', type: 'button', className: all.length ? 'left' : '', onclick: host.close }, 'Close'), all.length > 0 && h('button', { id: 'ca-play', type: 'button', className: 'main', onclick: host.start }, 'Play from the start'))));
  dialog.oncancel = e => { e.preventDefault(); host.close(); };
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = top;
  if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
}

const SIDE = 192, VIEW = 280;
/** Pick a picture, then slide and zoom it inside a circle. */
export function askFace(dialog: HTMLDialogElement, p: Cast, done: (face: string) => void) {
  let bmp: ImageBitmap | null = null, zoom = 1, cx = 0, cy = 0;
  const canvas = h('canvas', { id: 'fa-crop', width: VIEW * 2, height: VIEW * 2, tabIndex: 0, 'aria-label': 'Drag to move the picture. Arrow keys work too.' }), problem = h('p', { className: 'problem', role: 'alert' });
  const slide = h('input', { id: 'fa-zoom', type: 'range', min: '0', max: '100', value: '0', oninput: () => { zoom = 8 ** (+slide.value / 100); paint(); } });
  const save = h('button', { id: 'fa-save', type: 'button', className: 'main', disabled: true, onclick: () => {
    const c = h('canvas', { width: SIDE, height: SIDE });
    put(c.getContext('2d')!, SIDE); done(c.toDataURL('image/jpeg', 0.85)); shut();
  } }, 'Use this face');
  const fit = () => VIEW / Math.min(bmp!.width, bmp!.height) * zoom;
  const put = (x: CanvasRenderingContext2D, side: number) => {
    const k = fit(), half = VIEW / 2 / k;
    cx = Math.max(half, Math.min(bmp!.width - half, cx)); cy = Math.max(half, Math.min(bmp!.height - half, cy));
    x.imageSmoothingQuality = 'high'; x.drawImage(bmp!, cx - half, cy - half, half * 2, half * 2, 0, 0, side, side);
  };
  const paint = () => {
    const x = canvas.getContext('2d')!, S = VIEW * 2;
    if (!bmp) return;
    put(x, S);
    x.fillStyle = 'rgba(8,24,50,.55)'; x.beginPath(); x.rect(0, 0, S, S); x.arc(S / 2, S / 2, S / 2 - 4, 0, 7, true); x.fill();
    x.strokeStyle = '#fff'; x.lineWidth = 5; x.beginPath(); x.arc(S / 2, S / 2, S / 2 - 4, 0, 7); x.stroke();
  };
  const open = async (b: Blob, name = '') => {
    problem.textContent = '';
    try { const next = await picture(b, name); bmp?.close(); bmp = next; } catch { problem.textContent = 'That picture could not be opened.'; return; }
    // Faces are more often above the middle than below it.
    zoom = 1; slide.value = '0'; cx = bmp.width / 2; cy = bmp.height * (bmp.height > bmp.width ? 0.38 : 0.5);
    crop.hidden = false; save.disabled = false; paint(); canvas.scrollIntoView({ block: 'nearest' });
  };
  const touches = new Map<number, { x: number; y: number }>();
  const nudge = (dx: number, dy: number) => { if (!bmp) return; const k = fit() * (canvas.clientWidth / VIEW); cx -= dx / k; cy -= dy / k; paint(); };
  const scale = (by: number) => { if (!bmp) return; zoom = Math.max(1, Math.min(8, zoom * by)); slide.value = String((Math.log(zoom) / Math.log(8)) * 100); paint(); };
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
  canvas.addEventListener('pointermove', e => {
    const was = touches.get(e.pointerId), now = { x: e.clientX, y: e.clientY };
    if (!was) return;
    const other = [...touches].find(([id]) => id !== e.pointerId)?.[1];
    if (other) scale(Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, Math.hypot(was.x - other.x, was.y - other.y))); else nudge(now.x - was.x, now.y - was.y);
    touches.set(e.pointerId, now);
  });
  for (const t of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(t, e => touches.delete(e.pointerId));
  canvas.addEventListener('wheel', e => { e.preventDefault(); scale(Math.exp(-e.deltaY * 0.002)); }, { passive: false });
  canvas.addEventListener('keydown', e => { const d = ({ ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] } as Record<string, number[]>)[e.key]; if (d) { e.preventDefault(); nudge(d[0], d[1]); } });
  const crop = h('div', { className: 'crop', hidden: true }, canvas, h('label', { htmlFor: 'fa-zoom' }, 'Zoom', slide));
  const file = h('input', { id: 'fa-file', type: 'file', accept: 'image/*,.heic,.heif', hidden: true, onchange: () => { const f = file.files?.[0]; if (f) open(f, f.name); file.value = ''; } });
  const album = p.stops.flatMap(s => s.shown.map(x => x.photo)).filter(x => x.view).slice(0, 60);
  const shut = () => { bmp?.close(); bmp = null; dialog.close(); dialog.replaceChildren(); };
  dialog.replaceChildren(h('form', { method: 'dialog', onsubmit: (e: Event) => e.preventDefault() },
    h('h2', { id: 'face-title' }, p.name ? `A face for ${p.name}` : 'Choose a face'), crop, problem,
    h('div', { className: 'row start' }, h('button', { id: 'fa-pick', type: 'button', onclick: () => file.click() }, 'Choose a picture'), file),
    album.length > 0 && h('p', { className: 'note' }, 'Or use one from the journey:'),
    album.length > 0 && h('div', { className: 'strip' }, album.map(x => h('button', { type: 'button', className: 'ph on', 'aria-label': 'Use this photo', onclick: () => open(x.view!) }, h('img', { src: thumbUrl(x), alt: '', loading: 'lazy' })))),
    h('div', { className: 'end' }, h('button', { type: 'button', className: 'left', onclick: shut }, 'Cancel'), save)));
  dialog.oncancel = e => { e.preventDefault(); shut(); };
  dialog.showModal();
}

/** Places in a sheet that could be more than one town, or none. Resolves with what was settled, or null if it was called off. */
export function askPlaces(dialog: HTMLDialogElement, list: { text: string; guess?: Spot; who: string }[], recent: Known[]): Promise<Map<string, Spot | undefined> | null> {
  return new Promise(ok => {
    const fields = list.map(l => { const f = placeField(() => {}, recent.slice(0, 6)); if (l.guess) f.set(l.guess); return { ...l, f }; });
    const finish = (r: Map<string, Spot | undefined> | null) => { dialog.close(); ok(r); };
    dialog.replaceChildren(h('form', { method: 'dialog', onsubmit: (e: Event) => { e.preventDefault(); finish(new Map(fields.map(x => [x.text, x.f.get()]))); } },
      h('h2', { id: 'fix-title' }, `Check ${list.length === 1 ? 'this place' : `these ${list.length} places`}`),
      h('p', { className: 'note' }, 'These could be more than one town, or did not match any. The best guess is filled in. Anything left empty is skipped.'),
      ...fields.map(x => h('fieldset', {}, h('legend', {}, `“${x.text}”`), h('p', { className: 'note' }, x.who), x.f.el)),
      h('div', { className: 'end' }, h('button', { type: 'button', className: 'left', onclick: () => finish(null) }, 'Cancel'), h('button', { type: 'submit', id: 'pl-save', className: 'main' }, 'Looks right'))));
    dialog.oncancel = e => { e.preventDefault(); finish(null); };
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  });
}

/** Whose photos these are. Resolves with an id, an empty string for somebody new, or null if it was called off. */
export function askWho(dialog: HTMLDialogElement, all: Cast[], on: string, title = 'Whose photos are these?', other = 'Somebody new', note = ''): Promise<string | null> {
  return new Promise(ok => {
    const done = (x: string | null) => { dialog.close(); ok(x); }, sorted = [...all].sort((a, b) => +(b.id === on) - +(a.id === on));
    dialog.replaceChildren(h('form', { method: 'dialog', onsubmit: (e: Event) => e.preventDefault() }, h('h2', { id: 'fix-title' }, title), note && h('p', { className: 'note' }, note),
      h('div', { className: 'whose' }, sorted.map(p => h('button', { type: 'button', onclick: () => done(p.id) }, faceEl(p, coloursOf(all)[all.indexOf(p)], 56), p.name || 'No name yet'))),
      h('div', { className: 'end' }, h('button', { type: 'button', className: 'left', onclick: () => done(null) }, 'Cancel'), h('button', { type: 'button', onclick: () => done('') }, other))));
    dialog.oncancel = e => { e.preventDefault(); done(null); };
    dialog.showModal();
  });
}
/** Two people by the same name, made separately. */
export function askSame(dialog: HTMLDialogElement, here: Cast, got: Cast): Promise<boolean> {
  return new Promise(ok => {
    const done = (x: boolean) => { dialog.close(); ok(x); }, n = (p: Cast) => p.stops.reduce((n, s) => n + s.shown.length, 0), about = (p: Cast) => `${p.stops.length} places, ${n(p)} photos`;
    dialog.replaceChildren(h('form', { method: 'dialog', onsubmit: (e: Event) => e.preventDefault() }, h('h2', { id: 'fix-title' }, `Is this the same ${got.name}?`),
      h('p', {}, `There is a ${here.name} here already, with ${about(here)}. The one in the file has ${about(got)}.`), h('p', { className: 'note' }, 'If they are the same, the trips and photos from both are put together, and you are asked about anything that does not agree.'),
      h('div', { className: 'end' }, h('button', { type: 'button', className: 'left', onclick: () => done(false) }, 'Someone else'), h('button', { type: 'button', id: 'same-yes', className: 'main', onclick: () => done(true) }, 'The same person'))));
    dialog.oncancel = e => { e.preventDefault(); done(false); };
    dialog.showModal();
  });
}

/** Everything both copies changed, each to be settled by hand or all at once. Null means leave it all as it was. */
export function askClashes(dialog: HTMLDialogElement, all: { id: string; name: string; clashes: Clash[] }[]): Promise<Map<string, Said> | null> {
  return new Promise(ok => {
    const said = new Map(all.map(p => [p.id, new Map() as Said])), total = all.reduce((n, p) => n + p.clashes.length, 0), done = (x: Map<string, Said> | null) => { dialog.close(); ok(x); };
    const go = h('button', { type: 'button', id: 'cl-go', className: 'main', onclick: () => done(said) }), left = () => { const n = total - [...said.values()].reduce((n, m) => n + m.size, 0); go.disabled = n > 0; go.textContent = n ? `${n} left to choose` : 'Put them together'; };
    const every = (theirs: boolean) => { for (const p of all) for (const c of p.clashes) said.get(p.id)!.set(c.key, theirs); dialog.querySelectorAll<HTMLInputElement>('input[type=radio]').forEach(r => { r.checked = (r.value === 'file') === theirs; }); left(); };
    let n = 0;
    const row = (id: string, c: Clash) => {
      const i = n++, side = (theirs: boolean) => h('label', { htmlFor: `cl-${i}${theirs ? 'b' : 'a'}` }, h('input', { type: 'radio', id: `cl-${i}${theirs ? 'b' : 'a'}`, name: 'cl-' + i, value: theirs ? 'file' : 'here', onchange: () => { said.get(id)!.set(c.key, theirs); left(); } }),
        h('span', {}, h('b', {}, theirs ? 'In the file' : 'Here now'), c.faces?.[+theirs] ? h('img', { className: 'face', src: c.faces[+theirs]!, alt: '', width: 48, height: 48 }) : theirs ? c.theirs : c.mine));
      return h('div', { className: 'clash', role: 'radiogroup', 'aria-label': c.what }, h('div', { className: 'what' }, c.what), side(false), side(true));
    };
    dialog.replaceChildren(h('form', { method: 'dialog', onsubmit: (e: Event) => e.preventDefault() }, h('h2', { id: 'fix-title' }, 'Changed in both copies'),
      h('p', {}, `${total === 1 ? 'One detail was' : `${total} details were`} changed here and in the file, in different ways. Choose which to keep. Everything else goes together by itself, and all photos from both are kept.`),
      h('div', { className: 'row start' }, h('button', { type: 'button', id: 'cl-file', onclick: () => every(true) }, 'Use the file for all'), h('button', { type: 'button', id: 'cl-here', onclick: () => every(false) }, 'Keep what is here for all')),
      ...all.flatMap(p => [h('h3', {}, p.name || 'Someone without a name'), ...p.clashes.map(c => row(p.id, c))]),
      h('div', { className: 'end' }, h('button', { type: 'button', id: 'cl-no', className: 'left', onclick: () => done(null) }, 'Cancel, change nothing'), go)));
    left();
    dialog.oncancel = e => { e.preventDefault(); done(null); };
    dialog.showModal(); dialog.scrollTop = 0;
  });
}
