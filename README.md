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
the plant to the zones. The in-game Help panel explains the basic controls.

## Check

```sh
bun run check                     # types, lint and tests in parallel
bun run build && bun run smoke    # plays the built game in headless Chrome (needs Node 22.18+ and Chrome)
bun scripts/playtest.ts 30 7      # scripted mayor: 30 years at 7% tax, periodic summaries
bun scripts/profile.ts 60         # slowest simulation days in a 60-year-old city
```

The smoke test looks for Chrome at `/usr/bin/google-chrome`; set `CHROME` to use another path. It renders on the
GPU; set `ANGLE=swiftshader` on a machine without one.

CI runs the checks, the build and the smoke test on every pull request; `main` only accepts pull requests that pass.

## Structure

| Folder | Content |
| --- | --- |
| `src/sim` | Pure, deterministic simulation; a lint rule forbids imports from the other layers |
| `src/render` | Three.js scene; reads city state and never changes it |
| `src/models` | Procedural building kit and models |
| `src/ui`, `src/audio`, `src/app` | Interface, WebAudio sound, main loop and storage |
| `test`, `scripts` | Tests, scripted mayor, screenshot and balance scripts |

- Every player action is a `Command`: `plan()` works out cost, tiles and problems, and `apply()` plans again on the current city and commits it.
- New buildings are a row in `src/sim/catalogue.ts`, a model in `src/models/civic.ts` and a tool in `src/ui/tools.ts`.
- Full architecture and simulation rules are in [docs/DESIGN.md](docs/DESIGN.md).
