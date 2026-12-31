import { atFeel, join, type Analysis, type Plan, type Score } from './beats';
import { h } from './dom';

export interface Song extends Analysis { name: string; blob: Blob; feel: 0.5 | 1 | 2; /** Times in a row. 0 is without end. */ plays?: number; /** Only plays while the camera is on this person. */ who?: string }
export const AUDIO = /\.(mp3|m4a|aac|wav|flac|ogg|oga|opus|aiff?|weba)$/i;
const RATE = 22050, LONGEST = 30 * 60;

function analyseAside(x: Float32Array): Promise<Analysis> {
  return new Promise((ok, no) => {
    const w = new Worker(new URL('./beats.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = e => { ok(e.data); w.terminate(); };
    w.onerror = () => { no(new Error('Could not listen to that file.')); w.terminate(); };
    w.postMessage({ x, rate: RATE }, [x.buffer]);
  });
}
function lengthOf(blob: Blob): Promise<number> {
  return new Promise(ok => {
    const a = new Audio(), url = URL.createObjectURL(blob), done = (n: number) => { URL.revokeObjectURL(url); ok(n); };
    a.preload = 'metadata'; a.onloadedmetadata = () => done(a.duration); a.onerror = () => done(0); a.src = url;
  });
}

export async function readSong(file: File): Promise<Song> {
  const name = file.name.replace(/\.[^.]+$/, '');
  const long = await lengthOf(file);
  if (long > LONGEST) throw new Error(`${name} is over 30 minutes. Use a shorter file.`);
  let buf: AudioBuffer;
  // Decoded low and thin: plenty for finding beats, and a tenth of the memory.
  try { buf = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await file.arrayBuffer()); }
  catch { throw new Error(`${name} could not be opened. Songs downloaded inside Spotify or Apple Music are locked, so use an MP3, M4A, WAV or FLAC.`); }
  const x = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) x[i] += d[i] / buf.numberOfChannels; }
  return { ...(await analyseAside(x)), name, blob: new Blob([file], { type: file.type }), feel: 1 };
}
/** Whether somebody has songs of their own. */
export const ownSongs = (songs: Song[], who?: string | null) => !!who && songs.some(s => s.who === who);
/** Somebody with songs of their own hears those. Everyone else gets the shared ones. When the camera is on nobody in particular, any will do if none are shared. */
function heardBy(songs: Song[], who?: string | null): Song[] {
  const any = songs.filter(s => !s.who);
  return ownSongs(songs, who) ? songs.filter(s => s.who === who) : any.length || who ? any : songs;
}
/** What plays when, for whoever the camera is on. `stop` means silence after the last song, rather than starting again. A song by itself with a number set just plays that often. */
export function planOf(songs: Song[], stop?: boolean, who?: string | null): Plan {
  const order: number[] = [], on = heardBy(songs, who);
  for (const [i, s] of songs.entries()) {
    if (!on.includes(s)) continue;
    if (s.plays === 0) { order.push(i); return { order, back: order.length - 1 }; }
    for (let k = 0; k < (s.plays ?? 1); k++) order.push(i);
  }
  return { order, back: stop || (on.length === 1 && (order.length > 1 || (songs.length > 1 && on[0].plays === 1))) ? null : 0 };
}
export function scoreOf(songs: Song[], stop?: boolean, who?: string | null): Score {
  const { order, back } = planOf(songs, stop, who), part = songs.map(s => ({ duration: s.duration, beats: atFeel(s, s.feel) }));
  return { ...join(order.map(i => part[i])), back: back && order.slice(0, back).reduce((t, i) => t + songs[i].duration, 0) };
}
const TIMES = [1, 2, 3, 4, 5, 10];

export const DEFAULT_SYNC = 0.5;
export function syncWords(v: number): [string, string] {
  if (v === 0) return ['Off', 'The music just plays underneath.'];
  if (v < 0.34) return ['Peaceful', 'Slow drifts, long holds. Places change on the bar.'];
  if (v < 0.67) return ['Flowing', 'A photo a beat, with time to look.'];
  if (v < 0.85) return ['Lively', 'Quick moves and short holds.'];
  return ['Dynamic', 'Fast cuts, doubled up when the song is loud.'];
}

export interface MusicHost { songs(): Song[]; sync(): number; volume(): number; busy(): string; pick(): void; remove(s: Song): void; feel(s: Song): void; stop(): boolean; repeat(s: Song, times: number): void; people(): { id: string; name: string }[]; give(s: Song, to: string): void; setStop(on: boolean): void; setSync(v: number): void; setVolume(v: number): void; close(): void }
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

export function drawMusic(panel: HTMLElement, host: MusicHost) {
  if (panel.hidden) return;
  const focus = document.activeElement?.id, songs = host.songs(), [word, about] = syncWords(host.sync());
  const name = h('b', {}, word), note = h('p', { className: 'note' }, about);
  const slide = h('input', { id: 'mu-sync', type: 'range', min: '0', max: '100', step: '5', value: String(Math.round(host.sync() * 100)), 'aria-valuetext': word,
    oninput: () => { const [w, a] = syncWords(+slide.value / 100); name.textContent = w; note.textContent = a; slide.setAttribute('aria-valuetext', w); },
    onchange: () => host.setSync(+slide.value / 100) });
  const vol = h('input', { id: 'mu-vol', type: 'range', min: '0', max: '100', step: '5', value: String(Math.round(host.volume() * 100)), oninput: () => host.setVolume(+vol.value / 100) });
  const people = host.people(), whose = (s: Song) => (people.some(p => p.id === s.who) ? s.who! : ''), mates = (s: Song) => songs.filter(o => whose(o) === whose(s));
  /** One that never ends, with others waiting behind it. */
  const stuck = songs.find(s => s.plays === 0 && mates(s).indexOf(s) < mates(s).length - 1);
  /** One song by itself: once, so many times, or without end. */
  const count = (s: Song) => (s.plays === 0 || (mates(s).length === 1 && !host.stop() && (songs.length === 1 ? (s.plays ?? 1) === 1 : s.plays === undefined)) ? 0 : s.plays ?? 1);
  const times = (s: Song, i: number) => h('label', { className: 'pace', htmlFor: `mu-times${i}` }, 'Play it',
    h('select', { id: `mu-times${i}`, onchange: (e: Event) => host.repeat(s, +(e.target as HTMLSelectElement).value) }, [...TIMES, 0].map(n => h('option', { value: String(n), selected: n === count(s) }, n === 0 ? '∞ Non-stop' : n === 1 ? 'Once' : `${n} times`))));
  const next = { 1: 'Count double', 2: 'Count half', 0.5: 'Count normal' } as Record<number, string>;
  panel.replaceChildren(...([
    h('header', {}, h('h2', {}, 'Music'), h('button', { id: 'mu-close', onclick: host.close }, 'Done')),
    ...songs.map((s, i) => h('div', { className: 'song' }, h('div', {}, h('b', {}, s.name), h('span', {}, `${clock(s.duration)}, ${Math.round(s.bpm * s.feel)} beats a minute`)),
      h('button', { id: `mu-feel${i}`, title: 'If the photos feel twice too fast or too slow for this song', onclick: () => host.feel(s) }, next[s.feel]),
      h('button', { id: `mu-out${i}`, 'aria-label': `Remove ${s.name}`, onclick: () => host.remove(s) }, 'Remove'), times(s, i), people.length > 1 && h('label', { className: 'pace', htmlFor: `mu-who${i}` }, 'Plays for', h('select', { id: `mu-who${i}`, onchange: (e: Event) => host.give(s, (e.target as HTMLSelectElement).value) }, h('option', { value: '', selected: !whose(s) }, 'Everyone'), people.map(p => h('option', { value: p.id, selected: whose(s) === p.id }, `${p.name} only`)))))),
    people.length > 1 && songs.length ? h('p', { className: 'note' }, songs.some(whose) ? `Somebody with their own song hears it from the start whenever the camera goes to them. ${songs.every(whose) ? 'The others have silence, as no song plays for everyone.' : 'The rest share the songs for everyone, which carry on as you switch.'}` : 'The song carries on as you switch between people. Or choose who it plays for, and it starts when the camera goes to them.') : null,
    songs.length > 1 && !songs.some(s => s.plays === 0) ? h('label', { className: 'pace', htmlFor: 'mu-end' }, 'After the last song', h('select', { id: 'mu-end', onchange: (e: Event) => host.setStop((e.target as HTMLSelectElement).value === 'stop') }, h('option', { value: 'again', selected: !host.stop() }, 'Start again'), h('option', { value: 'stop', selected: host.stop() }, 'Silence'))) : null,
    stuck ? h('p', { className: 'note' }, `${stuck.name} never ends, so the songs after it will not play.`) : null,
    songs.length ? null : h('p', { className: 'note' }, 'Add your own songs and the photos will land on the beat. Several songs play one after another. You can choose how many times each one plays.'),
    h('button', { id: 'mu-add', className: songs.length ? '' : 'main', disabled: host.busy() !== '', onclick: host.pick }, host.busy() || (songs.length ? 'Add another song' : 'Choose songs')),
    songs.length ? h('div', {}, h('label', { htmlFor: 'mu-sync' }, 'Follow the beat: ', name), slide, h('div', { className: 'ends' }, h('span', {}, 'Off'), h('span', {}, 'Peaceful'), h('span', {}, 'Dynamic')), note) : null,
    songs.length ? h('label', { htmlFor: 'mu-vol' }, 'Volume', vol) : null,
  ].filter(Boolean) as Node[]));
  if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
}
