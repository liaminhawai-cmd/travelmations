import type { Area, Within } from './areas';
import type { Line } from './network';
import type { Stop } from './types';

/** Looks up what the map needs for a trip: the ways between stops, and the town and state around each. All on this device. */
const known = new Map<string, unknown>(), waiting = new Map<number, (r: { result?: unknown; failed?: boolean }) => void>(), asked = new Map<string, Promise<void>>(), areas = new Map<string, Area>();
let worker: Worker | null = null, n = 0;

function ask(key: string, job: object): Promise<void> {
  if (!asked.has(key)) asked.set(key, new Promise(done => {
    worker ??= Object.assign(new Worker(new URL('./network.worker.ts', import.meta.url), { type: 'module' }), {
      onmessage: (e: MessageEvent) => { waiting.get(e.data.id)?.(e.data); waiting.delete(e.data.id); },
      onerror: () => { for (const f of waiting.values()) f({ failed: true }); waiting.clear(); },
    });
    waiting.set(++n, r => { if (r.failed) asked.delete(key); else known.set(key, r.result ?? null); done(); });
    worker.postMessage({ id: n, base: new URL('earth/', document.baseURI).href, ...job });
  }));
  return asked.get(key)!;
}
/** One copy of each outline, however many stops are inside it. */
const one = (a?: Area) => { if (a && !areas.has(a.id)) areas.set(a.id, a); return a && areas.get(a.id); };

/** Fills in each stop's path and surroundings. Returns null if all were already known, else a promise for the rest. */
export function plot(stops: Stop[]): Promise<void> | null {
  const jobs: Promise<void>[] = [];
  const get = (key: string, job: object, fill: () => void) => { if (known.has(key)) fill(); else jobs.push(ask(key, job).then(fill)); };
  stops.forEach((b, i) => {
    const here = `${b.lat.toFixed(3)},${b.lon.toFixed(3)}`, at = (s: Stop) => ({ lat: s.lat, lon: s.lon }), a = stops[i - 1];
    get(here, { within: at(b) }, () => { const w = known.get(here) as Within | undefined; if (w) b.within = { state: (w.state = one(w.state)), town: (w.town = one(w.town)) }; });
    if (!a || b.by === 'plane' || b.by === 'none' || b.traced) return;
    const key = `${b.by},${a.lat.toFixed(3)},${a.lon.toFixed(3)},${here}`;
    get(key, { mode: b.by, a: at(a), b: at(b) }, () => { const l = known.get(key) as Line | null | undefined; b.path = l ?? undefined; b.pathless = l === null; });
  });
  return jobs.length ? Promise.all(jobs).then(() => {}) : null;
}
