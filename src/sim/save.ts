import { CATALOGUE } from "./catalogue.ts";
import { type City, createCity, footprint } from "./city.ts";
import { inMap, TILES, tileAt, xOf, yOf } from "./grid.ts";
import { findBrokenTile } from "./terrain.ts";

/**
 * Save format: magic, version, then tagged chunks. Unknown tags are skipped and missing ones keep
 * their defaults, so older and newer versions can read each other as far as possible.
 */
const MAGIC = 0x4f534942; // "BISO"
const VERSION = 1;
enum Kind {
  json = 0,
  u8 = 1,
  u16 = 2,
  f32 = 3,
}

type Layer = Uint8Array | Uint16Array | Float32Array;
const isLayer = (v: unknown): v is Layer =>
  v instanceof Uint8Array || v instanceof Uint16Array || v instanceof Float32Array;
const kindOfLayer = (v: Layer): Kind =>
  v instanceof Uint8Array ? Kind.u8 : v instanceof Uint16Array ? Kind.u16 : Kind.f32;

export function serialise(c: City): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const chunks: { tag: Uint8Array; kind: Kind; body: Uint8Array }[] = [];
  for (const [key, value] of Object.entries(c)) {
    const body = isLayer(value)
      ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
      : encoder.encode(JSON.stringify(value));
    chunks.push({ tag: encoder.encode(key), kind: isLayer(value) ? kindOfLayer(value) : Kind.json, body });
  }
  const size = chunks.reduce((n, k) => n + 1 + k.tag.length + 1 + 4 + k.body.length, 12);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, VERSION, true);
  view.setUint32(8, chunks.length, true);
  let o = 12;
  for (const { tag, kind, body } of chunks) {
    out[o++] = tag.length;
    out.set(tag, o);
    o += tag.length;
    out[o++] = kind;
    view.setUint32(o, body.length, true);
    o += 4;
    out.set(body, o);
    o += body.length;
  }
  return out;
}

export function deserialise(bytes: Uint8Array): City {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 12 || view.getUint32(0, true) !== MAGIC) throw new Error("This is not a Slop City file");
  if (view.getUint32(4, true) > VERSION) throw new Error("This city comes from a newer version of Slop City");
  const blank = createCity(
    { name: "", difficulty: "easy", startYear: 1900, seed: 1 },
    { height: new Uint8Array(129 * 129), trees: new Uint8Array(TILES), stream: new Uint8Array(TILES) },
  );
  const target = blank as unknown as Record<string, unknown>;
  const decoder = new TextDecoder();
  let o = 12;
  const need = (n: number) => {
    if (o + n > bytes.length) throw new Error("The city file is damaged");
  };
  for (let i = view.getUint32(8, true); i > 0; i--) {
    need(1);
    const tagLength = bytes[o++];
    need(tagLength + 5);
    const tag = decoder.decode(bytes.subarray(o, o + tagLength));
    o += tagLength;
    const kind: Kind = bytes[o++];
    const length = view.getUint32(o, true);
    o += 4;
    need(length);
    const body = bytes.slice(o, o + length);
    o += length;
    if (!Object.hasOwn(blank, tag)) continue;
    const current = target[tag];
    if (isLayer(current)) {
      if (kind !== kindOfLayer(current) || length !== current.byteLength)
        throw new Error(`The city file is damaged (${tag})`);
      new Uint8Array(current.buffer).set(body);
    } else target[tag] = complete(current, JSON.parse(decoder.decode(body)));
  }
  // Added after the first version; older saves do not have it.
  for (const b of blank.buildings) if (b) b.riders ??= 0;
  validate(blank);
  return blank;
}

/** Fills in fields that an older or damaged file lacks. Lists and simple values are taken as they are. */
function complete(standard: unknown, value: unknown): unknown {
  const isRecord = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  if (!isRecord(standard)) return standard !== null && typeof value !== typeof standard ? standard : value;
  if (!isRecord(value)) return standard;
  return Object.fromEntries(
    Object.keys(standard).map((k) => [k, k in value ? complete(standard[k], value[k]) : standard[k]]),
  );
}

/** Rejects files that would break the simulation later: dangling references, impossible terrain or tunnels. */
function validate(c: City): void {
  const ensure = (ok: boolean, what: string) => {
    if (!ok) throw new Error(`The city file is damaged (${what})`);
  };
  const isTile = (t: number) => Number.isInteger(t) && t >= 0 && t < TILES;
  ensure(findBrokenTile(c.height) < 0, "terrain");
  ensure(Array.isArray(c.buildings) && c.buildings[0] === null, "buildings");
  let covered = 0;
  c.buildings.forEach((b, id) => {
    if (b === null) return;
    const type = CATALOGUE[b.type];
    ensure(type !== undefined && b.id === id && isTile(tileAt(b.x, b.y)) && inMap(b.x, b.y), "buildings");
    ensure(inMap(b.x + type.size - 1, b.y + type.size - 1), "buildings");
    for (const t of footprint(b.x, b.y, type.size)) ensure(c.building[t] === id, "buildings");
    covered += type.size ** 2;
  });
  ensure(c.building.reduce((n, id) => n + (id ? 1 : 0), 0) === covered, "buildings");
  for (const { a, b } of c.tunnels) {
    ensure(isTile(a) && isTile(b) && a !== b && (xOf(a) === xOf(b) || yOf(a) === yOf(b)), "tunnels");
  }
}

/** FNV-1a over the saved state, one 32-bit word at a time. Equal cities have equal hashes. */
export function hashCity(c: City): number {
  const bytes = serialise(c);
  const padded = new Uint8Array((bytes.length + 3) & ~3);
  padded.set(bytes);
  let h = 0x811c9dc5;
  for (const word of new Uint32Array(padded.buffer)) {
    h = Math.imul(h ^ word, 0x01000193);
    h ^= h >>> 15;
  }
  return h >>> 0;
}
