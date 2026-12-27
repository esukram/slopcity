# Slop City

A browser city builder, built by AI coding agents and named accordingly. Everything runs on the
client with no server or accounts; saves stay in the browser or a file, and all graphics and sounds
are generated in code.

![Isometric view of a town with residential blocks, towers, factories, a power plant, roads and the HUD](docs/images/city-1.jpg)

## Play

```sh
bun install
bun run dev      # http://<host>:5173, listens on all interfaces
bun run build    # static files in dist/
```

Without Bun on the host, run it in Podman:

```sh
podman run --rm --init --security-opt label=disable -p 5173:5173 \
  -v "$PWD:$PWD" -w "$PWD" docker.io/oven/bun:1.4.5 sh -c 'bun install && bun run dev'
```

A first town needs a power plant, a road, zones within three tiles of the road, and a power line from
the plant to the zones. The in-game Help panel lists all keys.

## Check

```sh
bun run check                     # types, lint and tests in parallel
bun run build && bun run smoke    # plays the built game in headless Chrome (needs Node and Chrome)
bun scripts/playtest.ts 30 7      # scripted mayor: 30 years at 7% tax, yearly summary
bun scripts/profile.ts 60         # slowest simulation days in a 60-year-old city
```

## Structure

| Folder | Content |
| --- | --- |
| `src/sim` | Pure, deterministic simulation with no browser APIs (enforced by a lint rule) |
| `src/render` | Three.js scene; reads city state and never changes it |
| `src/models` | Procedural building kit and models |
| `src/ui`, `src/audio`, `src/app` | Interface, WebAudio sound, main loop and storage |
| `test`, `scripts` | Tests, scripted mayor, screenshot and balance scripts |

- Every player action is a `Command`: `plan()` works out cost, tiles and problems, and `apply()` commits the same plan.
- New buildings are a row in `src/sim/catalogue.ts` and a model in `src/models/civic.ts`.
- Full architecture and simulation rules are in [docs/DESIGN.md](docs/DESIGN.md).
