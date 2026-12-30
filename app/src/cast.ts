import { h, $ } from './dom';
import { placeField, type Known } from './details';
import { thumbUrl, picture } from './images';
import type { Cast } from './people';
import { TEMPLATE, type Spot } from './family';

import { COLOURS, initials } from './faces';

export function faceEl(p: { name: string; face?: string }, colour: string, size: number) {
  const e = p.face ? h('img', { className: 'face', src: p.face, alt: '' }) : h('span', { className: 'face', 'aria-hidden': 'true' }, initials(p.name));
  e.style.cssText = `width:${size}px;height:${size}px;border-color:${colour};font-size:${Math.round(size * 0.36)}px;background-color:${colour}`;
  return e;
}

export interface CastHost {
  people(): Cast[]; me(): string;
  set(id: string, change: { name?: string; born?: number; face?: string; lead?: boolean }): void;
  remove(id: string): void; bring(): void; close(): void; start(): void;
}
export function sheet() {
  const url = URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/csv' }));
  h('a', { href: url, download: 'family sheet.csv' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Who is on the map, and which of them the camera follows. */
export function drawCast(dialog: HTMLDialogElement, host: CastHost) {
  const all = host.people(), me = host.me(), focus = document.activeElement?.id, top = dialog.scrollTop, leads = all.filter(p => p.lead).length;
  const row = (p: Cast, i: number) => {
    const year = h('input', { id: `ca-born${i}`, type: 'number', min: '1800', max: String(new Date().getFullYear()), placeholder: 'Year', value: p.born === undefined ? '' : String(new Date(p.born).getUTCFullYear()), onchange: () => { const y = +year.value; if (y >= 1800 && y <= new Date().getFullYear()) host.set(p.id, { born: Date.UTC(y, 0, 1) }); } });
    const name = h('input', { id: `ca-name${i}`, type: 'text', value: p.name, placeholder: p.id === me ? 'Your name' : 'Their name', autocomplete: 'off', onchange: () => host.set(p.id, { name: name.value.trim() }) });
    return h('div', { className: 'person' },
      h('button', { id: `ca-face${i}`, className: 'facebtn', title: 'Choose a face', 'aria-label': `Choose a face for ${p.name || 'this person'}`, onclick: () => askFace($('face') as HTMLDialogElement, p, face => host.set(p.id, { face })) }, faceEl(p, COLOURS[i % COLOURS.length], 56), h('span', {}, p.face ? 'Change' : 'Add face')),
      h('div', { className: 'who' }, h('label', { htmlFor: `ca-name${i}` }, p.id === me ? 'You' : 'Name', name), h('label', { htmlFor: `ca-born${i}` }, 'Born', year)),
      h('label', { className: 'tick', htmlFor: `ca-lead${i}` }, h('input', { id: `ca-lead${i}`, type: 'checkbox', checked: p.lead, disabled: p.lead && leads === 1, onchange: (e: Event) => host.set(p.id, { lead: (e.target as HTMLInputElement).checked }) }), p.id === me ? 'The camera follows you' : 'The camera follows them'),
      p.id !== me && h('button', { id: `ca-out${i}`, onclick: () => host.remove(p.id) }, 'Remove'));
  };
  dialog.replaceChildren(h('form', { method: 'dialog', onsubmit: (e: Event) => e.preventDefault() },
    h('h2', { id: 'kin-title' }, 'People'),
    all.length ? h('p', { className: 'note' }, leads > 1 ? 'Each person the camera follows gets a run of their own, oldest first. Everybody else moves around in the background on the same dates.' : 'Tick more than one person and each gets a run of their own, oldest first.') : null,
    ...all.map(row),
    h('fieldset', {}, h('legend', {}, 'Add people'),
      h('p', {}, h('b', {}, 'With photos: '), 'they make their own journey on their own computer, then choose Export, Web page and send you the file.'),
      h('p', {}, h('b', {}, 'Without photos: '), 'send the family sheet to relatives. It opens in Excel, Numbers or Google Sheets, and one sheet can hold the whole family. They save it as CSV and send it back.'),
      h('div', { className: 'row start' }, h('button', { id: 'ca-add', type: 'button', className: 'main', onclick: host.bring }, 'Add their files'), h('button', { id: 'ca-sheet', type: 'button', onclick: sheet }, 'Get the family sheet'))),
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
