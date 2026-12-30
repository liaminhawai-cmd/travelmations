import { areaAt, crossed, decodeAreas, outline, type Area, type Areas, type Pass, type Within } from './areas';
import { decode, evenly, findRoute, lineKm, type Line, type Network } from './network';
import type { Mode } from './types';

type At = { lat: number; lon: number };
export type Job = { id: number; base: string } & ({ mode: Mode; a: At; b: At } | { within: At } | { over: Line });

const files = new Map<string, Promise<unknown>>();
/** Fetched and unpacked once, on first use. */
function open<T>(url: string, read: (b: Uint8Array) => T): Promise<T> {
  if (!files.has(url)) {
    const job = fetch(url).then(async r => {
      if (!r.ok) throw new Error(String(r.status));
      return read(new Uint8Array(await new Response(r.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()));
    });
    job.catch(() => files.delete(url));
    files.set(url, job);
  }
  return files.get(url) as Promise<T>;
}
onmessage = async (e: MessageEvent<Job>) => {
  const j = e.data;
  try {
    if ('over' in j) {
      const [states, towns] = await Promise.all([open<Areas>(j.base + 'states.bin', decodeAreas), open<Areas>(j.base + 'towns.bin', decodeAreas)]);
      const km = lineKm(j.over), n = Math.max(2, Math.min(6000, Math.round(km))), step = km / n, line = evenly(j.over, n);
      const pass = (a: Areas, name: string, least: number, town?: boolean): Pass[] => crossed(a, line, step, least).map(c => ({ area: { id: name + c.i, polys: outline(a, c.i) }, town, at: c.at, lon: c.lon, lat: c.lat }));
      postMessage({ id: j.id, result: [...pass(states, 's', 5), ...pass(towns, 't', 1.5, true)] });
    } else if ('within' in j) {
      const [states, towns] = await Promise.all([open<Areas>(j.base + 'states.bin', decodeAreas), open<Areas>(j.base + 'towns.bin', decodeAreas)]);
      const area = (a: Areas, name: string, slack: number): Area | undefined => { const i = areaAt(a, j.within.lon, j.within.lat, slack); return i < 0 ? undefined : { id: name + i, polys: outline(a, i) }; };
      postMessage({ id: j.id, result: { state: area(states, 's', 30), town: area(towns, 't', 6) } satisfies Within });
    } else postMessage({ id: j.id, result: findRoute(await open<Network>(j.base + (j.mode === 'train' ? 'rails.bin' : 'roads.bin'), decode), j.mode, j.a, j.b) });
  } catch { postMessage({ id: j.id, failed: true }); }
};
