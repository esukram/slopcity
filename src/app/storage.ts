import type { City } from "../sim/city.ts";
import { yearOf } from "../sim/city.ts";
import { deserialise, serialise } from "../sim/save.ts";

const DB = "slop-city";
const STORE = "cities";
const AUTO = "auto:";
export const autosaveId = (c: City): string => `${AUTO}${c.origin}`;
export const manualId = (c: City): string => `city:${c.origin}`;
export const isAutosave = (id: string): boolean => id.startsWith(AUTO);

export interface SaveInfo {
  id: string;
  name: string;
  year: number;
  people: number;
  savedAt: number;
}
interface SaveRecord extends SaveInfo {
  data: Uint8Array<ArrayBuffer>;
}

const request = <T>(r: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

async function open(): Promise<IDBDatabase> {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
  return request(r);
}

async function squeeze(
  bytes: Uint8Array<ArrayBuffer>,
  stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

export const pack = (c: City): Promise<Uint8Array<ArrayBuffer>> => squeeze(serialise(c), new CompressionStream("gzip"));

export async function unpack(bytes: Uint8Array<ArrayBuffer>): Promise<City> {
  const isGzip = bytes[0] === 0x1f && bytes[1] === 0x8b;
  let raw = bytes;
  if (isGzip) {
    try {
      raw = await squeeze(bytes, new DecompressionStream("gzip"));
    } catch {
      throw new Error("The city file is damaged");
    }
  }
  return deserialise(raw);
}

export async function save(c: City, id: string): Promise<void> {
  // Serialise first: the city keeps changing while compression runs.
  const info: SaveInfo = { id, name: c.name, year: yearOf(c), people: c.stats.people, savedAt: Date.now() };
  const data = await pack(c);
  const db = await open();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).put({ ...info, data } satisfies SaveRecord);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  db.close();
}

export async function list(): Promise<SaveInfo[]> {
  const db = await open();
  const all = (await request(db.transaction(STORE).objectStore(STORE).getAll())) as SaveRecord[];
  db.close();
  return all.map(({ data: _, ...info }) => info).sort((a, b) => b.savedAt - a.savedAt);
}

export async function load(id: string): Promise<City> {
  const db = await open();
  const record = (await request(db.transaction(STORE).objectStore(STORE).get(id))) as SaveRecord | undefined;
  db.close();
  if (!record) throw new Error("This city no longer exists");
  return unpack(record.data);
}

export async function remove(id: string): Promise<void> {
  const db = await open();
  await request(db.transaction(STORE, "readwrite").objectStore(STORE).delete(id));
  db.close();
}

export async function exportFile(c: City): Promise<void> {
  const url = URL.createObjectURL(new Blob([await pack(c)], { type: "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${c.name.replace(/[^\p{L}\p{N}]+/gu, "-")}-${yearOf(c)}.slopcity`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function importFile(file: File): Promise<City> {
  return unpack(new Uint8Array(await file.arrayBuffer()));
}

/** Asks the browser not to evict saves. Returns whether it agreed. */
export async function keepStorage(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  return (await navigator.storage.persisted()) || navigator.storage.persist();
}
