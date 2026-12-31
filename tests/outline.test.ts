import { describe, expect, it } from 'vitest';
import { geoOrthographic, geoPath } from 'd3-geo';
import { bound } from '../app/src/geography';
import { outline } from '../app/src/outline';

const pen = () => { const at: [number, number][] = []; return { at, moveTo: (x: number, y: number) => { at.push([x, y]); }, lineTo: (x: number, y: number) => { at.push([x, y]); }, closePath: () => {}, beginPath: () => {}, arc: () => {} }; };
/** How far a point is from the nearest part of a line. */
const off = ([x, y]: number[], line: number[][]) => Math.min(...line.map((a, i) => { const b = line[(i + 1) % line.length], dx = b[0] - a[0], dy = b[1] - a[1], u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(a[0] + u * dx - x, a[1] + u * dy - y); }));

describe('quick outlines', () => {
  it.each([[140, -30], [120, -10], [150, -60]])('land where the map library puts them, seen from %i, %i', (lon, lat) => {
    // Long straight sides, which bend with the globe, and one crossing nothing awkward.
    const ring = [[129, -14], [141, -12], [141, -26], [129, -26], [129, -14]], s = { coords: [ring], ...bound(ring) }, cam = { lon, lat, R: 600, cx: 500, cy: 400 };
    const mine = pen(), theirs = pen();
    outline(mine, s, cam);
    geoPath(geoOrthographic().rotate([-lon, -lat]).translate([500, 400]).scale(600).precision(0.1), theirs as any)({ type: 'Polygon', coordinates: [ring] });
    expect(mine.at.length).toBeGreaterThan(20);
    for (const p of mine.at) expect(off(p, theirs.at)).toBeLessThan(0.6);
    for (const p of theirs.at) expect(off(p, mine.at)).toBeLessThan(0.6);
  });
  it('leaves a line open', () => {
    const line = [[0, 0], [10, 0], [10, 10]], p = pen();
    outline(p, { coords: line, ...bound(line) }, { lon: 5, lat: 5, R: 500, cx: 0, cy: 0 });
    expect(p.at.length).toBeGreaterThan(3);
    const [x, y] = p.at.at(-1)!, e = 5 * Math.PI / 180;
    expect(x).toBeCloseTo(500 * Math.cos(10 * Math.PI / 180) * Math.sin(e), 1);
    expect(y).toBeLessThan(0);
  });
});
