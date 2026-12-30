// The player on its own, for exported web pages. Everything it needs is inside the page.
import { Earth } from './earth';
import { Player } from './player';
import { buildTimeline } from './timeline';
import { Soundtrack } from './soundtrack';
import type { Plan } from './beats';
import type { Music } from './timeline';
import type { Tune } from './tune';
import type { Mode, Photo, Size, Stop } from './types';

export interface Packed {
  title: string; speed: number; plain: boolean; unfold?: boolean; quick?: boolean; tune?: Tune;
  songs: { file: string; duration: number }[]; plan: Plan; music?: Music;
  /** Pictures, songs and map tiles by name, as data: addresses. */
  files: Record<string, string>;
  /** Outlines of the states and towns visited. */
  areas: Record<string, number[][][][]>;
  stops: { name: string; country: string; dates: string; lat: number; lon: number; count: number; by: Mode; note?: string; home?: boolean; lived?: boolean; state?: string; town?: string; over?: { id: string; town?: boolean; at: number; lon: number; lat: number }[]; stays?: string[]; span?: [number, number]; path?: [number, number][]; shown: { file: string; aspect: number; size: Size }[] }[];
}

/** Not fetch: a page opened straight from disk may not be allowed to fetch even its own data. */
function blob(uri: string): Blob {
  const raw = atob(uri.slice(uri.indexOf(',') + 1)), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new Blob([bytes], { type: uri.slice(5, uri.indexOf(';')) });
}
const trip = JSON.parse(document.getElementById('trip')!.textContent!) as Packed;
Earth.source = async name => { const f = trip.files['earth/' + name]; if (!f) throw new Error(name); return blob(f); };

const areas = new Map(Object.entries(trip.areas).map(([id, polys]) => [id, { id, polys }]));
const stops = trip.stops.map((s, i) => ({
  ...s, within: { state: areas.get(s.state!), town: areas.get(s.town!) }, over: s.over?.map(p => ({ ...p, area: areas.get(p.id)! })), key: String(i), density: 0, photos: { length: s.count },
  shown: s.shown.map(p => { const b = blob(trip.files[p.file]); return { size: p.size, photo: { id: p.file, aspect: p.aspect, view: b, thumb: b } as Photo }; }),
}) as unknown as Stop);

const player = new Player(document.querySelector('canvas')!);
player.plain = trip.plain; player.speed = trip.speed; player.loop = true;
player.set(stops, buildTimeline(stops, trip.music, trip), trip.title);
if (trip.songs.length) {
  const sound = new Soundtrack(), button = document.getElementById('sound')!;
  sound.set(trip.songs.map(s => ({ blob: blob(trip.files[s.file]), duration: s.duration })), trip.plan);
  player.sound = sound;
  // The song carries on round the loop, and the next lap is cut to wherever it has got to.
  player.onLap = () => { sound.offset = trip.plan.back === null ? 0 : sound.at(sound.offset + player.tl.dur / trip.speed) ?? 0; player.set(stops, buildTimeline(stops, trip.music && { ...trip.music, offset: sound.offset }, trip), trip.title); };
  const check = () => { button.hidden = !sound.blocked; };
  setInterval(check, 400); check();
  addEventListener('pointerdown', () => { if (sound.blocked) { sound.retry(); setTimeout(check, 50); } });
  addEventListener('keydown', () => { if (sound.blocked) sound.retry(); });
  button.addEventListener('click', () => { player.seek(0); player.play(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) sound.hold(); });
}
player.play();

const step = (d: number) => { const p = player.playing; player.seek(player.time + d); if (p) player.play(); };
const full = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {}); };
const hint = document.getElementById('hint')!;
let idle = 0;
const wake = () => { document.body.className = ''; clearTimeout(idle); idle = window.setTimeout(() => { document.body.className = 'quiet'; }, 3500); };
for (const e of ['pointermove', 'pointerdown', 'keydown']) addEventListener(e, wake);
hint.addEventListener('click', e => { e.stopPropagation(); full(); });
document.querySelector('canvas')!.addEventListener('click', () => player.toggle());
addEventListener('keydown', e => {
  if (e.key === ' ') { e.preventDefault(); player.toggle(); }
  else if (e.key === 'ArrowRight') step(5); else if (e.key === 'ArrowLeft') step(-5);
  else if (e.key === 'f') full();
});
const awake = () => (navigator as any).wakeLock?.request('screen').catch(() => {});
awake(); document.addEventListener('visibilitychange', () => { if (!document.hidden) awake(); });
wake();
