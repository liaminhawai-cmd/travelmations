import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, WebMOutputFormat, getFirstEncodableVideoCodec } from 'mediabunny';
import { frameSize, plan, type Quality, type Shape } from './presets';
import { tilesFor, Earth } from './earth';
import { Player } from './player';
import { buildTimeline } from './timeline';
import type { Trip } from './trip';
import type { Photo } from './types';
import type { Packed } from './viewer';

const FPS = 30;
type Progress = (k: number) => void;
export interface Made { blob: Blob; name: string }
const fileName = (title: string, ext: string) => (title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'Trip') + '.' + ext;

export async function makeVideo(trip: Trip, o: { quality: Quality; shape: Shape; speed: number; plain: boolean }, progress: Progress, signal: AbortSignal): Promise<Made> {
  const tl = buildTimeline(trip.stops), seconds = tl.dur / o.speed, { width, height } = frameSize(o.quality, o.shape), { bitrate } = plan(seconds, o.quality);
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
    player.set(trip.stops, tl, trip.title);
    const source = new CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 4 });
    output.addVideoTrack(source, { frameRate: FPS });
    await output.start();
    const frames = Math.floor(seconds * FPS);
    let rested = performance.now();
    for (let i = 0; i < frames; i++) {
      if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      await player.still((i / FPS) * o.speed);
      await source.add(i / FPS, 1 / FPS);
      // Hand the page a moment now and then, or Cancel would never be heard.
      if (performance.now() - rested > 120) { progress((i + 1) / frames); await new Promise(ok => setTimeout(ok)); rested = performance.now(); }
    }
    await output.finalize();
    return { blob: new Blob([target.buffer!], { type: mp4 ? 'video/mp4' : 'video/webm' }), name: fileName(trip.title, mp4 ? 'mp4' : 'webm') };
  } catch (e) {
    if (output.state !== 'finalized') await output.cancel().catch(() => {});
    throw e;
  } finally { player.dispose(); }
}

const PAGE_MB = 20;
export const shownCount = (trip: Trip) => trip.stops.reduce((n, s) => n + s.shown.length, 0);
/** Room for the photos is shared out, so more photos means lighter ones, not a bigger page. */
export const pageMb = (trip: Trip) => Math.min(PAGE_MB, shownCount(trip) * 0.16) + 5;

async function shrink(b: Blob, side: number, q: number): Promise<string> {
  const bmp = await createImageBitmap(b), k = Math.min(1, side / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const x = c.getContext('2d')!;
  x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  return c.toDataURL('image/jpeg', q);
}
const text = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error('Could not load ' + url); return r.text(); };

export async function makePage(trip: Trip, o: { speed: number; plain: boolean }, progress: Progress, signal: AbortSignal): Promise<Made> {
  const files: Packed['files'] = {}, names = new Map<Photo, string>();
  const room = (PAGE_MB * 1e6) / Math.max(1, shownCount(trip));
  const jobs: (() => Promise<void>)[] = [];
  for (const s of trip.stops) for (const { photo } of s.shown) {
    const name = 'p' + names.size;
    names.set(photo, name);
    jobs.push(async () => {
      if (!photo.view) return;
      for (const [side, q] of [[1280, 0.76], [1024, 0.7], [820, 0.62], [640, 0.55]]) { files[name] = await shrink(photo.view, side, q); if (files[name].length <= room) break; }
    });
  }
  if (!o.plain) {
    jobs.push(async () => { files['earth/world'] = await shrink(await Earth.source('world'), 4096, 0.72); });
    for (const t of new Set(trip.stops.flatMap(s => tilesFor(s.lat, s.lon)))) jobs.push(async () => { files['earth/' + t] = await shrink(await Earth.source(t), 512, 0.68); });
  }
  for (const [i, job] of jobs.entries()) { if (signal.aborted) throw new DOMException('Cancelled', 'AbortError'); await job(); progress(i / jobs.length); }
  const packed: Packed = {
    title: trip.title, speed: o.speed, plain: o.plain, files,
    // Two decimals is about a kilometre: enough for a globe, not enough to find a front door.
    stops: trip.stops.map(s => ({ name: s.name, country: s.country, dates: s.dates, lat: +s.lat.toFixed(2), lon: +s.lon.toFixed(2), count: s.photos.length, shown: s.shown.filter(x => files[names.get(x.photo)!]).map(x => ({ file: names.get(x.photo)!, aspect: +x.photo.aspect.toFixed(3), size: x.size })) })).filter(s => s.shown.length),
  };
  const script = await text('./assets/viewer.js'), esc = trip.title.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>${esc}</title><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#0a1a38;overflow:hidden}canvas{position:fixed;inset:0;width:100%;height:100%}#hint{position:fixed;right:14px;top:14px;min-height:44px;padding:8px 16px;font:600 16px system-ui,sans-serif;background:#fff;color:#0b1c33;border:0;border-radius:6px;cursor:pointer;transition:opacity .4s}.quiet{cursor:none}.quiet #hint{opacity:0}</style>
<canvas aria-label="${esc}"></canvas><button id="hint">Full screen</button>
<script type="application/json" id="trip">${JSON.stringify(packed).replace(/</g, '\\u003c')}</script>
<script>${script.replace(/<\/script/gi, '<\\/script')}</script></html>`;
  return { blob: new Blob([html], { type: 'text/html' }), name: fileName(trip.title, 'html') };
}
