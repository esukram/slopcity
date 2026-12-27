# Isoburg

A city builder for the browser, inspired by the isometric classics of the 1990s. Everything runs on
the client: no server, no accounts, saves stay in the browser or in a file. All graphics and sounds
are generated in code.

## Play

```sh
bun install
bun run dev      # http://<host>:5173, listens on all interfaces
bun run build    # static files in dist/
```

Without Bun on the host, use a container:

```sh
podman run --rm --init --security-opt label=disable -p 5173:5173 \
  -v "$PWD:$PWD" -w "$PWD" docker.io/oven/bun:1.4.5 sh -c 'bun install && bun run dev'
```

A first town needs a power plant, a road, zones within three tiles of the road, and a power line from
the plant to the zones. The help panel in the game lists all keys.

## Check

```sh
bun run check                     # types, lint and all tests, side by side
bun run build && bun run smoke    # plays the built game in headless Chrome (needs Node and Chrome)
bun scripts/playtest.ts 30 7      # scripted mayor: 30 years at 7% tax, one line per year
bun scripts/profile.ts 60         # slowest simulation days of a 60 year old city
```

## Structure

| Folder | Content |
| --- | --- |
| `src/sim` | The simulation. Pure and deterministic, no browser APIs. A lint rule keeps it that way |
| `src/render` | Three.js scene. Reads the city and never changes it |
| `src/models` | Building kit and all models |
| `src/ui`, `src/audio`, `src/app` | Interface, sound, main loop and storage |
| `test`, `scripts` | Tests, the scripted mayor, tools for screenshots and balance |

- Every player action is a `Command`. `plan()` works out cost, tiles and problems; `apply()` commits the
  same plan.
- New buildings are a row in `src/sim/catalogue.ts` and a model in `src/models/civic.ts`.
- The design and the reviews behind it are in `docs/`.
