import { geoInterpolate } from 'd3-geo';
import type { Camera } from './earth';
import type { Shape } from './geography';

const RAD = Math.PI / 180;
/** Each ring as points on a ball one across, x, y and z in turn. Worked out once. */
const solid = new WeakMap<Shape, Float64Array[]>();
/** The longest step before the curve of the globe would show, in degrees. */
const STEP = 1.5;

function solidOf(s: Shape) {
  let rings = solid.get(s);
  if (!rings) {
    const of = typeof s.coords[0][0] === 'number' ? [s.coords as number[][]] : (s.coords as number[][][]);
    solid.set(s, (rings = of.map(ring => {
      const out: number[] = [], put = ([lon, lat]: number[]) => { const c = Math.cos(lat * RAD); out.push(c * Math.cos(lon * RAD), c * Math.sin(lon * RAD), Math.sin(lat * RAD)); };
      ring.forEach((p, i) => {
        const a = ring[i - 1], n = a ? Math.ceil(Math.max(Math.abs(p[1] - a[1]), Math.abs(((p[0] - a[0] + 540) % 360) - 180) * Math.cos(p[1] * RAD)) / STEP) : 1;
        if (n > 1) { const at = geoInterpolate(a as [number, number], p as [number, number]); for (let j = 1; j < n; j++) put(at(j / n)); }
        put(p);
      });
      return Float64Array.from(out);
    })));
  }
  return rings;
}

/** Adds an outline to the path. Only for ones wholly on the near side of a round globe: there is no trimming here, which is what makes it quick. */
export function outline(x: Pick<CanvasRenderingContext2D, 'moveTo' | 'lineTo' | 'closePath'>, s: Shape, cam: Camera) {
  const l = cam.lon * RAD, f = cam.lat * RAD, cl = Math.cos(l), sl = Math.sin(l), cf = Math.cos(f), sf = Math.sin(f), { R, cx, cy } = cam, area = typeof s.coords[0][0] !== 'number';
  for (const r of solidOf(s)) {
    let u = 0, v = 0;
    const end = r.length - 3;
    // A ring's last point is its first again.
    for (let i = 0; i <= (area ? end - 3 : end); i += 3) {
      const px = cx + R * (r[i + 1] * cl - r[i] * sl), py = cy - R * (r[i + 2] * cf - (r[i] * cl + r[i + 1] * sl) * sf);
      if (!i) x.moveTo(px, py);
      // Steps too small to see are left out.
      else if (i < end - 3 && Math.abs(px - u) + Math.abs(py - v) < 0.5) continue;
      else x.lineTo(px, py);
      u = px; v = py;
    }
    if (area) x.closePath();
  }
}
