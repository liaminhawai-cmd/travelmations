import type { Line } from './network';
import type { Stop } from './types';

/** Finds the roads, rails and ferry lines a trip follows. All of it happens on this device. */
const known = new Map<string, Line | null>(), waiting = new Map<number, (r: { line?: Line | null; failed?: boolean }) => void>(), asked = new Map<string, Promise<void>>();
let worker: Worker | null = null, n = 0;

function ask(key: string, a: Stop, b: Stop): Promise<void> {
  if (!asked.has(key)) asked.set(key, new Promise(done => {
    worker ??= Object.assign(new Worker(new URL('./network.worker.ts', import.meta.url), { type: 'module' }), {
      onmessage: (e: MessageEvent) => { waiting.get(e.data.id)?.(e.data); waiting.delete(e.data.id); },
      onerror: () => { for (const f of waiting.values()) f({ failed: true }); waiting.clear(); },
    });
    waiting.set(++n, r => { if (r.failed) asked.delete(key); else known.set(key, r.line ?? null); done(); });
    worker.postMessage({ id: n, url: new URL(`earth/${b.by === 'train' ? 'rails' : 'roads'}.bin`, document.baseURI).href, mode: b.by, a: { lat: a.lat, lon: a.lon }, b: { lat: b.lat, lon: b.lon } });
  }));
  return asked.get(key)!;
}

/** Fills in each stop's path. Returns null if every one was already known, else a promise for the rest. */
export function plot(stops: Stop[]): Promise<void> | null {
  const jobs: Promise<void>[] = [];
  stops.forEach((b, i) => {
    const a = stops[i - 1];
    if (!a || b.by === 'plane' || b.by === 'none') return;
    const key = [b.by, a.lat.toFixed(3), a.lon.toFixed(3), b.lat.toFixed(3), b.lon.toFixed(3)].join();
    const fill = () => { b.path = known.get(key) ?? undefined; b.pathless = known.get(key) === null; };
    if (known.has(key)) fill(); else jobs.push(ask(key, a, b).then(fill));
  });
  return jobs.length ? Promise.all(jobs).then(() => {}) : null;
}
