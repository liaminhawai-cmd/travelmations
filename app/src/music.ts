import { atFeel, join, type Analysis, type Score } from './beats';
import { h } from './dom';

export interface Song extends Analysis { name: string; blob: Blob; feel: 0.5 | 1 | 2 }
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
export const scoreOf = (songs: Song[]): Score => join(songs.map(s => ({ duration: s.duration, beats: atFeel(s, s.feel) })));

export const DEFAULT_SYNC = 0.5;
export function syncWords(v: number): [string, string] {
  if (v === 0) return ['Off', 'The music just plays underneath.'];
  if (v < 0.34) return ['Peaceful', 'Slow drifts, long holds. Places change on the bar.'];
  if (v < 0.67) return ['Flowing', 'A photo a beat, with time to look.'];
  if (v < 0.85) return ['Lively', 'Quick moves and short holds.'];
  return ['Dynamic', 'Fast cuts, doubled up when the song is loud.'];
}

export interface MusicHost { songs(): Song[]; sync(): number; volume(): number; busy(): string; pick(): void; remove(s: Song): void; feel(s: Song): void; setSync(v: number): void; setVolume(v: number): void; close(): void }
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

export function drawMusic(panel: HTMLElement, host: MusicHost) {
  if (panel.hidden) return;
  const focus = document.activeElement?.id, songs = host.songs(), [word, about] = syncWords(host.sync());
  const name = h('b', {}, word), note = h('p', { className: 'note' }, about);
  const slide = h('input', { id: 'mu-sync', type: 'range', min: '0', max: '100', step: '5', value: String(Math.round(host.sync() * 100)), 'aria-valuetext': word,
    oninput: () => { const [w, a] = syncWords(+slide.value / 100); name.textContent = w; note.textContent = a; slide.setAttribute('aria-valuetext', w); },
    onchange: () => host.setSync(+slide.value / 100) });
  const vol = h('input', { id: 'mu-vol', type: 'range', min: '0', max: '100', step: '5', value: String(Math.round(host.volume() * 100)), oninput: () => host.setVolume(+vol.value / 100) });
  const next = { 1: 'Count double', 2: 'Count half', 0.5: 'Count normal' } as Record<number, string>;
  panel.replaceChildren(...([
    h('header', {}, h('h2', {}, 'Music'), h('button', { id: 'mu-close', onclick: host.close }, 'Done')),
    ...songs.map((s, i) => h('div', { className: 'song' }, h('div', {}, h('b', {}, s.name), h('span', {}, `${clock(s.duration)}, ${Math.round(s.bpm * s.feel)} beats a minute`)),
      h('button', { id: `mu-feel${i}`, title: 'If the photos feel twice too fast or too slow for this song', onclick: () => host.feel(s) }, next[s.feel]),
      h('button', { id: `mu-out${i}`, 'aria-label': `Remove ${s.name}`, onclick: () => host.remove(s) }, 'Remove'))),
    songs.length ? null : h('p', { className: 'note' }, 'Add your own songs and the photos will land on the beat. Several songs play one after another, and go round again if the trip is longer.'),
    h('button', { id: 'mu-add', className: songs.length ? '' : 'main', disabled: host.busy() !== '', onclick: host.pick }, host.busy() || (songs.length ? 'Add another song' : 'Choose songs')),
    songs.length ? h('div', {}, h('label', { htmlFor: 'mu-sync' }, 'Follow the beat: ', name), slide, h('div', { className: 'ends' }, h('span', {}, 'Off'), h('span', {}, 'Peaceful'), h('span', {}, 'Dynamic')), note) : null,
    songs.length ? h('label', { htmlFor: 'mu-vol' }, 'Volume', vol) : null,
  ].filter(Boolean) as Node[]));
  if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
}
