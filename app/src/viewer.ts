// The player on its own, for exported web pages. Everything it needs is inside the page.
import { Earth } from './earth';
import { Player } from './player';
import { buildTimeline } from './timeline';
import { Soundtrack } from './soundtrack';
import type { Plan } from './beats';
import type { Music } from './timeline';
import type { Tune } from './tune';
import { showing, type Watch } from './together';
import type { Photo, Stop } from './types';
import { blobOf as blob, onward, titleOf, type Cast, type PackedPerson } from './people';

export interface Packed {
  title: string; speed: number; plain: boolean; unfold?: boolean; quick?: boolean; tune?: Tune; watch?: Watch; who?: string;
  songs: { file: string; duration: number }[]; plan: Plan; music?: Music; own?: Record<string, { plan: Plan; music?: Music }>;
  /** Pictures, songs and map tiles by name, as data: addresses. */
  files: Record<string, string>;
  /** Outlines of the states and towns visited. */
  areas: Record<string, number[][][][]>;
  people: PackedPerson[];
}

const trip = JSON.parse(document.getElementById('trip')!.textContent!) as Packed;
Earth.source = async name => { const f = trip.files['earth/' + name]; if (!f) throw new Error(name); return blob(f); };

const areas = new Map(Object.entries(trip.areas).map(([id, polys]) => [id, { id, polys }]));
const everyone = trip.people.map((p): Cast => ({ ...p, stops: p.stops.map((s, i) => ({
  ...s, within: { state: areas.get(s.state!), town: areas.get(s.town!) }, over: s.over?.map(p => ({ ...p, area: areas.get(p.id)! })), key: p.id + i, density: 0, photos: { length: s.count },
  shown: s.shown.map(x => { const b = blob(trip.files[x.file]); return { size: x.size, photo: { id: x.file, aspect: x.aspect, view: b, thumb: b } as Photo }; }),
}) as unknown as Stop) }));
const turns = showing(everyone, trip.watch, trip.who), titled = turns.length > 1;
let turn = 0;

const player = new Player(document.querySelector('canvas')!);
player.plain = trip.plain; player.speed = trip.speed; player.loop = true;
const songsOf = (p: Cast) => trip.own?.[p.id] ?? trip;
/** One person's run, with the songs wherever they have got to. */
function run(offset: number) {
  const p = turns[turn], { music } = songsOf(p);
  player.set(p.stops, buildTimeline(p.stops, music && { ...music, offset }, trip), titleOf(p, titled), everyone, everyone.indexOf(p));
}
player.onLap = () => { turn = (turn + 1) % turns.length; run(0); };
run(0);
if (trip.songs.length) {
  const sound = new Soundtrack(), button = document.getElementById('sound')!;
  sound.set(trip.songs.map(s => ({ blob: blob(trip.files[s.file]), duration: s.duration })), songsOf(turns[0]).plan);
  player.sound = sound;
  let left = 0;
  // The songs carry on from one person to the next and round the loop, and each run is cut to wherever they have got to.
  player.onLap = () => {
    const was = songsOf(turns[turn]);
    let now = sound.offset + player.tl.dur / trip.speed;
    turn = (turn + 1) % turns.length;
    const next = songsOf(turns[turn]);
    // Somebody's own songs start at the beginning. The shared ones pick up where they left off.
    if (next !== was) { if (was === trip) left = now; now = next === trip ? left : 0; sound.arrange(next.plan); sound.moved = true; }
    sound.offset = !turn && next.plan.back === null ? 0 : next.music ? onward(next.music.score, now) : now;
    if (!sound.offset) sound.moved = true;
    run(sound.offset);
  };
  const check = () => { button.hidden = !sound.blocked; };
  setInterval(check, 400); check();
  addEventListener('pointerdown', () => { if (sound.blocked) { sound.retry(); setTimeout(check, 50); } });
  addEventListener('keydown', () => { if (sound.blocked) sound.retry(); });
  button.addEventListener('click', () => { player.seek(0); player.play(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) sound.hold(); });
}
player.play();
(window as any).playing = true;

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
