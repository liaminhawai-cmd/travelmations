import { easePolyInOut } from 'd3-ease';
import { geoInterpolate } from 'd3-geo';
import type { Camera } from './earth';
import { RAD, angle, centre, clamp } from './geo';
import { UNFOLD, segAt, type Timeline } from './timeline';
import { NORMAL, times, type Tune } from './tune';
import type { Rect } from './collage';
import type { Stop } from './types';

/** The part of the world to show flat: its middle, and how many degrees across and down. */
export interface Fit { lon: number; lat: number; x: number; y: number }
export interface Guide {
  /** Where to look on a leg that follows a line, and how far that line strays from its start, in radians. */
  follow(leg: number, u: number): { lat: number; lon: number } | null; stray(leg: number): number;
  fit(stop: number): Fit;
}

/** Where things go on a screen of a given shape. */
export interface Layout { w: number; h: number; wide: boolean; R: number; free: [number, number]; pinned: [number, number]; stage: Rect }
export function layout(w: number, h: number, bottom: number): Layout {
  const H = h - bottom, wide = w > H * 1.02;
  return {
    w, h, wide, R: Math.min(w, H) * 0.41, free: [w / 2, H * 0.52],
    pinned: wide ? [w * 0.175, H * 0.46] : [w / 2, H * 0.17],
    stage: wide ? { x: w * 0.36, y: 60, w: w * 0.64 - 28, h: H - 76 } : { x: 12, y: H * 0.36, w: w - 24, h: H * 0.64 - 10 },
  };
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** Eases in and out. The higher the power, the longer it hangs back and the harder it then goes. */
const power = (snap = 0.5) => 3 * times(snap, 1.7);
const ramp = (x: number, a: number, b: number, e = 3) => easePolyInOut.exponent(e)(clamp((x - a) / (b - a), 0, 1));

/** Out and back again: 0 at both ends, 1 in the middle. Smooth is softer at the ends, snappy whips across and stays longer. */
function swell(k: number, p: number, snap: number) {
  const s = Math.max(0, Math.sin(Math.PI * k)) ** (snap < 0.5 ? lerp(2, p, snap * 2) : p), e = 1 + 1.6 * Math.max(0, snap - 0.5);
  return s ** e / (s ** e + (1 - s) ** e);
}

/** Zoom at each stop: close enough to feel there, wide enough to keep a neighbour or two in reach. */
export function stopZooms(stops: Stop[], quick = false, stray: (leg: number) => number = () => 0, tune: Tune = NORMAL) {
  const more = times(tune.close, 2.6);
  // Hopping along, the view must already be wide enough for the next leg, and never lurch.
  if (quick) return stops.map((_, i) => clamp(0.35 / Math.max(0.02, i ? stray(i - 1) : 0, i < stops.length - 1 ? stray(i) : 0) * more, 1, 24));
  return stops.map((s, i) => {
    const near = [stops[i - 1], stops[i + 1]].filter(Boolean).map(o => angle(s.lat, s.lon, o.lat, o.lon));
    return clamp(clamp(0.6 / Math.max(0.01, Math.min(...near, 1)), 2.2, 24) * more, 1.1, 48);
  });
}

export function cameraAt(stops: Stop[], zooms: number[], tl: Timeline, t: number, L: Layout, guide?: Guide): Camera {
  const seg = segAt(tl, t), k = clamp((t - seg.t0) / seg.dur, 0, 1);
  const all = centre(stops), span = Math.max(...stops.map(s => angle(all.lat, all.lon, s.lat, s.lon)));
  const wideZoom = clamp(0.92 / Math.sin(Math.min(Math.PI / 2, span * 1.15 + 0.12)), 1, 4);
  const make = (lat: number, lon: number, z: number, pin: number): Camera =>
    ({ lat: clamp(lat, -80, 80), lon, R: L.R * z, cx: lerp(L.free[0], L.pinned[0], pin), cy: lerp(L.free[1], L.pinned[1], pin) });

  const { pull, snap } = tl.tune ?? NORMAL, e3 = power(snap);
  /** Past the middle, further out than it takes to see the whole leg. */
  const part = Math.min(1, 0.35 + 1.3 * pull), beyond = Math.max(0, 2 * pull - 1) * Math.log(1.9);
  /** Hopping along, the globe only moves aside for photos. */
  const aside = (i: number) => (tl.quick && !stops[i]?.shown.length ? 0 : 1);

  if (seg.kind === 'intro') {
    const e = ramp(k, 0.3, 1), s = stops[0];
    const p = geoInterpolate([all.lon - 60 * (1 - ramp(k, 0, 0.7)), all.lat * 0.6], [s.lon, s.lat])(e);
    return make(p[1], p[0], Math.exp(lerp(Math.log(wideZoom), Math.log(zooms[0]), e)), ramp(k, 0.45, 1) * aside(0));
  }
  if (seg.kind === 'stop') {
    const s = stops[seg.stop];
    return make(s.lat, s.lon, zooms[seg.stop], aside(seg.stop));
  }
  if (seg.kind === 'fly') {
    const a = stops[seg.from], b = stops[seg.to], d = angle(a.lat, a.lon, b.lat, b.lon), u = flight(k, snap);
    const way = guide?.follow(seg.from, u) ?? null, p = way ? [way.lon, way.lat] : geoInterpolate([a.lon, a.lat], [b.lon, b.lat])(u);
    const least = Math.log(0.62), out = (z: number) => Math.min(z, Math.max(least, z - beyond));
    if (tl.quick) { const e = ramp(k, 0, 1, e3), z = lerp(Math.log(zooms[seg.from]), Math.log(zooms[seg.to]), e); return make(p[1], p[0], Math.exp(lerp(z, out(z), swell(k, 1.3, snap))), lerp(aside(seg.from), aside(seg.to), e)); }
    const z = Math.log(lerp(zooms[seg.from], zooms[seg.to], k));
    // Planes pull back to take in the arc. On the ground, move in until the road fills the view.
    const top = way ? Math.log(clamp(2.1 / Math.max(d, guide!.stray(seg.from) * 0.8), 1.6, 40)) : Math.min(z, Math.log(clamp(1.5 / d, 1, 14)));
    return make(p[1], p[0], Math.exp(lerp(z, out(lerp(z, top, part)), swell(k, way ? 0.7 : 1.3, snap))), 1 - ramp(k, 0, 0.35, e3) + ramp(k, 0.65, 1, e3));
  }
  if (seg.kind === 'unfold') {
    const t0 = t - seg.t0, a = ramp(t0, 0, UNFOLD) - (seg.last ? 0 : ramp(t0, seg.dur - UNFOLD, seg.dur)), f = guide?.fit(seg.stop) ?? { lon: 150, lat: 0, x: 360, y: 180 };
    const s = stops[seg.stop], from = seg.last ? make(all.lat, all.lon + 14, wideZoom, 0) : make(s.lat, s.lon, zooms[seg.stop], aside(seg.stop));
    const p = geoInterpolate([from.lon, from.lat], [f.lon, f.lat])(a), H = L.free[1] / 0.52, flat = Math.min((L.w * 0.96) / (f.x * RAD), (H * 0.82) / (f.y * RAD));
    const R = Math.exp(lerp(Math.log(from.R), Math.log(flat), a));
    return { lat: p[1] * (1 - a), lon: p[0], R, cx: lerp(from.cx, L.w / 2, a), cy: lerp(from.cy, H / 2, a) + a * R * p[1] * RAD, flat: a };
  }
  const s = stops.at(-1)!, e = ramp(k, 0, 0.55);
  const p = geoInterpolate([s.lon, s.lat], [all.lon, all.lat])(e);
  return make(p[1], p[0] + 14 * ramp(k, 0.3, 1), Math.exp(lerp(Math.log(zooms.at(-1)!), Math.log(wideZoom), e)), (1 - e) * aside(stops.length - 1));
}
export const flight = (k: number, snap?: number) => ramp(k, 0.06, 0.97, power(snap));

/** How far round is still in front when the globe is partly opened out. */
export const edge = (a: number, lat = 0) => { const c = a / Math.max(1e-6, (1 - a) * Math.cos(lat)); return c >= 1 ? Math.PI : Math.acos(-c); };

/** Orthographic projection by hand, because the route needs height above the ground. z is towards the viewer. */
export function project(cam: Camera, lat: number, lon: number, alt = 0) {
  const r = Math.PI / 180, f = lat * r, l = (lon - cam.lon) * r, f0 = cam.lat * r;
  const x = Math.cos(f) * Math.sin(l), y = Math.sin(f) * Math.cos(f0) - Math.cos(f) * Math.cos(l) * Math.sin(f0);
  const z = Math.sin(f) * Math.sin(f0) + Math.cos(f) * Math.cos(l) * Math.cos(f0), k = cam.R * (1 + alt), a = cam.flat ?? 0;
  if (a > 0.001) {
    const lon2 = Math.atan2(x, z), lat2 = Math.asin(clamp(y, -1, 1)), seen = Math.abs(lon2) < edge(a, lat2);
    return { x: cam.cx + (1 - a) * x * k + a * lon2 * cam.R, y: cam.cy - (1 - a) * y * k - a * lat2 * cam.R, z: seen ? Math.max(z, a) : -1, seen };
  }
  return { x: cam.cx + x * k, y: cam.cy - y * k, z, seen: z > 0 || Math.hypot(x, y) * (1 + alt) > 1 };
}
