import type { Song } from './music';
import type { Person } from './people';
import type { Edits, Photo } from './types';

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

/** Two people can both have the same photo, so each has their own copy of it. */
const keyed = (p: Photo) => (p.who ? `${p.who}/${p.id}` : p.id);
export const savePhotos = (photos: Photo[]) => guard(tx('photos', 'readwrite', s => { for (const { file, ...p } of photos) if (p.view) s.put({ ...p, id: keyed(p) }); }));
export const removePhotos = (photos: Photo[]) => guard(tx('photos', 'readwrite', s => { for (const p of photos) s.delete(keyed(p)); }));
/** Everyone's journey but the photos: the one being worked on, the rest, and where in the list it goes. */
export const saveLives = (edits: Edits, others: Person[], slot: number) => guard(tx('meta', 'readwrite', s => { s.put(edits, 'edits'); s.put(others.map(p => p.life), 'people'); s.put(slot, 'slot'); }));
const get = async <T>(key: string, or: T): Promise<T> => { try { return (await tx<T>('meta', 'readonly', s => s.get(key))) ?? or; } catch { return or; } };
export async function load(id: () => string): Promise<{ photos: Photo[]; edits: Edits | null; people: Person[]; slot: number }> {
  const edits = await get<Edits | null>('edits', null), me = edits?.me?.id ?? id(), raw = await get<any[]>('people', []);
  let photos: Photo[] = [];
  try { photos = (await tx<Photo[]>('photos', 'readonly', s => s.getAll())) ?? []; } catch { /* None, then. */ }
  // Kept from before there could be more than one person.
  const plain = photos.filter(p => !p.who);
  if (plain.length) { const moved = plain.map(p => ({ ...p, who: me })); await savePhotos(moved); if (!storageFailed) await guard(tx('photos', 'readwrite', s => { for (const p of plain) s.delete(p.id); })); }
  const of = new Map<string, Photo[]>();
  for (const p of photos) { const who = p.who ?? me; of.set(who, [...(of.get(who) ?? []), { ...p, who, id: p.who ? p.id.slice(p.who.length + 1) : p.id }]); }
  return { photos: of.get(me) ?? [], edits: edits && { ...edits, me: { ...edits.me, id: me } }, people: raw.filter(l => l?.me?.id).map(life => ({ life, photos: of.get(life.me.id) ?? [] })), slot: await get('slot', 0) };
}
export const countPeople = async () => (await get<any[]>('people', [])).filter(l => l?.me?.id).length;
export const savedEdits = () => get<Edits | null>('edits', null);
export const saveSongs = (songs: Song[]) => guard(tx('meta', 'readwrite', s => { s.put(songs, 'songs'); }));
export async function loadSongs(): Promise<Song[]> { try { return (await tx<Song[]>('meta', 'readonly', s => s.get('songs'))) ?? []; } catch { return []; } }
export async function countSaved() { try { return (await tx<number>('photos', 'readonly', s => s.count())) ?? 0; } catch { return 0; } }
export const clear = () => guard(Promise.all([tx('photos', 'readwrite', s => { s.clear(); }), tx('meta', 'readwrite', s => { s.clear(); })]));
