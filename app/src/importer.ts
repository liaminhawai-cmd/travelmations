// @ts-ignore: the full build has no separate types
import exifr from 'exifr/dist/full.esm.mjs';
import { HOUR, parseExifDate, parseFilename, parseOffset, zoneFromLon } from './dates';
import { each } from './images';
import type { Photo } from './types';

export interface Found { file: File; path: string }
const IMAGE = /\.(jpe?g|png|webp|gif|avif|hei[cf]|tiff?|bmp)$/i;
const MOVIE = /\.(mov|mp4|m4v|avi|3gp|mkv|webm)$/i;
const RAW = /\.(dng|cr[23]|nef|arw|orf|rw2|raf)$/i;

/** Everything dropped on the page, with folders opened all the way down. */
export async function fromDrop(dt: DataTransfer): Promise<Found[]> {
  // Entries must be taken before the first await: the browser empties the list after the event.
  const entries = [...dt.items].filter(i => i.kind === 'file').map(i => i.webkitGetAsEntry?.() ?? i.getAsFile());
  const out: Found[] = [];
  const walk = async (e: FileSystemEntry): Promise<void> => {
    if (e.name.startsWith('.')) return;
    if (e.isFile) {
      const file = await new Promise<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no)).catch(() => null);
      if (file) out.push({ file, path: e.fullPath });
      return;
    }
    const reader = (e as FileSystemDirectoryEntry).createReader();
    // Chrome hands over at most 100 at a time, so keep asking until it is empty.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no)).catch(() => []);
      if (!batch.length) break;
      await Promise.all(batch.map(walk));
    }
  };
  await Promise.all(entries.map(e => (!e ? undefined : e instanceof File ? void out.push({ file: e, path: e.name }) : walk(e))));
  return out;
}
export const fromInput = (files: FileList): Found[] => [...files].filter(f => !f.name.startsWith('.')).map(file => ({ file, path: file.webkitRelativePath || file.name }));

const ok = (lat: unknown, lon: unknown): [number, number] | null =>
  typeof lat === 'number' && typeof lon === 'number' && isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (Math.abs(lat) > 0.0001 || Math.abs(lon) > 0.0001) ? [lat, lon] : null;

interface Sidecar { utc: number | null; at: [number, number] | null }
const dir = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);

/** Google Takeout keeps dates and places in a .json next to each photo. */
async function readSidecars(found: Found[]) {
  const map = new Map<string, Sidecar>();
  await each(found.filter(f => /\.json$/i.test(f.path) && f.file.size < 200_000), 8, async f => {
    try {
      const j = JSON.parse(await f.file.text());
      if (!j.title || !j.photoTakenTime) return;
      const g = [j.geoDataExif, j.geoData].map(g => ok(g?.latitude, g?.longitude)).find(Boolean) ?? null;
      map.set(dir(f.path) + j.title, { utc: +j.photoTakenTime.timestamp * 1000 || null, at: g });
    } catch { /* not a sidecar */ }
  });
  return map;
}

export interface ReadResult { photos: Photo[]; repeats: number; movies: number; raw: number }

export async function readPhotos(found: Found[], have: Set<string>, progress: (done: number, total: number) => void): Promise<ReadResult> {
  const sidecars = await readSidecars(found);
  const images: Found[] = [];
  let repeats = 0, movies = 0, raw = 0, done = 0;
  const seen = new Set(have);
  for (const f of found) {
    if (MOVIE.test(f.path)) movies++;
    else if (RAW.test(f.path)) raw++;
    if (!IMAGE.test(f.path) && !(f.file.type.startsWith('image/') && !RAW.test(f.path) && !/svg/.test(f.file.type))) continue;
    const id = `${f.file.name}-${f.file.size}`;
    if (seen.has(id)) { repeats++; continue; }
    seen.add(id);
    images.push(f);
  }
  const photos: Photo[] = [];
  const offsets: { wall: number; off: number }[] = [];
  const unsure: Photo[] = [];
  await each(images, 8, async f => {
    const p: Photo = {
      id: `${f.file.name}-${f.file.size}`, name: f.file.name, t: null, wall: null, precision: 'exact', timeSource: null,
      lat: null, lon: null, placeSource: null, modified: f.file.lastModified, aspect: 1.5, score: 0, hash: '', file: f.file,
    };
    const x = await readExif(f.file, {
      tiff: true, exif: true, gps: true, reviveValues: false, mergeOutput: true,
      pick: ['DateTimeOriginal', 'CreateDate', 'DateTimeDigitized', 'OffsetTimeOriginal', 'OffsetTime', 'GPSLatitude', 'GPSLongitude', 'GPSLatitudeRef', 'GPSLongitudeRef', 'GPSDateStamp', 'GPSTimeStamp'],
    });
    const side = sidecars.get(dir(f.path) + f.file.name);
    let at = ok(x.latitude, x.longitude);
    if (at) p.placeSource = 'exif';
    else if (side?.at) { at = side.at; p.placeSource = 'sidecar'; }
    if (at) [p.lat, p.lon] = at;

    const wall = parseExifDate(x.DateTimeOriginal) ?? parseExifDate(x.CreateDate) ?? parseExifDate(x.DateTimeDigitized);
    const named = parseFilename(f.file.name);
    if (wall !== null) {
      p.wall = wall; p.timeSource = 'exif';
      const off = parseOffset(x.OffsetTimeOriginal ?? x.OffsetTime) ?? gpsOffset(wall, x.GPSDateStamp, x.GPSTimeStamp);
      if (off !== null) offsets.push({ wall, off });
      if (off !== null) p.t = wall - off;
      else if (p.lon !== null) p.t = wall - zoneFromLon(p.lon);
      else unsure.push(p);
    } else if (side?.utc) {
      p.t = side.utc; p.timeSource = 'sidecar';
      p.wall = side.utc + (p.lon !== null ? zoneFromLon(p.lon) : 0);
    } else if (named) {
      p.wall = named.wall; p.precision = named.precision; p.timeSource = 'filename';
      if (p.lon !== null) p.t = p.wall - zoneFromLon(p.lon); else unsure.push(p);
    }
    photos.push(p);
    if (++done % 5 === 0 || done === images.length) progress(done, images.length);
  });
  // Clock time but no zone: use the zone of the photo taken closest to it.
  offsets.sort((a, b) => a.wall - b.wall);
  for (const p of unsure) {
    let lo = 0, hi = offsets.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (offsets[m].wall < p.wall!) lo = m + 1; else hi = m; }
    const a = offsets[lo - 1], b = offsets[lo], best = !a ? b : !b ? a : p.wall! - a.wall <= b.wall - p.wall! ? a : b;
    p.t = p.wall! - (best?.off ?? 0);
  }
  return { photos, repeats, movies, raw };
}

/** exifr misses the metadata in some HEIC layouts, so find the block by its signature and read that. */
async function readExif(file: File, options: object): Promise<any> {
  const x = await exifr.parse(file, options).catch(() => null);
  if (x && (x.DateTimeOriginal || x.latitude !== undefined || x.CreateDate)) return x;
  if (!/\.(hei[cf]|avif|webp|png)$/i.test(file.name)) return x ?? {};
  const bytes = new Uint8Array(await file.arrayBuffer());
  for (let i = 0; i < bytes.length - 8; i++) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2], d = bytes[i + 3];
    if (!((a === 0x4d && b === 0x4d && c === 0 && d === 42) || (a === 0x49 && b === 0x49 && c === 42 && d === 0))) continue;
    const y = await exifr.parse(bytes.slice(i, i + 131072).buffer, options).catch(() => null);
    if (y && (y.DateTimeOriginal || y.latitude !== undefined)) return y;
  }
  return x ?? {};
}

/** GPS time is UTC, so clock minus GPS, to the nearest quarter hour, is the zone. */
export function gpsOffset(wall: number, date: unknown, time: unknown): number | null {
  if (typeof date !== 'string' || !time) return null;
  const parts = typeof time === 'string' ? time.split(':').map(Number) : Array.from(time as ArrayLike<number>);
  const utc = parseExifDate(`${date} ${parts.slice(0, 3).map(n => String(Math.floor(n)).padStart(2, '0')).join(':')}`);
  if (utc === null) return null;
  const off = Math.round((wall - utc) / (HOUR / 4)) * (HOUR / 4);
  return Math.abs(off) <= 14 * HOUR ? off : null;
}
