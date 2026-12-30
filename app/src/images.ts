import type { Photo } from './types';

const VIEW = 1440, THUMB = 240;
let worker: Worker | null = null, count = 0;
const waiting = new Map<number, { ok: (b: ImageBitmap) => void; no: (e: Error) => void }>();

async function decodeHeic(file: File): Promise<ImageBitmap> {
  if (!worker) {
    worker = new Worker(new URL('./heic.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = e => {
      const w = waiting.get(e.data.n);
      waiting.delete(e.data.n);
      if (e.data.bitmap) w?.ok(e.data.bitmap); else w?.no(new Error(e.data.error));
    };
    worker.onerror = () => { waiting.forEach(w => w.no(new Error('HEIC decoder failed to load'))); waiting.clear(); worker = null; };
  }
  const n = ++count, data = await file.arrayBuffer();
  return new Promise((ok, no) => { waiting.set(n, { ok, no }); worker!.postMessage({ n, data }, [data]); });
}

async function decode(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file);
  } catch (err) {
    if (/\.hei[cf]$/i.test(file.name) || /hei[cf]/.test(file.type)) return decodeHeic(file);
    throw err;
  }
}

/** Any picture at all, for cropping a face from. */
export const picture = (b: Blob, name: string) => decode(b instanceof File ? b : new File([b], name || 'picture.jpg', { type: b.type }));
/** A small copy for lists and pins. */
export async function small(b: Blob): Promise<Blob> { const bmp = await createImageBitmap(b), s = Math.min(1, THUMB / Math.min(bmp.width, bmp.height)), t = draw(bmp, bmp.width * s, bmp.height * s); bmp.close(); return jpeg(t.c, 0.75); }

function draw(src: CanvasImageSource, w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  const x = c.getContext('2d', { willReadFrequently: w <= 64 })!;
  x.imageSmoothingQuality = 'high';
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(src, 0, 0, c.width, c.height);
  return { c, x };
}
const jpeg = (c: HTMLCanvasElement, q: number) => new Promise<Blob>((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('No image'))), 'image/jpeg', q));

/** Rough quality (sharp, well exposed, not a document) and a fingerprint for spotting repeats. */
function judge(src: CanvasImageSource) {
  const { x } = draw(src, 64, 64);
  const d = x.getImageData(0, 0, 64, 64).data;
  const g = new Float32Array(4096);
  let mean = 0, colour = 0;
  for (let i = 0; i < 4096; i++) {
    const r = d[i * 4], gr = d[i * 4 + 1], b = d[i * 4 + 2];
    g[i] = r * 0.3 + gr * 0.59 + b * 0.11;
    mean += g[i] / 4096;
    colour += (Math.max(r, gr, b) - Math.min(r, gr, b)) / 4096;
  }
  let edge = 0;
  for (let y = 1; y < 63; y++) for (let i = y * 64 + 1; i < y * 64 + 63; i++) edge += Math.abs(4 * g[i] - g[i - 1] - g[i + 1] - g[i - 64] - g[i + 64]) / 3844;
  let hash = '';
  for (let y = 0; y < 8; y++) for (let i = 0; i < 8; i++) hash += g[(y * 8 + 4) * 64 + i * 7 + 3] > g[(y * 8 + 4) * 64 + i * 7 + 10] ? '1' : '0';
  const score = Math.min(1, edge / 30) + Math.min(1, colour / 70) - Math.abs(mean - 122) / 122;
  return { score, hash };
}

/** Makes the screen-size copy and the thumbnail, then lets go of the original. */
export function process(p: Photo, rank: boolean): Promise<void> {
  // Two imports can want the same photo at once. Both wait on the one job.
  let job = jobs.get(p);
  if (!job) jobs.set(p, (job = p.file ? resize(p, rank) : Promise.resolve()));
  return job;
}
const jobs = new WeakMap<Photo, Promise<void>>();

/** Past this many photos, only the likely picks get a screen-size copy: 20,000 of those would be gigabytes. */
export const LITE_ABOVE = 1500;
/** Makes the full screen-size copy of a photo that only had a small one. Needs the original still to hand. */
export async function upgrade(p: Photo): Promise<boolean> {
  if (!p.lite || !p.file) return false;
  p.lite = undefined;
  const { score, hash } = p;
  await resize(p, false).catch(() => { p.lite = true; });
  Object.assign(p, { score, hash });
  return !p.lite;
}

async function resize(p: Photo, rank: boolean) {
  const bmp = await decode(p.file!);
  p.aspect = bmp.width / bmp.height;
  const k = Math.min(1, (p.lite ? 480 : VIEW) / Math.max(bmp.width, bmp.height));
  const view = draw(bmp, bmp.width * k, bmp.height * k);
  bmp.close();
  const s = Math.min(1, THUMB / Math.min(view.c.width, view.c.height));
  const thumb = draw(view.c, view.c.width * s, view.c.height * s);
  // Later arrivals stay unranked, so finishing in the background never reshuffles what is on screen.
  if (rank) Object.assign(p, judge(thumb.c)); else p.score = -9;
  p.view = await jpeg(view.c, 0.84);
  p.thumb = await jpeg(thumb.c, 0.75);
  if (!p.lite) delete p.file;
}

export async function each<T>(items: T[], lanes: number, work: (item: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: lanes }, async () => { while (i < items.length) await work(items[i++]); }));
}
export const LANES = Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));

const urls = new Map<string, string>();
export function thumbUrl(p: Photo): string {
  if (!p.thumb) return '';
  let u = urls.get(p.id);
  if (!u) urls.set(p.id, (u = URL.createObjectURL(p.thumb)));
  return u;
}
export function forgetUrls() { urls.forEach(u => URL.revokeObjectURL(u)); urls.clear(); }
