import { easeCubicInOut } from 'd3-ease';
import { geoInterpolate } from 'd3-geo';
import type { Camera } from './earth';
import { angle, centre, clamp } from './geo';
import { segAt, type Timeline } from './timeline';
import type { Rect } from './collage';
import type { Stop } from './types';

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
const ramp = (x: number, a: number, b: number) => easeCubicInOut(clamp((x - a) / (b - a), 0, 1));

/** Zoom at each stop: close enough to feel there, wide enough to keep a neighbour or two in reach. */
export function stopZooms(stops: Stop[]) {
  return stops.map((s, i) => {
    const near = [stops[i - 1], stops[i + 1]].filter(Boolean).map(o => angle(s.lat, s.lon, o.lat, o.lon));
    return clamp(0.6 / Math.max(0.01, Math.min(...near, 1)), 2.2, 24);
  });
}

export function cameraAt(stops: Stop[], zooms: number[], tl: Timeline, t: number, L: Layout, follow?: (leg: number, u: number) => { lat: number; lon: number } | null): Camera {
  const seg = segAt(tl, t), k = clamp((t - seg.t0) / seg.dur, 0, 1);
  const all = centre(stops), span = Math.max(...stops.map(s => angle(all.lat, all.lon, s.lat, s.lon)));
  const wideZoom = clamp(0.92 / Math.sin(Math.min(Math.PI / 2, span * 1.15 + 0.12)), 1, 4);
  const make = (lat: number, lon: number, z: number, pin: number): Camera =>
    ({ lat: clamp(lat, -80, 80), lon, R: L.R * z, cx: lerp(L.free[0], L.pinned[0], pin), cy: lerp(L.free[1], L.pinned[1], pin) });

  if (seg.kind === 'intro') {
    const e = ramp(k, 0.3, 1), s = stops[0];
    const p = geoInterpolate([all.lon - 60 * (1 - ramp(k, 0, 0.7)), all.lat * 0.6], [s.lon, s.lat])(e);
    return make(p[1], p[0], Math.exp(lerp(Math.log(wideZoom), Math.log(zooms[0]), e)), ramp(k, 0.45, 1));
  }
  if (seg.kind === 'stop') {
    const s = stops[seg.stop];
    return make(s.lat, s.lon, zooms[seg.stop], 1);
  }
  if (seg.kind === 'fly') {
    const a = stops[seg.from], b = stops[seg.to], d = angle(a.lat, a.lon, b.lat, b.lon);
    const way = follow?.(seg.from, flight(k)), p = way ? [way.lon, way.lat] : geoInterpolate([a.lon, a.lat], [b.lon, b.lat])(flight(k));
    const z = Math.log(lerp(zooms[seg.from], zooms[seg.to], k));
    // Planes pull back to take in the arc. On the ground, move in until the road fills the view.
    const top = way ? Math.log(clamp(2.1 / d, 1.6, 40)) : Math.min(z, Math.log(clamp(1.5 / d, 1, 14)));
    return make(p[1], p[0], Math.exp(lerp(z, top, Math.sin(Math.PI * k) ** (way ? 0.7 : 1.3))), 1 - ramp(k, 0, 0.35) + ramp(k, 0.65, 1));
  }
  const s = stops.at(-1)!, e = ramp(k, 0, 0.55);
  const p = geoInterpolate([s.lon, s.lat], [all.lon, all.lat])(e);
  return make(p[1], p[0] + 14 * ramp(k, 0.3, 1), Math.exp(lerp(Math.log(zooms.at(-1)!), Math.log(wideZoom), e)), 1 - e);
}
export const flight = (k: number) => ramp(k, 0.06, 0.97);

/** Orthographic projection by hand, because the route needs height above the ground. z is towards the viewer. */
export function project(cam: Camera, lat: number, lon: number, alt = 0) {
  const r = Math.PI / 180, f = lat * r, l = (lon - cam.lon) * r, f0 = cam.lat * r;
  const x = Math.cos(f) * Math.sin(l), y = Math.sin(f) * Math.cos(f0) - Math.cos(f) * Math.cos(l) * Math.sin(f0);
  const z = Math.sin(f) * Math.sin(f0) + Math.cos(f) * Math.cos(l) * Math.cos(f0), k = cam.R * (1 + alt);
  return { x: cam.cx + x * k, y: cam.cy - y * k, z, seen: z > 0 || Math.hypot(x, y) * (1 + alt) > 1 };
}
