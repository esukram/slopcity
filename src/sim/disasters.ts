import {
  type Actor,
  activeBuildings,
  BRIDGE,
  buildingAt,
  type City,
  type DisasterKind,
  footprintOf,
  kindOf,
  Phase,
  removeBuilding,
} from "./city.ts";
import type { Emit } from "./events.ts";
import { clamp, DX, DY, inMap, SEA_LEVEL, SIZE, TILES, tileAt, xOf, yOf } from "./grid.ts";
import { has } from "./ordinances.ts";
import { random, randomInt } from "./rng.ts";
import { isWet, lowest } from "./terrain.ts";

/** Emergency ticks run at a fixed rate; the calendar stands still. */
const LONGEST = 260;
const CREW_REACH = 3.5;

export function crewLimit(c: City, crew: "fireCrew" | "policeCrew"): number {
  const key = crew === "fireCrew" ? "fire" : "police";
  let stations = 0;
  for (const b of activeBuildings(c)) if (kindOf(b).key === key && b.phase === Phase.active) stations++;
  return 1 + stations * 2;
}

/** Tiles a crew can protect from a position. */
export function crewArea(x: number, y: number): number[] {
  const tiles: number[] = [];
  const reach = Math.ceil(CREW_REACH);
  for (let ty = y - reach; ty <= y + reach; ty++) {
    for (let tx = x - reach; tx <= x + reach; tx++) {
      if (inMap(tx, ty) && (tx - x) * (tx - x) + (ty - y) * (ty - y) < CREW_REACH * CREW_REACH)
        tiles.push(tileAt(tx, ty));
    }
  }
  return tiles;
}

/** Sends a crew; the oldest one moves when all are out. */
export function dispatchCrew(c: City, crew: "fireCrew" | "policeCrew", x: number, y: number): void {
  const e = c.emergency;
  if (!e) return;
  const same = e.actors.filter((a) => a.kind === crew);
  if (same.length >= crewLimit(c, crew)) e.actors.splice(e.actors.indexOf(same[0]), 1);
  e.actors.push({ kind: crew, x: x + 0.5, y: y + 0.5, dx: 0, dy: 0, life: LONGEST });
}

const burnable = (c: City, t: number): boolean => c.burning[t] === 0 && (c.building[t] !== 0 || c.trees[t] > 0);

function ignite(c: City, t: number): void {
  c.burning[t] = 14 + randomInt(c.rng, 10);
}

/** A random tile with a building, or any dry tile. */
function pickSite(c: City, accept: (t: number) => boolean): number {
  for (let i = 0; i < 400; i++) {
    const t = randomInt(c.rng, TILES);
    if (accept(t)) return t;
  }
  return tileAt(SIZE / 2, SIZE / 2);
}

export function startDisaster(c: City, kind: DisasterKind, emit: Emit): void {
  const built = (t: number) => c.building[t] !== 0;
  const actors: Actor[] = [];
  let site = pickSite(c, built);
  const roam = (kindOfActor: "tornado" | "monster", life: number) => {
    const a = random(c.rng) * 2 - 1;
    const b = random(c.rng) * 2 - 1;
    const l = Math.sqrt(a * a + b * b) || 1;
    actors.push({ kind: kindOfActor, x: xOf(site) + 0.5, y: yOf(site) + 0.5, dx: a / l, dy: b / l, life });
  };
  if (kind === "fire") ignite(c, site);
  if (kind === "riot") {
    let worst = site;
    for (let i = 0; i < 60; i++) {
      const t = pickSite(c, built);
      if (c.crime[t] > c.crime[worst]) worst = t;
    }
    site = worst;
    ignite(c, site);
  }
  if (kind === "tornado") roam("tornado", 90);
  if (kind === "monster") {
    let dirtiest = site;
    for (let t = 0; t < TILES; t++) if (built(t) && c.pollution[t] > c.pollution[dirtiest]) dirtiest = t;
    site = tileAt(clamp(xOf(dirtiest) + 14, 0, SIZE - 1), clamp(yOf(dirtiest) + 10, 0, SIZE - 1));
    roam("monster", 110);
    const [m] = actors;
    const dx = xOf(dirtiest) + 0.5 - m.x;
    const dy = yOf(dirtiest) + 0.5 - m.y;
    const l = Math.sqrt(dx * dx + dy * dy) || 1;
    m.dx = dx / l;
    m.dy = dy / l;
  }
  if (kind === "flood") {
    site = pickSite(
      c,
      (t) => isWet(c.height, xOf(t), yOf(t)) && neighboursOf(t).some((n) => !isWet(c.height, xOf(n), yOf(n))),
    );
    for (const n of neighboursOf(site)) if (!isWet(c.height, xOf(n), yOf(n))) c.flooded[n] = 30;
  }
  c.emergency = { kind, tick: 0, x: xOf(site), y: yOf(site), actors, lost: 0 };
  if (kind === "earthquake") {
    for (const b of [...activeBuildings(c)]) {
      const dx = b.x - xOf(site);
      const dy = b.y - yOf(site);
      const near = 1 - Math.sqrt(dx * dx + dy * dy) / 34;
      if (near > 0 && random(c.rng) < near * 0.16) destroy(c, tileAt(b.x, b.y));
    }
    for (let i = 0; i < 3; i++) {
      const t = pickSite(c, built);
      if (built(t)) ignite(c, t);
    }
  }
  emit({ type: "disasterStarted", kind, x: xOf(site), y: yOf(site) });
}

const neighboursOf = (t: number): number[] => {
  const out: number[] = [];
  for (let d = 0; d < 4; d++)
    if (inMap(xOf(t) + DX[d], yOf(t) + DY[d])) out.push(tileAt(xOf(t) + DX[d], yOf(t) + DY[d]));
  return out;
};

/** Destroys whatever stands on a tile. */
function destroy(c: City, t: number): void {
  const b = buildingAt(c, t);
  if (b) {
    for (const u of footprintOf(b)) c.burning[u] = 0;
    const type = kindOf(b);
    if (type.unlock) c.rewardsPlaced = c.rewardsPlaced.filter((k) => k !== type.key);
    removeBuilding(c, b, true);
    if (c.emergency) c.emergency.lost++;
  }
  c.trees[t] = 0;
  c.burning[t] = 0;
}

export function emergencyTick(c: City, emit: Emit): void {
  const e = c.emergency;
  if (!e) return;
  e.tick++;
  for (const a of e.actors) {
    if (a.kind === "fireCrew" || a.kind === "policeCrew") continue;
    a.life--;
    const speed = a.kind === "tornado" ? 0.55 : 0.32;
    a.dx += (random(c.rng) - 0.5) * 0.35;
    a.dy += (random(c.rng) - 0.5) * 0.35;
    const l = Math.sqrt(a.dx * a.dx + a.dy * a.dy) || 1;
    a.dx /= l;
    a.dy /= l;
    a.x = clamp(a.x + a.dx * speed, 0.5, SIZE - 0.5);
    a.y = clamp(a.y + a.dy * speed, 0.5, SIZE - 0.5);
    const t = tileAt(Math.floor(a.x), Math.floor(a.y));
    if (c.building[t]) {
      destroy(c, t);
      if (a.kind === "monster" && random(c.rng) < 0.3)
        for (const n of neighboursOf(t)) if (burnable(c, n)) ignite(c, n);
    } else c.trees[t] = 0;
    if (
      c.surface[t] &&
      !(c.surface[t] & BRIDGE) &&
      random(c.rng) < 0.25 &&
      !c.tunnels.some((u) => u.a === t || u.b === t)
    ) {
      c.surface[t] = 0;
      c.rubble[t] = 1;
    }
  }
  e.actors = e.actors.filter((a) => a.life > 0);
  if (e.kind === "flood") spreadFlood(c, e.tick);
  spreadFire(c, e.kind === "riot", emit);

  const busy =
    e.actors.some((a) => a.kind === "tornado" || a.kind === "monster") ||
    c.burning.some((b) => b > 0) ||
    c.flooded.some((f) => f > 0);
  if (busy && e.tick < LONGEST) return;
  c.burning.fill(0);
  c.flooded.fill(0);
  c.emergency = null;
  emit({ type: "disasterEnded", kind: e.kind, lost: e.lost });
}

function crewNear(c: City, kind: Actor["kind"], t: number): boolean {
  return (c.emergency?.actors ?? []).some((a) => {
    const dx = a.x - xOf(t) - 0.5;
    const dy = a.y - yOf(t) - 0.5;
    return a.kind === kind && dx * dx + dy * dy < CREW_REACH * CREW_REACH;
  });
}

function spreadFire(c: City, riot: boolean, emit: Emit): void {
  const fires: number[] = [];
  for (let t = 0; t < TILES; t++) if (c.burning[t]) fires.push(t);
  for (const t of fires) {
    if (c.burning[t] === 0) continue;
    const cover = (riot ? c.coverPolice[t] : c.coverFire[t]) / 255;
    const crew = crewNear(c, riot ? "policeCrew" : "fireCrew", t);
    if (random(c.rng) < 0.015 + 0.07 * cover + (crew ? 0.3 : 0)) {
      c.burning[t] = 0;
      continue;
    }
    c.burning[t]--;
    if (c.burning[t] === 0) {
      destroy(c, t);
      continue;
    }
    const heat = (riot ? 0.02 + 0.07 * (c.crime[t] / 255) : 0.045) * (has(c, "detectors") ? 0.7 : 1) * (crew ? 0.2 : 1);
    for (const n of neighboursOf(t)) {
      if (!burnable(c, n) || random(c.rng) > heat) continue;
      ignite(c, n);
      emit({ type: "fireSpread", x: xOf(n), y: yOf(n) });
    }
  }
}

function spreadFlood(c: City, tick: number): void {
  const wet: number[] = [];
  for (let t = 0; t < TILES; t++) if (c.flooded[t]) wet.push(t);
  for (const t of wet) {
    c.flooded[t]--;
    if (c.building[t] && random(c.rng) < 0.02) destroy(c, t);
    if (tick > 45) continue;
    for (const n of neighboursOf(t)) {
      const x = xOf(n);
      const y = yOf(n);
      if (c.flooded[n] || isWet(c.height, x, y) || lowest(c.height, x, y) > SEA_LEVEL + 1) continue;
      if (random(c.rng) < 0.13) c.flooded[n] = 24;
    }
  }
}

/** Monthly roll. Poor fire cover and high crime make trouble more likely. */
export function rollDisaster(c: City, emit: Emit): void {
  if (!c.disasters || c.emergency || c.stats.people < 600 || c.day < 600) return;
  const r = random(c.rng);
  const site = pickSite(c, (t) => c.building[t] !== 0);
  const fireRisk = 0.012 * (1 - 0.75 * (c.coverFire[site] / 255)) * (has(c, "detectors") ? 0.7 : 1);
  const riotRisk = 0.02 * Math.max(0, c.stats.crime - 0.25);
  const odds: [DisasterKind, number][] = [
    ["fire", fireRisk],
    ["riot", riotRisk],
    ["tornado", 0.0015],
    ["flood", 0.001],
    ["earthquake", 0.0007],
    ["monster", 0.003 * c.stats.pollution],
  ];
  let bar = 0;
  for (const [kind, chance] of odds) {
    bar += chance;
    if (r >= bar) continue;
    startDisaster(c, kind, emit);
    return;
  }
}
