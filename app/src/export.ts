import { coloursOf } from './faces';
import { AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output, WebMOutputFormat, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec } from 'mediabunny';
import { evenly } from './network';
import type { Plan } from './beats';
import { onward, pack, titleOf, type Cast } from './people';
import { showing, type Watch } from './together';
import type { Song } from './music';
import { SOUND_RATE, frameSize, plan, type Quality, type Shape } from './presets';
import { tilesFor, Earth } from './earth';
import { Player } from './player';
import { buildTimeline, type Music, type Style, type Timeline } from './timeline';

import type { Photo } from './types';
import type { Packed } from './viewer';

const FPS = 30;
type Progress = (k: number) => void;
export interface Made { blob: Blob; name: string }
const fileName = (title: string, ext: string) => (title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'Trip') + '.' + ext;

/** What to play and how to cut to it. */
export interface Look extends Style { /** Everyone on the map. */ everyone: Cast[]; watch?: Watch; /** Whose story, when it stays on one person. */ who?: string; speed: number; plain: boolean; songs: Song[]; plan: Plan; music?: Music; /** For those with songs of their own. */ own?: Own }
export type Own = Record<string, { plan: Plan; music?: Music }>;
/** One list of songs over one stretch of time, `skip` seconds into it. */
interface Part { plan: Plan; from: number; to: number; skip: number }

/** The playlist as one stretch of sound, going round to fill the time and fading out at the end. */
async function mixdown(songs: Song[], parts: Part[], seconds: number, fade: boolean): Promise<AudioBuffer> {
  const rate = 48000, ctx = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate), out = ctx.createGain();
  out.connect(ctx.destination);
  if (fade) { out.gain.setValueAtTime(1, Math.max(0, seconds - 2.5)); out.gain.linearRampToValueAtTime(0, seconds); }
  const decoded = new Map<Song, AudioBuffer>();
  for (const { plan: { order, back }, from, to, skip } of parts) for (let t = from - skip, i = 0; t < to && order.length; i++) {
    if (i === order.length) { if (back === null) break; i = back; }
    const s = songs[order[i]];
    const long = Math.max(1, s.duration);
    if (t + long <= from) { t += long; continue; }
    if (!decoded.has(s)) decoded.set(s, await ctx.decodeAudioData(await s.blob.arrayBuffer()));
    const n = ctx.createBufferSource();
    n.buffer = decoded.get(s)!; n.connect(out); n.start(Math.max(t, from), Math.max(0, from - t)); if (to < seconds) n.stop(to);
    t += long;
  }
  return ctx.startRendering();
}
function slice(b: AudioBuffer, from: number, to: number) {
  const n = Math.min(b.length, to) - from, part = new AudioBuffer({ length: n, numberOfChannels: b.numberOfChannels, sampleRate: b.sampleRate });
  for (let c = 0; c < b.numberOfChannels; c++) part.copyToChannel(b.getChannelData(c).subarray(from, from + n), c);
  return part;
}

/** Every run in order, each cut to wherever the songs have got to by then. */
export function schedule(o: Look) {
  const leads = showing(o.everyone, o.watch, o.who), list: { p: Cast; tl: Timeline; from: number }[] = [], parts: Part[] = [];
  // The shared songs wait while somebody’s own are on.
  let at = 0, heard = 0;
  for (const p of leads) {
    const own = o.own?.[p.id], { plan, music } = own ?? o, skip = own ? 0 : heard, tl = buildTimeline(p.stops, music && { ...music, offset: music.score ? onward(music.score, skip) : skip }, o), long = tl.dur / o.speed, last = parts.at(-1);
    list.push({ p, tl, from: at });
    if (last && last.plan === plan) last.to = at + long; else parts.push({ plan, from: at, to: at + long, skip });
    at += long; if (!own) heard += long;
  }
  return { runs: list, seconds: at, parts };
}
/** One person's journey keeps its own name. Together, they go by who is in it. */
export function nameOf(o: Pick<Look, 'everyone' | 'watch' | 'who'>) {
  const leads = showing(o.everyone, o.watch, o.who), n = leads.map(p => p.name).filter(Boolean);
  return leads.length > 1 && n.length ? (n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : n[0]) : leads[0]?.title || 'Your trip';
}
export async function makeVideo(o: Look & { quality: Quality; shape: Shape }, progress: Progress, signal: AbortSignal): Promise<Made> {
  const plot = schedule(o), { seconds } = plot, title = nameOf(o), { width, height } = frameSize(o.quality, o.shape), { bitrate } = plan(seconds, o.quality);
  if (typeof VideoEncoder === 'undefined') throw new Error('This browser cannot make videos. Use a current Chrome, Edge or Safari, or export a web page instead.');
  // H.264 plays on everything. At 4K the newer ones look far better for the same size.
  const mp4 = await getFirstEncodableVideoCodec(o.quality === 'uhd' ? ['hevc', 'avc'] : ['avc', 'hevc'], { width, height, bitrate });
  const codec = mp4 ?? await getFirstEncodableVideoCodec(['vp9', 'av1', 'vp8'], { width, height, bitrate });
  if (!codec) throw new Error('This browser cannot make a video that size. Try a smaller one.');

  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  // Lay it out as a 720-line screen whatever the resolution, so text and prints keep their proportions.
  const dpr = Math.min(width, height) / 720, player = new Player(canvas, { w: width / dpr, h: height / dpr, dpr });
  const target = new BufferTarget();
  const output = new Output({ format: mp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(), target });
  try {
    player.plain = o.plain;
    const source = new CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 4 });
    output.addVideoTrack(source, { frameRate: FPS });
    let sound: { source: AudioBufferSource; buffer: AudioBuffer; at: number } | null = null;
    if (o.songs.length) {
      const kind = mp4 ? await getFirstEncodableAudioCodec(['aac', 'mp3', 'opus']) : await getFirstEncodableAudioCodec(['opus', 'vorbis']);
      if (!kind) throw new Error('This browser cannot put sound in a video. Remove the music, or export a web page instead.');
      sound = { source: new AudioBufferSource({ codec: kind, bitrate: SOUND_RATE }), buffer: await mixdown(o.songs, plot.parts, seconds, true), at: 0 };
      output.addAudioTrack(sound.source);
    }
    await output.start();
    const frames = Math.floor(seconds * FPS);
    let rested = performance.now();
    let turn = -1;
    for (let i = 0; i < frames; i++) {
      const due = plot.runs.findLastIndex(r => r.from <= i / FPS), { p, tl, from } = plot.runs[due];
      if (due !== turn) { turn = due; player.time = 0; player.set(p.stops, tl, titleOf(p, plot.runs.length > 1), o.everyone, o.everyone.indexOf(p)); }
      if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      // Sound goes in a second at a time, just ahead of the picture.
      if (sound && i % FPS === 0 && sound.at < sound.buffer.length) { const to = sound.at + sound.buffer.sampleRate; await sound.source.add(slice(sound.buffer, sound.at, to)); sound.at = to; }
      await player.still(Math.min(tl.dur, (i / FPS - from) * o.speed));
      await source.add(i / FPS, 1 / FPS);
      // Hand the page a moment now and then, or Cancel would never be heard.
      if (performance.now() - rested > 120) { progress((i + 1) / frames); await new Promise(ok => setTimeout(ok)); rested = performance.now(); }
    }
    await output.finalize();
    return { blob: new Blob([target.buffer!], { type: mp4 ? 'video/mp4' : 'video/webm' }), name: fileName(title, mp4 ? 'mp4' : 'webm') };
  } catch (e) {
    if (output.state !== 'finalized') await output.cancel().catch(() => {});
    throw e;
  } finally { player.dispose(); }
}

/** For photos, for each person who has some, so that a page passed round a family has room for everybody’s. */
const PAGE_MB = 20, MOST_MB = 80;
const photoMb = (all: Cast[]) => Math.min(MOST_MB, PAGE_MB * Math.max(1, all.filter(p => p.stops.some(s => s.shown.length)).length));
export const shownCount = (all: Cast[]) => all.reduce((n, p) => n + p.stops.reduce((n, s) => n + s.shown.length, 0), 0);
/** Room for the photos is shared out, so more photos means lighter ones, not a bigger page. */
export const pageMb = (all: Cast[], songs: Song[]) => Math.min(photoMb(all), shownCount(all) * 0.16) + 5 + songs.reduce((n, s) => n + songBytes(s) * 1.34e-6, 0);
/** Songs heavier than a decent MP3 are squeezed before going into a page. */
const heavy = (s: Song) => s.blob.size / Math.max(1, s.duration) > 30_000;
const songBytes = (s: Song) => (heavy(s) ? (s.duration * SOUND_RATE) / 8 : s.blob.size);

async function squeeze(s: Song): Promise<Blob> {
  if (!heavy(s)) return s.blob;
  const mp4 = await getFirstEncodableAudioCodec(['aac']), codec = mp4 ?? await getFirstEncodableAudioCodec(['opus']);
  if (!codec) return s.blob;
  const target = new BufferTarget(), output = new Output({ format: mp4 ? new Mp4OutputFormat() : new WebMOutputFormat(), target }), source = new AudioBufferSource({ codec, bitrate: SOUND_RATE });
  output.addAudioTrack(source);
  await output.start();
  await source.add(await mixdown([s], [{ plan: { order: [0], back: null }, from: 0, to: s.duration, skip: 0 }], s.duration, false));
  await output.finalize();
  return new Blob([target.buffer!], { type: mp4 ? 'audio/mp4' : 'audio/webm' });
}
const dataUri = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = () => no(r.error); r.readAsDataURL(b); });

async function shrink(b: Blob, side: number, q: number): Promise<string> {
  const bmp = await createImageBitmap(b), k = Math.min(1, side / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const x = c.getContext('2d')!;
  x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  return c.toDataURL('image/jpeg', q);
}
const text = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error('Could not load ' + url); return r.text(); };

/** What shows when the page cannot run, as in the previews that WhatsApp and Mail open on an iPhone. */
const SITE = 'https://liaminhawai-cmd.github.io/travelmations/';
const HELP = `<main id="help"><h1>This is only a preview</h1><p>The animation is in this file, but it cannot play here.</p>
<h2>On an iPhone or iPad</h2><ol><li>Tap the share button and choose Save to Files.</li><li>In Safari, go to <a href="${SITE}">${SITE.replace(/^https:..|.$/g, '')}</a></li><li>Tap “Put several people together” and choose the saved file. Then tap Done and Play.</li></ol>
<h2>On a computer or Android</h2><p>Save the file, then open it with Chrome.</p></main>
<script>(function(){var h=document.getElementById('help');h.hidden=true;addEventListener('error',function(){if(!window.playing)h.hidden=false})})()</script>`;

export async function makePage(o: Look, progress: Progress, signal: AbortSignal): Promise<Made> {
  const leads = showing(o.everyone, o.watch, o.who), stops = leads.flatMap(p => p.stops), title = nameOf(o);
  const files: Packed['files'] = {}, names = new Map<Photo, string>();
  const room = (photoMb(o.everyone) * 1e6) / Math.max(1, shownCount(o.everyone));
  const jobs: (() => Promise<void>)[] = [];
  // Everybody's, so that the page can be carried on with, though only some are seen playing.
  for (const p of o.everyone) for (const s of p.stops) for (const { photo } of s.shown) {
    const name = 'p' + names.size;
    names.set(photo, name);
    jobs.push(async () => {
      if (!photo.view) return;
      // One that came out of a page like this goes in as it is, or it would get worse each time it was passed on.
      if (photo.view.type === 'image/jpeg' && photo.view.size * 1.34 <= room) { const b = await createImageBitmap(photo.view), fits = Math.max(b.width, b.height) <= 1280; b.close(); if (fits) { files[name] = await dataUri(photo.view); return; } }
      for (const [side, q] of [[1280, 0.76], [1024, 0.7], [820, 0.62], [640, 0.55]]) { files[name] = await shrink(photo.view, side, q); if (files[name].length <= room) break; }
    });
  }
  if (!o.plain) {
    jobs.push(async () => { files['earth/world'] = await shrink(await Earth.source('world'), 4096, 0.72); });
    for (const t of new Set(stops.flatMap(s => [...tilesFor(s.lat, s.lon), ...(s.path ? evenly(s.path, 24).flatMap(p => tilesFor(p.lat, p.lon)) : [])]))) jobs.push(async () => { files['earth/' + t] = await shrink(await Earth.source(t), 512, 0.68); });
  }
  for (const [i, s] of o.songs.entries()) jobs.push(async () => { files['song' + i] = await dataUri(await squeeze(s)); });
  for (const [i, job] of jobs.entries()) { if (signal.aborted) throw new DOMException('Cancelled', 'AbortError'); await job(); progress(i / jobs.length); }
  const areas: Packed['areas'] = {};
  for (const s of stops) for (const a of [s.within?.state, s.within?.town]) if (a) areas[a.id] = a.polys;
  for (const s of stops) for (const p of s.over ?? []) areas[p.area.id] = p.area.polys;
  const packed: Packed = {
    areas,
    title, speed: o.speed, plain: o.plain, unfold: o.unfold, quick: o.quick, tune: o.tune, watch: o.watch, who: o.who, files,
    songs: o.songs.map((s, i) => ({ file: 'song' + i, duration: s.duration })), plan: o.plan, music: o.music && { ...o.music, offset: 0 }, own: o.own,
    people: o.everyone.map((p, i, l) => pack({ ...p, colour: coloursOf(l)[i] }, x => (files[names.get(x)!] ? names.get(x) : undefined), o.watch === 'all' || leads.includes(p))),
  };
  const script = await text('./assets/viewer.js'), esc = title.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>${esc}</title><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#0a1a38;overflow:hidden}canvas{position:fixed;inset:0;width:100%;height:100%}button{position:fixed;right:14px;top:14px;min-height:44px;padding:8px 16px;font:600 16px system-ui,sans-serif;background:#fff;color:#0b1c33;border:0;border-radius:6px;cursor:pointer;transition:opacity .4s}.quiet{cursor:none}.quiet #hint{opacity:0}#help{position:fixed;inset:0;z-index:1;overflow:auto;box-sizing:border-box;padding:28px 22px;background:#0a1a38;color:#fff;font:18px/1.5 system-ui,sans-serif}#help[hidden]{display:none}#help h1{margin:0 0 8px;font-size:26px}#help h2{margin:26px 0 6px;font-size:19px}#help ol{margin:0;padding-left:24px}#help li{margin:6px 0}#help a{color:#ffd34d}#sound{top:auto;right:50%;bottom:32px;transform:translateX(50%);background:#d8321b;color:#fff}</style>
${HELP}
<canvas aria-label="${esc}"></canvas><button id="hint">Full screen</button>${o.songs.length ? '<button id="sound">Play with music</button>' : ''}
<script type="application/json" id="trip">${JSON.stringify(packed).replace(/</g, '\\u003c')}</script>
<script>${script.replace(/<\/script/gi, '<\\/script')}</script></html>`;
  return { blob: new Blob([html], { type: 'text/html' }), name: fileName(title, 'html') };
}
