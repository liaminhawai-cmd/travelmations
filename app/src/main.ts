import '@fontsource-variable/overpass';
import './style.css';
import { $, h, plural } from './dom';
import { askDetails } from './details';
import { Editor, SIZES } from './editor';
import { fromDrop, fromInput, readPhotos, type Found } from './importer';
import { LANES, LITE_ABOVE, each, forgetUrls, process, thumbUrl, upgrade } from './images';
import { askExport } from './exporter';
import { groupMissing, type Group } from './missing';
import { loadPlaces, nameFor } from './places';
import { Player } from './player';
import { hasLife, known } from './life';
import { drawRoute } from './route';
import { plot } from './plot';
import { askName, isName } from './unlock';
import { loadWorld } from './geography';
import { MODES, vehicleIcon } from './transport';
import { PLACES, samplePhotos } from './sample';
import { buildTimeline, findPhoto, segAt, settled, type Music, type Timeline } from './timeline';
import { borrowPlaces, buildTrip, showCount, type Trip } from './trip';
import { AUDIO, DEFAULT_SYNC, drawMusic, planOf, readSong, scoreOf, type Song } from './music';
import { NORMAL, drawTune, type Tune } from './tune';
import { Soundtrack } from './soundtrack';
import * as store from './store';
import type { Edits, Photo, Size, Stop } from './types';

const fresh = (): Edits => ({ pick: {}, size: {}, stops: {} });
let photos: Photo[] = [], edits = fresh(), trip: Trip = buildTrip([], edits);
let isSample = false, busy = false, lap = 0, skipped = new Set<string>();
const undos: (() => void)[] = [];
const player = new Player($('view') as HTMLCanvasElement);
const sound = (player.sound = new Soundtrack());
let songs: Song[] = [], listening = '';
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- views ----------
type View = 'home' | 'work' | 'play';
function view(v: View) {
  document.body.dataset.view = v;
  $('work').hidden = v !== 'work';
  if (v !== 'play') { editing(false); music(false); feel(false); }
  $('leave').textContent = isSample ? 'Leave the sample' : 'Home';
  // Resizing photos needs the processor more than the backdrop does.
  if (v === 'work') player.pause();
  measure();
  if (v === 'home') landing();
}
const measure = () => { player.bottom = document.body.dataset.view === 'play' && !document.body.classList.contains('quiet') ? $('bar').offsetHeight : 0; player.draw(); };
new ResizeObserver(measure).observe($('bar'));

/** What was kept from last time: photos, or a timeline typed in without any. */
async function saved() { if (!isSample && something()) return { n: photos.length }; const [n, e] = await Promise.all([store.countSaved(), store.savedEdits()]); return n || hasLife(e) ? { n } : null; }
const something = () => photos.length > 0 || hasLife(edits);

function landing() {
  const stops = [...PLACES, PLACES[0]].map((p, i) => ({ ...p, key: 'l' + i, name: '', country: '', dates: '', shown: [], photos: [], density: 0 }) as unknown as Stop);
  player.mode = 'landing';
  player.time = 0;
  player.set(stops, { segs: [{ kind: 'intro', t0: 0, dur: 63 }], dur: 63, beats: [], sync: 0 }, '');
  player.time = 13;
  if (calm) player.pause(); else player.play();
  saved().then(s => { $('resume').hidden = !s; $('resume').textContent = s?.n ? `Carry on with your trip (${plural(s.n, 'photo')})` : 'Carry on with your timeline'; });
}

let toastTimer = 0;
function toast(text: string, ms = 6000) {
  $('toast').textContent = text; $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { $('toast').hidden = true; }, ms);
}
function progress(text: string, k: number) { $('work-text').textContent = text; ($('work-bar') as HTMLProgressElement).value = k; }

// ---------- trip ----------
const openMissing = () => groupMissing(photos).filter(g => !g.photos.every(p => skipped.has(p.id)));
const missingCount = () => photos.filter(p => p.lat === null || p.t === null).length;

/** The music, as the timeline wants it. */
const cut = (offset = sound.offset): Music | undefined => (songs.length ? { score: scoreOf(songs, edits.playout), sync: edits.sync ?? DEFAULT_SYNC, speed: edits.speed ?? 1, offset } : undefined);
/** After the pace changes, the moment that shows what was showing. */
function samePlace(a: Timeline, b: Timeline, t: number) {
  const s = segAt(a, t), flat = (x: Timeline) => x.segs.filter(o => o.kind !== 'unfold'), from = flat(a), to = flat(b)[s.kind === 'unfold' ? from.findLastIndex(o => o.t0 < s.t0) : from.indexOf(s)];
  return from.length === flat(b).length && s && to ? to.t0 + Math.min(1, (t - s.t0) / s.dur) * to.dur : Math.min(t, b.dur);
}

/**
 * The trip timed again from wherever it has got to. A song that is playing carries on untouched: what changes
 * is which beats things land on. Returns the new timing and where in it to be.
 */
function refit(to: (old: Timeline, tl: Timeline) => number, reached = sound.offset + player.time / player.speed): { tl: Timeline; at: number } {
  const old = player.tl, speed = edits.speed ?? 1, make = () => { const tl = buildTimeline(trip.stops, cut(), edits); return { tl, at: to(old, tl) }; };
  if (!songs.length || !old.dur || player.mode !== 'trip' || player.time < 0.05) return make();
  // Going round for ever, any lap will do. Otherwise the start of the trip may fall before the song's.
  const due = sound.at(reached) ?? reached, heard = sound.reached, live = heard !== null && (sound.easing || Math.abs(heard - due) < 0.4), pos = live ? heard : due;
  let best = { ...make(), offset: sound.offset }, miss = Infinity;
  for (let i = 0, offset = sound.offset; i < 7 && miss > 0.02; i++) {
    sound.offset = offset;
    const m = make(), off = pos - (offset + m.at / speed);
    if (Math.abs(off) < miss) { miss = Math.abs(off); best = { ...m, offset }; }
    offset += off;
  }
  sound.offset = best.offset; sound.easing = live;
  return best;
}
let routing: Promise<void> | null = null;
function rebuild() {
  const seg = player.mode === 'trip' && player.tl.dur ? segAt(player.tl, player.time) : null;
  const anchor = player.selected ?? (seg?.kind === 'stop' ? seg.spreads.find(s => player.time < s.t0 + s.dur)?.items[0]?.photo.id : undefined);
  const wasPlaying = player.playing;
  trip = buildTrip(photos, edits, lap);
  player.plain = !!edits.plain; $('simple').setAttribute('aria-pressed', String(!!edits.plain)); $('unfold').setAttribute('aria-pressed', String(!!edits.unfold));
  sound.arrange(planOf(songs, edits.playout)); sound.volume = edits.volume ?? 0.8; drawTune($('tune'), tuning);
  sharpen();
  const now = trip;
  routing = plot(trip.stops);
  routing?.then(() => { if (trip !== now) return; routing = null; player.reroute(); if (($('route') as HTMLDialogElement).open) showRoute(true); });
  const old = player.tl, from = player.time;
  const { tl, at } = refit((old, tl) => { const t = anchor ? findPhoto(tl, anchor) : null; return t !== null && !wasPlaying ? t : seg && old.dur ? samePlace(old, tl, from) : from; });
  player.mode = 'trip'; player.speed = edits.speed ?? 1;
  player.set(trip.stops, tl, trip.title);
  const t = anchor ? findPhoto(tl, anchor) : null;
  if (seg && old.dur) player.time = at;
  if (anchor && player.selected && t === null) player.selected = null;
  drawTrack(); editor.render(); tick(); tools();
  const n = missingCount();
  $('missing').hidden = !n;
  $('missing').textContent = `${plural(n, 'photo')} to place`;
}

/** Photos chosen from the thousands that only got a small copy are redone properly, if the original is still open. */
function sharpen() {
  const soft = trip.stops.flatMap(s => s.shown).map(s => s.photo).filter(p => p.lite && p.file);
  if (soft.length) each(soft, 2, async p => { if (await upgrade(p)) { player.refresh(p.id); if (!isSample) await store.savePhotos([p]); } });
}

function remember(undo: () => void) { undos.push(undo); if (undos.length > 100) undos.shift(); }
function change(edit: (e: Edits) => void) {
  const before = JSON.stringify(edits);
  edit(edits);
  if (JSON.stringify(edits) === before) return;
  remember(() => { edits = JSON.parse(before); });
  save(); rebuild();
}
let saveTimer = 0;
function save() { if (isSample) return; clearTimeout(saveTimer); saveTimer = window.setTimeout(() => store.saveEdits(edits), 300); }

function reset() {
  player.pause(); player.forget(); forgetUrls();
  photos = []; edits = fresh(); undos.length = 0; skipped = new Set(); isSample = false; editor.open = null; lap = 0;
}

// ---------- import ----------
async function add(found: Found[]) {
  if (busy) return toast('Still reading the last lot. Try again in a moment.');
  if (!found.length) return toast('Nothing in there to read.');
  busy = true;
  if (isSample) reset();
  const had = something();
  player.pause(); player.selected = null;
  try {
    if (!had && await saved()) ({ photos, edits } = await restore());
    view('work'); progress('Reading dates and places', 0);
    const [got] = await Promise.all([
      readPhotos(found, new Set(photos.map(p => p.id)), (n, all) => progress(`Reading dates and places: ${n} of ${all}`, (n / all) * 0.3)),
      loadPlaces(), loadWorld(),
    ]);
    // Dropping the same folder again gives small copies their originals back.
    const again = new Map(photos.filter(p => p.lite && !p.file).map(p => [p.id, p]));
    if (again.size) for (const { file } of found) { const p = again.get(`${file.name}-${file.size}`); if (p) p.file = file; }
    if (!got.photos.length) {
      toast(got.repeats ? 'Those photos are already in the trip.' : got.movies || got.raw ? 'Only photos can be used for now, not videos or raw camera files.' : 'No photos in there.');
      view(something() ? 'play' : 'home');
      if (something()) rebuild();
      return;
    }
    photos = [...photos, ...got.photos];
    borrowPlaces(photos);

    // Resize the likely picks first, so the trip can start before a thousand photos are done.
    const first = new Set<Photo>();
    for (const s of buildTrip(photos, edits).stops) {
      const waiting = s.photos.filter(p => p.file && !p.view), n = Math.min(waiting.length, showCount(s.photos.length) * 3);
      for (let i = 0; i < n; i++) first.add(waiting[Math.floor((i * waiting.length) / n)]);
    }
    const ranked = new Set(first);
    for (const g of groupMissing(photos)) g.photos.slice(0, 60).forEach(p => p.file && !p.view && first.add(p));
    const broken: Photo[] = [];
    const run = async (p: Photo) => {
      try { await process(p, ranked.has(p) || p.lat === null || p.t === null); if (!isSample) await store.savePhotos([p]); } catch { broken.push(p); }
    };
    let n = 0;
    await each([...first], LANES, async p => { await run(p); progress(`Preparing pictures: ${++n} of ${first.size}`, 0.3 + (n / first.size) * 0.7); });
    const drop = () => { if (broken.length) { const b = new Set(broken); photos = photos.filter(p => !b.has(p)); } };
    drop();
    const notes = [`Added ${plural(got.photos.length - broken.length, 'photo')}.`];
    if (got.repeats) notes.push(`${got.repeats} already here.`);
    if (got.movies) notes.push(`${plural(got.movies, 'video')} skipped.`);
    if (got.raw) notes.push(`${plural(got.raw, 'raw file')} skipped.`);
    if (broken.length) notes.push(`${broken.length} could not be opened.`);
    view('play'); rebuild();
    const lived = [...new Set(trip.homes.filter(h => !h.none).map(h => h.name))];
    if (!edits.homes && lived.length) notes.push(`Guessing you live${lived.length > 1 ? 'd' : ''} in ${lived.join(', then ')}. Change that under Timeline.`);
    toast(notes.join(' '), 9000);
    if (openMissing().length) fixMissing(() => begin()); else begin();

    // The rest carry on behind the animation.
    const rest = photos.filter(p => p.file && !p.view);
    if (photos.length > LITE_ABOVE) rest.forEach(p => { p.lite = true; });
    const batch = photos;
    each(rest, 2, run).then(() => {
      if (!batch.some(p => photos.includes(p))) return;
      const before = photos.length;
      drop();
      if (before !== photos.length) rebuild(); else editor.render();
      if (store.storageFailed) toast('This browser would not save the trip, so it will be gone when you close the page.');
    });
  } catch (err) {
    console.error(err);
    toast('Something went wrong reading those photos. Try a smaller batch.');
    view(something() ? 'play' : 'home');
  } finally { busy = false; }
}
function begin() {
  if (!trip.stops.length) { view('home'); toast('Nothing to fly to yet: the photos need a place and a date first.'); return; }
  player.time = 0;
  tick();
  if (!calm) player.play();
}
async function restore() {
  const saved = await store.load();
  return { photos: saved.photos, edits: { ...fresh(), ...(saved.edits ?? {}) } };
}
async function resume() {
  // Only went to the front page and back.
  if (!isSample && something()) { view('play'); rebuild(); begin(); return; }
  view('work'); progress('Opening your trip', 0.5);
  await Promise.all([loadPlaces(), loadWorld()]);
  reset();
  ({ photos, edits } = await restore());
  view('play'); rebuild();
  if (!trip.stops.length && openMissing().length) fixMissing(() => begin()); else begin();
}
/** A timeline typed in by hand. Photos can come later, or never. */
async function life() {
  view('work'); progress('Opening the map', 0.5);
  await Promise.all([loadPlaces(), loadWorld()]);
  if (isSample || !something()) reset();
  if (!something() && await saved()) ({ photos, edits } = await restore());
  view('play'); rebuild(); going = true; showRoute();
}
/** A journey kept under a password. It brings its own settings, and any photos already here go into it. */
async function unlocked(journey: Partial<Edits>) {
  view('work'); progress('Opening the journey', 0.5);
  await Promise.all([loadPlaces(), loadWorld()]);
  if (isSample || !something()) reset();
  if (!something() && await saved()) ({ photos, edits } = await restore());
  const before = JSON.stringify(edits);
  // What was typed in about someone else's places makes no sense here. What was done to photos still does.
  edits = { ...fresh(), pick: edits.pick, size: edits.size, sync: edits.sync, volume: edits.volume, playout: edits.playout, ...journey };
  remember(() => { edits = JSON.parse(before); });
  save(); view('play'); rebuild(); begin();
  toast(photos.length ? 'Your photos are in place.' : 'Now add photos. Each one opens at the place it was taken.', 9000);
}
async function sample() {
  view('work'); progress('Drawing a sample trip', 0.4);
  const [s] = await Promise.all([samplePhotos(), loadPlaces(), loadWorld()]);
  reset();
  photos = s; isSample = true;
  view('play'); rebuild(); begin();
}

// ---------- missing details ----------
function afterDetails(undo: () => void, list: Photo[]) {
  remember(() => { undo(); if (!isSample) store.savePhotos(list); });
  if (!isSample) store.savePhotos(list);
  rebuild();
}
/** Photos already placed, wearing a readable name, to suggest as answers. */
function named(): Photo[] {
  return [...trip.stops, ...trip.quiet].flatMap(s => {
    const label = [s.name, s.country !== s.name && s.country].filter(Boolean).join(', ');
    if (!s.photos.length) return [{ id: s.key, lat: s.lat, lon: s.lon, t: s.span![0], wall: s.span![0], precision: 'year', placeName: label } as Photo];
    return s.photos.map(p => ({ ...p, placeName: p.placeName ?? label }));
  });
}

const here = (p: Photo) => { if (p.lat === null || p.lon === null) return ''; if (p.placeName) return p.placeName; const n = nameFor(p.lat, p.lon); return [n.name, n.country !== n.name && n.country].filter(Boolean).join(', '); };

/** More than this in one sitting is a chore, so ask about the biggest and leave the rest on the button. */
const SITTING = 8;

function fixMissing(done: () => void) {
  const dialog = $('fix') as HTMLDialogElement;
  player.pause();
  const shut = () => { dialog.close(); rebuild(); done(); };
  if (!openMissing().length) skipped.clear();
  let asked = 0;
  const many = openMissing().length > SITTING;
  const next = () => {
    const groups = openMissing();
    if (many) groups.sort((a, b) => b.photos.length - a.photos.length);
    const g = groups[0], left = many ? SITTING - asked : groups.length;
    if (!g || left <= 0) return shut();
    asked++;
    const n = g.photos.length, what = g.place && g.time ? 'where and when' : g.place ? 'where' : 'when';
    const stripped = photos.length > 8 && photos.filter(p => p.lat === null).length > photos.length * 0.6;
    askDetails(dialog, {
      here: here(g.photos[0]), group: { ...g, photos: g.photos.slice(0, 60) }, all: named(), recent: known(trip, edits), title: n === 1 ? `${cap(what)} was this one taken?` : `${cap(what)} were these ${n} taken?`,
      intro: [many ? `Biggest batches first, ${left} to go in this round. The rest will wait under the yellow button.` : left > 1 ? `${left} batches to go.` : '', stripped ? 'Most of these arrived without a location. Phone photo pickers often strip it: on iPhone tap Options in the picker and turn Location on, on Android pick through Browse or Files.' : ''].filter(Boolean).join(' ') || undefined,
      skip: groups.length > 1 ? 'Skip these' : 'Skip',
      onSave: undo => { afterDetails(undo, g.photos); next(); },
      onSkip: () => { g.photos.forEach(p => skipped.add(p.id)); next(); },
      onClose: shut,
    });
  };
  next();
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function details(list: Photo[]) {
  const dialog = $('fix') as HTMLDialogElement;
  const at = named(), g: Group = { photos: list, place: true, time: true };
  askDetails(dialog, {
    here: here(list[0]), group: g, all: at.filter(p => !list.some(l => l.id === p.id)), title: 'Change place or date', skip: 'Cancel',
    onSave: undo => { dialog.close(); afterDetails(undo, list); }, onSkip: () => dialog.close(), onClose: () => dialog.close(),
  });
}

// ---------- editor ----------
const editor = new Editor({
  trip: () => trip, edits: () => edits, missing: missingCount, selected: () => player.selected, change,
  undo: () => { undos.pop()?.(); save(); rebuild(); }, canUndo: () => undos.length > 0,
  select: (p, stop) => {
    player.pause();
    player.selected = p?.id ?? null;
    const t = findPhoto(player.tl, p?.id ?? stop?.shown[0]?.photo.id ?? '');
    if (t !== null) player.seek(t);
    editor.render(); tools();
  },
  details, fixMissing: () => fixMissing(() => {}), close: () => editing(false),
  startOver: () => { reset(); songs = []; sound.set([], planOf([])); store.clear().then(() => view('home')); },
});
function editing(on: boolean) {
  if (on) { music(false); feel(false); }
  $('panel').hidden = !on;
  document.body.classList.toggle('editing', on);
  $('edit').setAttribute('aria-expanded', String(on));
  $('edit').textContent = on ? 'Close editor' : 'Edit';
  if (!on) { player.selected = null; player.draw(); tools(); return; }
  player.pause();
  const seg = segAt(player.tl, player.time);
  if (seg.kind === 'stop') { const s = seg.spreads.find(s => player.time < s.t0 + s.dur) ?? seg.spreads.at(-1)!; player.seek(settled(s)); }
  editor.show(seg.kind === 'stop' ? trip.stops[seg.stop] : null);
  document.querySelector('.place > button[aria-expanded=true]')?.scrollIntoView({ block: 'start' });
}

/** Size and remove buttons that sit on the chosen photo. */
function tools() {
  const box = $('tools'), id = player.selected, item = id ? trip.stops.flatMap(s => s.shown).find(s => s.photo.id === id) : null;
  if (!item || player.playing) { box.hidden = true; return; }
  const size = (d: number) => change(e => { e.size[id!] = Math.max(1, Math.min(4, item.size + d)) as Size; });
  box.replaceChildren(
    h('button', { disabled: item.size === 1, onclick: () => size(-1) }, 'Smaller'),
    h('button', { disabled: item.size === 4, onclick: () => size(1), title: SIZES.find(s => s[0] === item.size + 1)?.[1] }, 'Bigger'),
    h('button', { onclick: () => change(e => { e.pick[id!] = false; }) }, 'Take out'),
    h('button', { onclick: () => details([item.photo]) }, 'Place or date'));
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const r = player.boxOf(id!);
    box.hidden = !r;
    if (!r) return;
    const W = $('stage').clientWidth;
    box.style.left = Math.max(8, Math.min(W - box.offsetWidth - 8, r.x + r.w / 2 - box.offsetWidth / 2)) + 'px';
    box.style.top = Math.max(8, r.y + 12) + 'px';
  }));
}
new ResizeObserver(() => tools()).observe($('stage'));

// ---------- timeline ----------
function drawTrack() {
  let marked = -Infinity;
  const { segs, dur } = player.tl, pc = (t: number) => (t / dur) * 100 + '%';
  $('segs').replaceChildren(...segs.flatMap(s => {
    if (s.kind === 'fly') { const e = h('div', { className: 'seg fly' }); e.style.left = pc(s.t0); e.style.width = pc(s.dur); return [e]; }
    if (s.kind !== 'stop') return [];
    const stop = trip.stops[s.stop], n = Math.max(1, Math.min(stop.shown.length, Math.round(((s.dur / dur) * $('track').clientWidth) / 42)));
    const e = h('div', { className: 'seg stop' }, stop.shown.length ? Array.from({ length: n }, (_, i) => h('img', { src: thumbUrl(stop.shown[Math.floor((i * stop.shown.length) / n)].photo) || undefined, alt: '' })) : (s.dur / dur) * $('track').clientWidth < 16 ? [] : [vehicleIcon(stop.home ? 'home' : 'place', 26)]);
    e.style.left = pc(s.t0); e.style.width = pc(s.dur);
    // Hundreds of names will not fit, so a long story is marked off in years instead.
    const year = (i: number) => Math.floor(new Date(trip.stops[i]?.span?.[0] ?? 0).getUTCFullYear() / 5) * 5;
    if (trip.stops.length > 60) { const x = (s.t0 / dur) * $('track').clientWidth; if (s.stop && (year(s.stop) === year(s.stop - 1) || x - marked < 42)) return [e]; marked = x; }
    const name = h('div', { className: 'name' }, trip.stops.length > 60 ? String(new Date(stop.span![0]).getUTCFullYear()) : stop.name);
    name.dataset.stop = String(s.stop);
    const after = segs.find(o => o.kind === 'stop' && o.t0 > s.t0);
    name.style.left = pc(s.t0); if (trip.stops.length <= 60) name.style.width = `calc(${pc((after?.t0 ?? dur) - s.t0)} - 8px)`;
    return [e, name];
  }));
  $('track').setAttribute('aria-valuemax', String(Math.round(dur)));
}
let trackWidth = 0;
new ResizeObserver(() => { const w = $('track').clientWidth; if (Math.abs(w - trackWidth) > 40) { trackWidth = w; if (player.mode === 'trip') drawTrack(); } }).observe($('track'));

let lastNow = -2;
function tick() {
  if (player.mode !== 'trip' || !player.tl.dur) return;
  $('head').style.left = (player.time / player.tl.dur) * 100 + '%';
  const seg = segAt(player.tl, player.time), i = seg.kind === 'stop' ? seg.stop : -1;
  const label = seg.kind === 'stop' ? trip.stops[i].name : seg.kind === 'unfold' && seg.words ? seg.words : seg.kind === 'fly' ? `${MODES[trip.stops[seg.to].by].verb} ${trip.stops[seg.to].name}` : trip.title;
  $('play').textContent = player.playing ? 'Pause' : player.time >= player.tl.dur - 0.05 ? 'Replay' : 'Play';
  if ($('now').textContent !== label) $('now').textContent = label;
  const track = $('track');
  track.setAttribute('aria-valuenow', String(Math.round(player.time))); track.setAttribute('aria-valuetext', label);
  if (i !== lastNow) { lastNow = i; document.querySelectorAll<HTMLElement>('.name').forEach(e => e.classList.toggle('on', e.dataset.stop === String(i))); }
}
player.onTick = tick;

{
  const track = $('track');
  let held = false, resumeAfter = false;
  const to = (e: PointerEvent) => { const r = track.getBoundingClientRect(); player.selected = null; tools(); player.seek(((e.clientX - r.left) / r.width) * player.tl.dur); };
  track.addEventListener('pointerdown', e => { held = true; resumeAfter = player.playing; player.playing = false; track.setPointerCapture(e.pointerId); to(e); });
  track.addEventListener('pointermove', e => { if (held) to(e); });
  const up = () => { if (!held) return; held = false; if (resumeAfter) player.play(); };
  track.addEventListener('pointerup', up); track.addEventListener('pointercancel', up);
  track.addEventListener('wheel', e => { e.preventDefault(); player.pause(); player.selected = null; tools(); const unit = e.deltaMode === 1 ? 16 : 1; player.seek(player.time + ((e.deltaY + e.deltaX) * unit * player.tl.dur) / 6000); }, { passive: false });
  track.addEventListener('keydown', e => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (step) { e.preventDefault(); player.seek(player.time + step); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); player.seek(e.key === 'Home' ? 0 : player.tl.dur); }
  });
}

// ---------- the stage: tap a photo to edit it, drag the globe to look around ----------
{
  const c = $('view');
  const touches = new Map<number, { x: number; y: number }>();
  let moved = 0;
  const at = (e: MouseEvent) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const live = () => document.body.dataset.view === 'play';
  c.addEventListener('pointerdown', e => { if (!live()) return; touches.set(e.pointerId, at(e)); moved = 0; c.setPointerCapture(e.pointerId); });
  c.addEventListener('pointermove', e => {
    const old = touches.get(e.pointerId), p = at(e);
    if (!old) { if (live()) c.style.cursor = player.hit(p.x, p.y) ? 'pointer' : player.playing ? '' : 'grab'; return; }
    moved += Math.hypot(p.x - old.x, p.y - old.y);
    if (moved > 6) {
      if (player.playing) player.pause();
      player.selected = null; $('tools').hidden = true;
      const other = [...touches].find(([id]) => id !== e.pointerId)?.[1];
      if (other) player.spin(0, 0, Math.hypot(p.x - other.x, p.y - other.y) / Math.max(1, Math.hypot(old.x - other.x, old.y - other.y)));
      else player.spin(p.x - old.x, p.y - old.y);
    }
    touches.set(e.pointerId, p);
  });
  const end = (e: PointerEvent) => {
    if (!touches.delete(e.pointerId) || e.type !== 'pointerup' || moved > 6) return;
    const p = at(e), d = player.hit(p.x, p.y);
    if (d) {
      player.pause(); player.selected = d.photo.id;
      const stop = trip.stops.find(s => s.photos.includes(d.photo));
      if (!$('panel').hidden && stop) editor.show(stop);
      player.draw(); tools();
    } else if (player.selected) { player.selected = null; player.draw(); tools(); editor.render(); } else player.toggle();
  };
  c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  c.addEventListener('wheel', e => { if (!live()) return; e.preventDefault(); if (player.playing) player.pause(); player.selected = null; $('tools').hidden = true; player.spin(0, 0, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
}

// ---------- music ----------
function music(on: boolean) {
  if (on) { editing(false); feel(false); }
  $('music').hidden = !on;
  $('music').style.bottom = $('bar').offsetHeight + 12 + 'px';
  $('tunes').setAttribute('aria-expanded', String(on));
  drawMusic($('music'), tuner);
}
// ---------- how it moves ----------
function feel(on: boolean) {
  if (on) { editing(false); music(false); }
  $('tune').hidden = !on;
  $('tune').style.bottom = $('bar').offsetHeight + 12 + 'px';
  $('feel').setAttribute('aria-expanded', String(on));
  drawTune($('tune'), tuning);
}
/** The same stops and photos, timed again. Quick enough to follow a slider. */
function retime(done = true) {
  const from = player.time, { tl, at } = refit((old, tl) => samePlace(old, tl, from));
  player.speed = edits.speed ?? 1;
  player.retime(tl);
  player.time = at;
  if (done) { drawTrack(); tick(); }
}
let moving = 0, before: string | null = null;
const tuning = {
  tune: () => edits.tune ?? NORMAL, sync: () => edits.sync ?? DEFAULT_SYNC, speed: () => edits.speed ?? 1, quick: () => !!edits.quick, music: () => songs.length > 0,
  set: (t: Partial<Tune>, sync: number | undefined, done: boolean) => {
    before ??= JSON.stringify({ tune: edits.tune, sync: edits.sync });
    edits.tune = { ...NORMAL, ...edits.tune, ...t };
    if (sync !== undefined) edits.sync = sync;
    clearTimeout(moving);
    if (!done) { moving = window.setTimeout(() => retime(false), 60); return; }
    const old = JSON.parse(before); before = null;
    remember(() => { edits.tune = old.tune; edits.sync = old.sync; });
    save(); retime();
  },
  setSpeed: (v: number) => { edits.speed = v === 1 ? undefined : v; save(); retime(); },
  setQuick: (on: boolean) => change(e => { e.quick = on || undefined; }),
  /** Plays the journey into the next stop, which shows every one of these at work. */
  show: () => {
    const fly = player.tl.segs.filter(s => s.kind === 'fly'), next = fly.find(s => s.t0 + s.dur > player.time) ?? fly.at(-1);
    player.selected = null; tools(); player.seek(Math.max(0, (next?.t0 ?? 0) - 0.6)); player.play();
  },
  reset: () => { change(e => { delete e.tune; delete e.sync; delete e.speed; }); drawTune($('tune'), tuning); },
  close: () => { feel(false); $('feel').focus(); },
};
$('feel').onclick = () => feel(!!$('tune').hidden);
/** From the very beginning, the music starts there too. */
player.onStart = () => { if (!saving && sound.offset) { sound.offset = 0; retime(); } };
/** Other songs after this one, or the same ones another number of times. What is playing plays on. */
function replan(was = sound.reached) {
  store.saveSongs(songs); sound.arrange(planOf(songs, edits.playout));
  const now = sound.reached;
  if (was !== null && now !== null) sound.offset += now - was;
  retime(); drawMusic($('music'), tuner);
}
function newSongs() { const { offset } = sound; sound.set(songs, planOf(songs, edits.playout)); if (songs.length) sound.offset = offset; store.saveSongs(songs); rebuild(); drawMusic($('music'), tuner); }
const tuner = {
  songs: () => songs, sync: () => edits.sync ?? DEFAULT_SYNC, volume: () => sound.volume, busy: () => listening,
  pick: () => $('songs').click(),
  remove: (s: Song) => { songs = songs.filter(o => o !== s); newSongs(); },
  feel: (s: Song) => { s.feel = s.feel === 1 ? 2 : s.feel === 2 ? 0.5 : 1; store.saveSongs(songs); rebuild(); drawMusic($('music'), tuner); },
  setSync: (v: number) => { edits.sync = v; save(); rebuild(); },
  stop: () => !!edits.playout,
  repeat: (s: Song, n: number) => {
    // By itself, a song goes round unless told to stop.
    if (songs.length === 1) { edits.playout = n ? true : undefined; s.plays = n || undefined; save(); } else s.plays = n;
    replan();
  },
  setStop: (on: boolean) => { edits.playout = on || undefined; save(); replan(); },
  setVolume: (v: number) => { sound.volume = v; edits.volume = v; save(); },
  close: () => { music(false); $('tunes').focus(); },
};
async function addSongs(list: File[]) {
  if (listening) return;
  let added = 0;
  for (const f of list) {
    listening = `Finding the beat in ${f.name}`; drawMusic($('music'), tuner);
    try { songs = [...songs, await readSong(f)]; added++; } catch (e) { toast(e instanceof Error ? e.message : 'That song could not be opened.', 9000); }
  }
  listening = '';
  if (added) { newSongs(); if (document.body.dataset.view === 'play' && !player.playing && !calm) player.play(); } else drawMusic($('music'), tuner);
  if (added && document.body.dataset.view === 'home') toast(`${plural(added, 'song')} ready. Now add your photos.`);
}
store.loadSongs().then(s => { if (s.length && !songs.length) { songs = s; sound.set(s, planOf(s, edits.playout)); if (player.mode === 'trip') rebuild(); drawMusic($('music'), tuner); } });
// A blocked sound gets another go at the next tap.
for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => sound.retry(), true);
document.addEventListener('visibilitychange', () => { if (document.hidden) sound.hold(); });

// ---------- buttons, drops, keys ----------
$('songs').onchange = () => { const i = $('songs') as HTMLInputElement, f = [...i.files!]; i.value = ''; if (f.length) addSongs(f); };
const files = $('files') as HTMLInputElement, folder = $('folder') as HTMLInputElement;
for (const input of [files, folder]) input.addEventListener('change', () => { const f = fromInput(input.files!); input.value = ''; if (f.length) add(f); });
if (!('webkitdirectory' in folder)) $('pick-folder').hidden = true;
$('pick-folder').onclick = () => folder.click();
$('pick-files').onclick = () => files.click();
$('add').onclick = () => files.click();
$('sample').onclick = () => sample();
$('life').onclick = () => life();
$('resume').onclick = () => resume();
$('play').onclick = () => { player.toggle(); tools(); };
/** Back to the front page. Your own trip waits there, the sample is thrown away. */
$('leave').onclick = () => { player.pause(); player.selected = null; tools(); if (isSample) reset(); $('toast').hidden = true; view('home'); };
$('edit').onclick = () => editing(!!$('panel').hidden);
$('missing').onclick = () => fixMissing(() => {});
$('full').onclick = () => saver(!saving);
$('export').onclick = async () => { player.pause(); music(false); feel(false); await routing; askExport($('out') as HTMLDialogElement, { trip, speed: player.speed, plain: player.plain, unfold: edits.unfold, quick: edits.quick, tune: edits.tune, songs, plan: planOf(songs, edits.playout), music: cut(0) }); };
let going = false;
$('way').onclick = () => { going = player.playing; music(false); feel(false); editing(false); player.pause(); tools(); showRoute(); };
function showRoute(listOnly = false) { drawRoute($('route') as HTMLDialogElement, { trip: () => trip, edits: () => edits, change, undo: () => { undos.pop()?.(); save(); rebuild(); }, canUndo: () => undos.length > 0, close: () => { ($('route') as HTMLDialogElement).close(); if (!trip.stops.length) return view('home'); if (going) { if (player.time >= player.tl.dur) player.time = 0; player.play(); } tools(); } }, listOnly); }
$('simple').onclick = () => {
  change(e => { e.plain = !e.plain || undefined; });
  if (!edits.plain && !player.satellite()) setTimeout(() => { if (!edits.plain && !player.satellite()) toast('The satellite map is not loading, so this is the simple one. Check the connection, or close some other tabs.', 9000); }, 5000);
};
$('unfold').onclick = () => { change(e => { e.unfold = !e.unfold || undefined; }); toast(edits.unfold ? 'The globe opens out flat after every ten years, and at the end.' : 'The globe stays round.', 4000); };
$('tunes').onclick = () => music(!!$('music').hidden);

let depth = 0;
const carries = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', e => { if (carries(e)) { depth++; $('over').hidden = false; } });
addEventListener('dragleave', e => { if (carries(e) && --depth <= 0) { depth = 0; $('over').hidden = true; } });
addEventListener('dragover', e => { if (carries(e)) e.preventDefault(); });
addEventListener('drop', async e => { if (!carries(e)) return; e.preventDefault(); depth = 0; $('over').hidden = true; ($('fix') as HTMLDialogElement).close(); ($('route') as HTMLDialogElement).close(); const got = await fromDrop(e.dataTransfer!), tunes = got.filter(f => AUDIO.test(f.path)); if (tunes.length && tunes.length === got.length) addSongs(tunes.map(f => f.file)); else add(got); });

$('mark').onclick = () => askName($('open') as HTMLDialogElement, '', unlocked);
let typed = '';
addEventListener('keydown', async e => {
  if (document.body.dataset.view === 'work' || document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || (e.target as HTMLElement).matches?.('input, select')) { typed = ''; return; }
  if (!/^\p{L}$/u.test(e.key)) return;
  typed = (typed + e.key).slice(-3);
  const word = typed;
  if (word.length < 3) return;
  // Opened once the key is up, or its letter would land in the password box.
  const up = new Promise(ok => addEventListener('keyup', ok, { once: true }));
  if (await isName(word) && (await up, !document.querySelector('dialog[open]'))) { typed = ''; player.pause(); askName($('open') as HTMLDialogElement, word, unlocked); }
});

addEventListener('keydown', e => {
  if (document.body.dataset.view !== 'play' || document.querySelector('dialog[open]')) return;
  const typing = (e.target as HTMLElement).matches?.('input, select');
  if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !typing && undos.length) { e.preventDefault(); undos.pop()!(); save(); rebuild(); }
  if (e.key === ' ' && !typing && !(e.target as HTMLElement).matches?.('button')) { e.preventDefault(); player.toggle(); tools(); }
  if (e.key === 'Escape' && saving) return saver(false);
  if (e.key === 'Escape' && player.selected) { player.selected = null; player.draw(); tools(); editor.render(); }
});

// ---------- screensaver ----------
let saving = false, lock: { release(): Promise<void> } | null = null;
const stayAwake = async () => { lock = await (navigator as any).wakeLock?.request('screen').catch(() => null) ?? null; };
/** Loops with nothing else on screen, showing different photos each time round. */
function saver(on: boolean) {
  if (on === saving) return;
  saving = on; player.loop = on;
  if (on) {
    editing(false); music(false); feel(false);
    document.documentElement.requestFullscreen?.().catch(() => {});
    stayAwake();
    document.body.classList.add('quiet'); measure();
    player.play();
  } else {
    lock?.release(); lock = null;
    if (document.fullscreenElement) document.exitFullscreen();
    document.body.classList.remove('quiet'); measure();
    if (lap) { lap = 0; sound.offset = 0; player.pause(); rebuild(); }
  }
  $('full').textContent = on ? 'Exit screensaver' : 'Screensaver';
}
player.onLap = () => {
  lap++;
  // The song carries on, and the next lap is cut to wherever it has got to.
  // Songs set to play so many times start over with it.
  if (songs.length) { const now = sound.offset + player.tl.dur / player.speed; sound.offset = planOf(songs, edits.playout).back === null ? 0 : sound.at(now) ?? 0; }
  player.time = 0;
  rebuild();
  player.time = 0;
};
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && saving) saver(false); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && saving) stayAwake(); });

// While it runs the controls slip away. Moving the mouse brings them back.
let idle = 0;
const wake = () => {
  if (document.body.classList.contains('quiet')) { document.body.classList.remove('quiet'); measure(); }
  clearTimeout(idle);
  idle = window.setTimeout(() => { if (saving && player.playing) { document.body.classList.add('quiet'); measure(); } }, 3000);
};
for (const e of ['pointermove', 'pointerdown', 'keydown']) addEventListener(e, wake);

view('home');
// Opened at #screensaver it starts the saved trip by itself, for wallpaper and kiosk apps.
if (location.hash === '#screensaver') saved().then(async s => { if (s) { await resume(); if (trip.stops.length) saver(true); } });
document.fonts?.ready.then(() => player.draw());
