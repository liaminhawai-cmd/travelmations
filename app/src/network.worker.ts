import { decode, findRoute, type Network } from './network';
import type { Mode } from './types';

const nets = new Map<string, Promise<Network>>();
async function load(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(String(r.status));
  return decode(new Uint8Array(await new Response(r.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()));
}
onmessage = async (e: MessageEvent<{ id: number; url: string; mode: Mode; a: { lat: number; lon: number }; b: { lat: number; lon: number } }>) => {
  const { id, url, mode, a, b } = e.data;
  try {
    if (!nets.has(url)) nets.set(url, load(url));
    postMessage({ id, line: findRoute(await nets.get(url)!, mode, a, b) });
  } catch { nets.delete(url); postMessage({ id, failed: true }); }
};
