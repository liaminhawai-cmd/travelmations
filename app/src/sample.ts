// A made-up trip with drawn pictures, for trying the app without photos of your own.
import { HOUR, DAY, zoneFromLon } from './dates';
import type { Photo } from './types';

type X = CanvasRenderingContext2D;
type Scene = 'city' | 'coast' | 'dunes' | 'peaks' | 'temple' | 'lake' | 'aurora';
export const PLACES: { lat: number; lon: number; day: number; n: number; scenes: Scene[] }[] = [
  { lat: 38.71, lon: -9.14, day: 0, n: 9, scenes: ['city', 'coast', 'city'] },
  { lat: 31.63, lon: -7.98, day: 5, n: 7, scenes: ['dunes', 'dunes', 'city'] },
  { lat: 27.71, lon: 85.32, day: 11, n: 11, scenes: ['peaks', 'temple', 'peaks'] },
  { lat: 35.01, lon: 135.77, day: 18, n: 14, scenes: ['temple', 'lake', 'temple', 'city'] },
  { lat: -45.03, lon: 168.66, day: 27, n: 10, scenes: ['lake', 'peaks', 'lake'] },
  { lat: -13.52, lon: -71.97, day: 36, n: 8, scenes: ['peaks', 'temple', 'dunes'] },
  { lat: 64.14, lon: -21.92, day: 44, n: 10, scenes: ['aurora', 'coast', 'aurora', 'peaks'] },
];
const SKIES = [['#ffd9a0', '#ee7f5b'], ['#bfe6f5', '#4b9cd3'], ['#ffe9c9', '#8fc1d4'], ['#f7b7a3', '#5b4b8a'], ['#d8eef0', '#7bb3c9']];

function rng(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }
const fill = (x: X, c: string | CanvasGradient, pts: [number, number][]) => { x.fillStyle = c; x.beginPath(); pts.forEach(p => x.lineTo(...p)); x.fill(); };
function fade(x: X, y0: number, y1: number, a: string, b: string) { const g = x.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, a); g.addColorStop(1, b); return g; }

function ridge(x: X, w: number, h: number, y: number, rise: number, c: string, r: () => number, sharp: boolean) {
  const pts: [number, number][] = [[0, h]], n = sharp ? 9 : 24, p = r() * 6;
  for (let i = 0; i <= n; i++) pts.push([(i / n) * w, sharp ? y - (i % 2 ? rise * (0.55 + r() * 0.45) : rise * r() * 0.35) : y - rise * (0.5 + 0.5 * Math.sin(p + i * 0.36))]);
  pts.push([w, h]);
  fill(x, c, pts);
  if (sharp) for (let i = 2; i < pts.length - 1; i++) if (i % 2 === 0) {
    const [px, py] = pts[i], [ax, ay] = pts[i - 1], [bx, by] = pts[i + 1], k = 0.3;
    fill(x, 'rgba(255,255,255,.82)', [[px, py], [px + (bx - px) * k, py + (by - py) * k], [px + (bx - px) * k * 0.4, py + (by - py) * k * 0.75], [px - (px - ax) * k * 0.3, py + (ay - py) * k * 1.05], [px - (px - ax) * k, py + (ay - py) * k]]);
  }
}
function paint(x: X, w: number, h: number, scene: Scene, seed: number) {
  const r = rng(seed * 7919 + 13);
  for (let i = 0; i < 5; i++) r();
  const [low, high] = scene === 'aurora' ? ['#1f5a6b', '#08142c'] : SKIES[Math.floor(r() * SKIES.length)];
  const land = h * (0.55 + r() * 0.12);
  x.fillStyle = fade(x, 0, land, high, low); x.fillRect(0, 0, w, h);
  if (scene !== 'aurora') { x.fillStyle = 'rgba(255,248,225,.92)'; x.beginPath(); x.arc(w * (0.2 + r() * 0.6), land * (0.3 + r() * 0.45), h * (0.05 + r() * 0.05), 0, 7); x.fill(); }
  if (scene === 'aurora') {
    for (let i = 0; i < 90; i++) { x.fillStyle = `rgba(255,255,255,${r() * 0.8})`; x.fillRect(r() * w, r() * land, 2, 2); }
    for (let b = 0; b < 3; b++) { const p = r() * 6, y = land * (0.2 + b * 0.18); for (let i = 0; i < w; i += 3) { const t = y + Math.sin(i / w * 7 + p) * h * 0.07; const g = x.createLinearGradient(0, t, 0, t + h * 0.3); g.addColorStop(0, 'rgba(120,255,190,0)'); g.addColorStop(0.3, 'rgba(120,255,190,.32)'); g.addColorStop(1, 'rgba(90,120,255,0)'); x.fillStyle = g; x.fillRect(i, t, 3, h * 0.3); } }
    ridge(x, w, h, land + h * 0.08, h * 0.16, '#0b1f33', r, true);
    x.fillStyle = '#071626'; x.fillRect(0, land + h * 0.14, w, h);
  } else if (scene === 'peaks' || scene === 'lake') {
    ridge(x, w, h, land, h * 0.36, '#7d93b8', r, true);
    ridge(x, w, h, land + h * 0.06, h * 0.2, '#4c6a8a', r, false);
    if (scene === 'lake') { x.fillStyle = fade(x, land + h * 0.05, h, '#8fd0da', '#1c6d8c'); x.fillRect(0, land + h * 0.05, w, h); x.fillStyle = 'rgba(255,255,255,.35)'; for (let i = 0; i < 26; i++) x.fillRect(r() * w, land + h * (0.08 + r() * 0.35), w * (0.03 + r() * 0.1), 3); }
    else ridge(x, w, h, land + h * 0.2, h * 0.16, '#2f5d4f', r, false);
  } else if (scene === 'dunes') {
    ['#f0b36a', '#e09449', '#c4702f'].forEach((c, i) => ridge(x, w, h, land + h * (0.06 + i * 0.13), h * 0.16, c, r, false));
  } else if (scene === 'coast') {
    x.fillStyle = fade(x, land, h, '#5fc3cf', '#0f5d86'); x.fillRect(0, land, w, h);
    fill(x, '#7c6a5a', [[w * 0.55, h], [w * 0.62, land - h * 0.12], [w * 0.8, land - h * 0.2], [w, land - h * 0.16], [w, h]]);
    fill(x, '#5b8a55', [[w * 0.6, land - h * 0.08], [w * 0.8, land - h * 0.2], [w, land - h * 0.16], [w, land - h * 0.07], [w * 0.78, land - h * 0.12]]);
    fill(x, '#fff', [[w * 0.25, land + h * 0.1], [w * 0.25, land - h * 0.09], [w * 0.33, land + h * 0.1]]);
    fill(x, '#c8452f', [[w * 0.2, land + h * 0.115], [w * 0.36, land + h * 0.115], [w * 0.33, land + h * 0.15], [w * 0.23, land + h * 0.15]]);
  } else if (scene === 'temple') {
    ridge(x, w, h, land + h * 0.06, h * 0.22, '#6f8f86', r, false);
    x.fillStyle = '#d9b98a'; x.fillRect(0, land + h * 0.2, w, h);
    const c = w * (0.35 + r() * 0.3), u = Math.min(w, h) * 0.13, tiers = 3 + Math.floor(r() * 3);
    let y = land + h * 0.24;
    for (let i = 0; i < tiers; i++) { const k = 1.5 - i * 0.22; x.fillStyle = i % 2 ? '#a5372b' : '#8c2f26'; x.fillRect(c - u * k * 0.7, y - u * 0.62, u * k * 1.4, u * 0.64); fill(x, '#33373f', [[c - u * k * 1.25, y - u * 0.56], [c - u * k * 0.65, y - u], [c + u * k * 0.65, y - u], [c + u * k * 1.25, y - u * 0.56]]); y -= u * 0.95; }
    fill(x, '#e3b04b', [[c - 5, y - u * 0.05], [c, y - u * 0.8], [c + 5, y - u * 0.05]]);
    for (let i = 0; i < 16; i++) { x.fillStyle = ['#e88f9c', '#f3b7bd', '#d6707f'][i % 3]; x.beginPath(); x.arc((i % 2 ? 0.92 : 0.08) * w + (r() - 0.5) * w * 0.3, land + h * (0.02 + r() * 0.2), h * (0.03 + r() * 0.05), 0, 7); x.fill(); }
  } else {
    ridge(x, w, h, land, h * 0.12, '#9fb4bf', r, false);
    for (let row = 0; row < 3; row++) for (let i = -1; i < 9; i++) {
      const bw = w / 7.5, bx = i * bw + (row * bw) / 2 + r() * 14, by = land + h * (row * 0.13) - h * r() * 0.12;
      x.fillStyle = ['#f6e7d2', '#f2c6a0', '#e9a58b', '#fbf3e4', '#c9dfe2'][Math.floor(r() * 5)]; x.fillRect(bx, by, bw * 0.94, h);
      fill(x, '#c1553a', [[bx - 4, by], [bx + bw * 0.47, by - h * 0.055], [bx + bw * 0.94 + 4, by]]);
      x.fillStyle = '#54708a'; for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) x.fillRect(bx + bw * (0.18 + a * 0.4), by + h * (0.035 + b * 0.075), bw * 0.18, h * 0.042);
    }
  }
}

export async function samplePhotos(): Promise<Photo[]> {
  const start = Date.UTC(2024, 8, 2, 8);
  const blob = (c: HTMLCanvasElement, q: number) => new Promise<Blob>(ok => c.toBlob(b => ok(b!), 'image/jpeg', q));
  const out: Photo[] = [];
  let k = 0;
  for (const pl of PLACES) for (let i = 0; i < pl.n; i++) {
    const seed = ++k, tall = seed % 3 === 0, w = tall ? 720 : 1080, h = tall ? 960 : 720, wall = start + pl.day * DAY + i * 7 * HOUR;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    paint(c.getContext('2d')!, w, h, pl.scenes[i % pl.scenes.length], seed);
    const t = document.createElement('canvas'); t.width = tall ? 240 : 360; t.height = tall ? 320 : 240;
    t.getContext('2d')!.drawImage(c, 0, 0, t.width, t.height);
    out.push({
      id: `sample-${seed}`, name: `Sample ${seed}.jpg`, wall, t: wall - zoneFromLon(pl.lon), precision: 'exact', timeSource: 'exif', placeSource: 'exif',
      lat: pl.lat + ((seed % 7) - 3) * 0.004, lon: pl.lon + ((seed % 5) - 2) * 0.004, modified: 0, aspect: w / h, score: (seed * 37 % 10) / 10, hash: '',
      view: await blob(c, 0.85), thumb: await blob(t, 0.75),
    });
  }
  return out;
}
