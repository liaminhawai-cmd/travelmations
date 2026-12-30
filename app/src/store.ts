import type { Song } from './music';
import type { Person } from './people';
import type { Edits, Photo, Stop } from './types';

// Keeps the trip in this browser. Everything still works, minus the remembering, if storage is refused.
let db: Promise<IDBDatabase | null> | null = null;
function open() {
  return (db ??= new Promise(ok => {
    try {
      const r = indexedDB.open('travelmations', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('photos', { keyPath: 'id' }); r.result.createObjectStore('meta'); };
      r.onsuccess = () => ok(r.result);
      r.onerror = r.onblocked = () => ok(null);
    } catch { ok(null); }
  }));
}
async function tx<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const d = await open();
  if (!d) throw new Error('no storage');
  return new Promise((ok, no) => {
    const t = d.transaction(store, mode);
    const r = run(t.objectStore(store));
    t.oncomplete = () => ok(r ? r.result : undefined);
    t.onerror = t.onabort = () => no(t.error);
  });
}
/** Set once a write fails (private window, disk full), so the app can say so. */
export let storageFailed = false;
const guard = (p: Promise<unknown>) => p.then(() => {}, () => { storageFailed = true; });

export const savePhotos = (photos: Photo[]) => guard(tx('photos', 'readwrite', s => { for (const { file, ...p } of photos) if (p.view) s.put(p); }));
export const removePhotos = (ids: string[]) => guard(tx('photos', 'readwrite', s => { for (const id of ids) s.delete(id); }));
export const saveEdits = (e: Edits) => guard(tx('meta', 'readwrite', s => { s.put(e, 'edits'); }));
export async function load(): Promise<{ photos: Photo[]; edits: Edits | null }> {
  try {
    return { photos: (await tx<Photo[]>('photos', 'readonly', s => s.getAll())) ?? [], edits: (await tx<Edits>('meta', 'readonly', s => s.get('edits'))) ?? null };
  } catch { return { photos: [], edits: null }; }
}
/** The heavy part, their photos, is kept apart so that changing a name does not write it all again. */
export const savePeople = (list: Person[]) => guard(tx('meta', 'readwrite', s => { s.put(list.map(({ stops, ...p }) => p), 'people'); }));
export const saveStops = (p: Person) => guard(tx('meta', 'readwrite', s => { s.put(p.stops!.map(({ within, over, ...o }) => o), 'stops:' + p.id); }));
export const dropStops = (id: string) => guard(tx('meta', 'readwrite', s => { s.delete('stops:' + id); }));
export async function loadPeople(): Promise<Person[]> {
  try {
    const list = (await tx<Person[]>('meta', 'readonly', s => s.get('people'))) ?? [];
    return await Promise.all(list.map(async p => (p.life ? p : { ...p, stops: (await tx<Stop[]>('meta', 'readonly', s => s.get('stops:' + p.id))) ?? [] })));
  } catch { return []; }
}
export async function countPeople() { try { return ((await tx<Person[]>('meta', 'readonly', s => s.get('people'))) ?? []).length; } catch { return 0; } }
export const saveSongs = (songs: Song[]) => guard(tx('meta', 'readwrite', s => { s.put(songs, 'songs'); }));
export async function loadSongs(): Promise<Song[]> { try { return (await tx<Song[]>('meta', 'readonly', s => s.get('songs'))) ?? []; } catch { return []; } }
export async function savedEdits(): Promise<Edits | null> { try { return (await tx<Edits>('meta', 'readonly', s => s.get('edits'))) ?? null; } catch { return null; } }
export async function countSaved() { try { return (await tx<number>('photos', 'readonly', s => s.count())) ?? 0; } catch { return 0; } }
export const clear = () => guard(Promise.all([tx('photos', 'readwrite', s => { s.clear(); }), tx('meta', 'readwrite', s => { s.clear(); })]));
