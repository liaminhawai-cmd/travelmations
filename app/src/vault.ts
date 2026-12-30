/**
 * A journey kept in the public files but unreadable without its name and password.
 * Argon2id makes every guess slow and memory-hungry, so guessing by the million is expensive. AES-GCM does the rest.
 * Layout: 16 bytes of salt, 12 of nonce, then the encrypted, gzipped JSON.
 */
const plain = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

async function keyFor(name: string, password: string, salt: Uint8Array) {
  const { argon2id } = await import('hash-wasm');
  const raw = await argon2id({ password: `${plain(name)}\n${plain(password)}`, salt, parallelism: 1, iterations: 4, memorySize: 64 * 1024, hashLength: 32, outputType: 'binary' });
  return crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
const through = async (b: BlobPart, t: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(t as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)).arrayBuffer());

export async function seal(data: unknown, name: string, password: string): Promise<Uint8Array> {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const body = await through(JSON.stringify(data), new CompressionStream('gzip'));
  const shut = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(name, password, salt), body as BufferSource));
  const out = new Uint8Array(28 + shut.length);
  out.set(salt); out.set(iv, 16); out.set(shut, 28);
  return out;
}
/** Null if the name or the password is wrong. */
export async function unseal<T>(b: Uint8Array, name: string, password: string): Promise<T | null> {
  const key = await keyFor(name, password, b.slice(0, 16));
  let body: ArrayBuffer;
  try { body = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(16, 28) }, key, b.slice(28)); } catch { return null; }
  return JSON.parse(new TextDecoder().decode(await through(body, new DecompressionStream('gzip'))));
}
