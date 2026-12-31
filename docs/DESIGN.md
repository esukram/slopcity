# Slop City: design

Status: revision 4, final after three council rounds (8/10 from each delegate).

## 1. Goal

A city builder that runs purely in the browser and gives the *experience* of a classic isometric city builder:
terrain you sculpt, zones that grow on their own, a budget that bites, infrastructure above and
below ground, and a dry sense of humour.

### Decisions by the owner

| Topic | Decision |
| --- | --- |
| Look | Modernised isometric: fixed camera angle, 4 rotations, smooth zoom, soft light, day and night, clean modern UI |
| First version | Everything in section 2 before the owner plays it |
| Most polish | Shaping the landscape, and infrastructure (power, water, transport) |

### Hard constraints

- Client-side only: static files, no backend. Once loaded, it needs no network. Reloading while
  offline (service worker) is not in v1.
- Original work: all models, sounds, music and texts are made for this game. No code ported from
  other city builders.
- TypeScript `strict`, no `any`. Bun is package manager, bundler and test runner.
  One runtime dependency: Three.js.
- Desktop first (mouse and keyboard), with a first layout and gestures for phones. Current Chrome, Firefox, Safari.

### Not in v1

Multiplayer, scenario editor, mods.

## 2. Scope

| Area | In |
| --- | --- |
| New city | Seed, hills / water / trees in percent, free sculpting before founding, start year, difficulty |
| Terrain | Raise, lower, level, plant trees, place streams. 128x128 tiles |
| View | 4 rotations, smooth zoom, underground view, overlays, day and night |
| Zones | R / C / I, light (1x1) and dense (1x1 to 3x3), de-zone, construction, abandonment, renewal |
| Transport | Road, rail, subway, highway with ramps, stations, bus depot, bridges, tunnels |
| Utilities | Power lines, 7 plant types including hydro, plant ageing; pumps, water towers, pipes |
| Services | Police, fire, hospital, school, college, library, museum, prison, parks, zoo, stadium |
| Ports | Seaport and airport as placed buildings with a fixed footprint |
| Economy | Taxes per zone type, department funding, bonds, ordinances, yearly budget review |
| Events | Fire, flood, tornado, earthquake, riot, monster, with dispatch of crews |
| Flavour | Newspaper, advisors, query texts, signs, rewards by population, two arcologies |
| System | Autosave, slots, export and import, pause and 4 speeds, sound effects, one generative music track |

Services, plants, ports, rewards and arcologies are rows in one building catalogue with generic
effects (jobs, coverage, demand cap, pollution, power, water, upkeep). A new row needs a model, not
new simulation code.

## 3. Architecture

```
src/
  sim/      Pure and deterministic. No DOM, no Date, no Math.random.
  render/   Three.js scene, camera, chunk meshes, instances. Reads state, never writes it.
  models/   Building kit and model descriptions (geometry from code).
  ui/       Toolbar, panels, dialogs. Emits commands, reads state.
  audio/    WebAudio effects and music. Driven by events.
  app/      Main loop, input to command mapping, persistence.
```

`sim` imports nothing from the other folders. A lint rule enforces it.

- **One way in.** Every player action is a `Command`. `plan(state, cmd)` computes the complete
  edit once: `{ ok, reason?, cost, edits[] }` with every affected tile. Preview draws the plan,
  apply executes the same plan. They cannot disagree.
- **One way forward.** `step()` advances one day, or one emergency tick (4.7).
- **One way out.** `apply()` and `step()` return typed events (`built`, `fireStarted`, `blackout`,
  `yearEnded`...). Sound, newspaper, alerts and chunk invalidation consume these.
- **Determinism.** The PRNG state is part of the city. The command log records the step counter, which counts
  days and emergency ticks alike, and a sequence number. A plan carries the state revision it was made
  for; a stale plan is recomputed before it is applied.
  Simulation maths uses only `+ - * /`, `Math.sqrt`, integer operations and lookup tables, because
  `pow`, `exp` and `sin` may differ between browsers. Each monthly phase starts and ends within
  one day and its results are saved state, so a save on any day resumes identically.
- **Saves.** A versioned list of tagged chunks (`tag, type, length, bytes`), compressed with
  `CompressionStream`, in IndexedDB. Unknown tags are skipped, missing tags get defaults.
  The app calls `navigator.storage.persist()`, shows the result, and offers file export.
- **Threading.** Main thread. The loop spends at most 8 ms per frame on simulation and drops speed
  before it drops frames.

### State

| Layer (one element per tile) | Content |
| --- | --- |
| `height` (129x129 vertices) | 0..31, sea level 8 |
| `cover` | trees 0..3, stream flag, rubble |
| `zone` | none, R/C/I light, R/C/I dense |
| `surface` | bit set: road, rail, highway, ramp, power line, bridge |
| `under` | bit set: pipe, subway |
| `building` | index into the building table, 0 = none |
| monthly fields | smoothed load per transport mode, pollution, crime, land value, coverage per service |

**Building table:** type, anchor, size, model variant, built day, state (construction, active,
abandoned), level, occupancy, grace counters, powered, watered, trip result. A building is evaluated, queried,
abandoned and demolished as a whole. **Tunnels** are a table of portal pairs.
**Scalars** that are saved too: demand, external jobs, bonds, ordinances, funding, budget of this and last year,
emergency with its tick and entities.

Two of road, rail and highway may cross on one tile, at a right angle on flat ground. Power lines hang above and may
share any tile with them, also lengthwise. A building that grows on a tile replaces the power line there.

**Settings** (taxes, funding, ordinances) come into force at the start of the next month. Effects and accounts use the same
values, so nothing is gained by changing them for a single day.

## 4. Key decisions

### 4.1 Terrain

- **Invariant:** the corners of a tile differ by at most 1, and saddles (two opposite corners up) do not
  exist. That leaves flat and 12 slopes. Raising propagates outwards and resolves a saddle by raising *both*
  low corners; lowering lowers both high corners. This is symmetric under rotation and monotone, so it
  terminates.
- **Level tool:** target height `h` is the height of the first tile. Vertices at Chebyshev distance `d` from the
  rectangle are clamped to `[h - d, h + d]`. Then land above `h` settles downwards and land below `h` upwards,
  separately. Vertices at `h` never move, so the rectangle stays level.
- **Transaction:** the plan contains every vertex that propagation moves, and charges for each. A touched tile
  with a building is refused. A touched tile with a network or stream is allowed if its new shape is still
  legal for that content, otherwise refused. The preview shows where.
- **Sea:** a tile is wet if its lowest corner is below sea level. A tile that becomes wet loses zone, trees, rubble
  and stream, and the plan lists this. The water surface is drawn at 7.7, so flat land at 8 never coincides
  with it.
- **Streams:** a flag on dry tiles. The view joins them into rivers with one smooth course from source to mouth; on
  slopes the water falls over small ledges. A stream on a straight slope is
  a waterfall. No fluid simulation. The generator runs a priority flood from the sea and follows its parents
  downhill, so every river reaches the sea.
- **Siting:** each catalogue row has `siting: level | waterfall | shore | water`. Only `level` changes terrain
  (footprint levelled as part of the plan, for a fee). `waterfall` (hydro) needs a stream on a straight slope
  and keeps it. `shore` (seaport, marina) needs one dry edge at height 8 for access and at least one wet tile on
  the opposite edge; it is built on piles and moves no ground.
- **Slopes:** roads and rails accept flat tiles, and straight slopes only along the gradient. Curves and
  junctions need flat ground. A drag levels tiles where that makes the run legal and shows the price.
  1x1 zoned buildings accept any slope: they sit at the highest corner with a plinth. Larger ones need flat
  ground.
- **Bridges:** a straight run over tiles that are wet or carry a stream. Both ends are neither, lie at equal height, and are
  flat or a straight slope along the axis. The deck has that height, and no spanned corner is above it. One bridge
  per tile. The view arches road and rail decks from the banks, so that they clear a river on level ground.
  Power lines only need dry land at both ends of the drag; they hang above the water.
- **Tunnels:** a straight run between two straight slopes that face away from each other at equal base height.
  Every tile in between has its lowest corner at or above base + 1. Crossing a subway or another tunnel is refused.

### 4.2 Rendering

Real geometry, not sprites. Three.js `WebGLRenderer`, orthographic camera at 35 degrees elevation,
depth buffer, one directional light with a PCF shadow map, hemisphere fill light.

- **Why:** smooth zoom, soft shadows, day and night, and correct occlusion for cars and tornadoes all
  come from the hardware. Atlas limits, bleeding, sort order and four baked rotations disappear.
- **Terrain:** chunk meshes of 32x32 tiles, rebuilt only when heights in them change.
- **Zones, roads, rails, pipes, overlays and tool previews** use tile textures in the ground shader.
  The shader draws the rails over the asphalt at crossings. Highways, bridges, portals and power lines
  use instanced geometry.
- **Slopes:** quads are split along the corners of equal height, so single-corner slopes look alike in every rotation.
- **Buildings and vehicles** share instanced meshes for each model and its close-up details. Each instance
  carries a colour scheme, a seed, power and abandonment flags, and occupancy.
- **New buildings** rise out of the ground through their scaffold. Until they stand they live in a pool of their own that is
  refilled every frame. The simulation knows nothing about it. Buildings that have left the city sink back through the
  same pool: at once and cleanly for the bulldozer, slowly at first and then with growing speed in a collapse. Their dust
  has particle slots of its own. Pieces fly off (`Pieces`): their whole way is settled when they break off.
- **Only what is in sight:** buildings and trees are chosen one by one, those in view first and then those that only
  throw a shadow into it (`Sight`, `Instances.look`). Both spaces have some room around them, so the selection changes
  only every few frames while the view moves.
- **Programs for fair weather:** code for fires, beacons, rain and mist slows down every pixel even when it is skipped. So
  buildings, trees and the ground have a second program without it (`setCalm`). Both are ready soon after the start.
- **Forest** instances are grouped by species.
  A single-channel texture stores canopy shade at four samples per tile along each axis. Branch details
  appear above 34 pixels per tile.
- **The tornado** uses a continuous mesh that curls into the eye. The vertex shader bends the funnel,
  and instanced wisps, debris and spray follow the touchdown point. The renderer interpolates the
  moving actors between emergency ticks without writing to the simulation.
- **Windows** are drawn in the fragment shader from wall coordinates, not as geometry. A vertex attribute marks walls, so
  roofs, chimneys and plinths get none. At night a hashed
  share of them glows, and none in a building without power. A blackout is visible as a dark district, street lamps included.
- **Height step:** 0.42 of a tile width. The steepest shape, a single raised corner, is then 31 degrees
  and stays visible from behind at a camera elevation of 35 degrees.
- **Rotation:** the camera turns 90 degrees with a short animation. The light turns with it, so the visible
  walls are always lit the same way.
- **Day and night:** cosmetic and independent of the calendar (automatic slow cycle, or fixed).
- **Fires** light the city around them without light sources of their own: a small texture with the strength, direction and
  height of all fires is redrawn while something burns, and every lit material reads it twice: for low fires and for
  those of tall buildings, whose light hardly reaches the ground. A city without a fire skips it.
- **Beacons** of fire engines and patrol cars sweep blue light over their surroundings in the same way (`CrewLight`): a
  small texture holds all beams on half tiles, and buildings stop them. Every crew turns less than once a second, at its
  own pace, and its light bar follows the beam. One draw adds the glow around the bars. Without a crew, all of it is skipped.
- **Morning mist** gathers from 4:30 over water and low ground and is gone by 9:00. It is no layer of its own: every lit
  material mixes it in by the height above the ground, in closed form. Its banks are looked up where the view crosses a
  smooth layer above the land, so they pass in front of walls. Clouds wait until it thins.
- **Glow of street lamps:** every lit material adds the light that lamps scatter into the air in front of it, so the glow
  fades softly on walls, trees and slopes and needs no draw call. A small texture lists, for every patch of the view,
  the lamps whose glow reaches it. It is redrawn only when lamps change or the camera turns. Mist widens the glow. From
  far away only the ground, poles and wires show it. Lit windows spill a little light on the wall around them, in the window shader.
- **Showers** depend on nothing but the time played (`showerAt`) and only fall in the automatic daylight. Every drop has a box
  of its own that repeats through the world and grows with the view, so rain looks alike at every zoom and never sticks to the
  screen. A single value, `uWet`, darkens all lit materials and lets the light of lamps smear on roads.
- **Ships** belong to the view alone (`Fleet`) and are never saved. A search over places, headings and going astern
  (`wayFrom`) checks every step with the whole hull, so a way has only wide curves and never touches land. A ship whose way
  is closed or whose port is gone halts and fades out. Hulls share one instanced model, and the map edge cuts them off.
- **Map edge:** the terrain is cut open to show soil layers and the water body, like a model on a table.
- **Underground view:** terrain becomes a dark contour sheet, buildings become ghost footprints, roads stay
  as faint lines for orientation. Pipes and tunnels are coloured by state (supplied, dry, overloaded). Stations carry their monthly passengers, trains run where
  people ride, and tunnels without passengers are grey.
- **Light of overlays and the underground view:** both use exact noon without weather, so that their colours are always the
  same. Everything changes over in about half a second as one movement and turns around at any point (`Glide`). A single
  value, `uPlan`, blends the light of the hour with that of noon and fades lamps, windows, traffic lights, fires, smoke
  and weather, so no other hour shows on the way. The city is pressed flat, for the underground view right into the
  ground. Data colours fade from what was on screen: `setMode` keeps a copy of it in a small texture.
- **Context loss:** all GPU data is derived from city state and models, so it is rebuilt.
- **Shadows:** the shadow camera is fitted to the visible area plus the tallest caster and changes size only in fixed
  zoom steps. The sun changes its height through the day and swings a little to the side. The shadow camera is flattened
  and skewed to match and moves in whole texels, so that texels keep their place on the ground. Otherwise shadows are
  blocky up close, shimmer while panning and crawl while the sun moves.
- **Budgets for a full map, shadow pass included:** 500 draw calls and 5 million triangles, read from
  `renderer.info`. Light models have at most 150 triangles, dense ones 600, trees 24. Fences, parked cars and
  small props are separate meshes that cast no shadow and disappear when zoomed out. The art gate includes a
  synthetic full city. The build machine has only an integrated GPU, so the budgets are the proxy for
  other hardware and the owner checks the rest.

### 4.3 Models

Buildings are assembled from a small kit: stepped volumes, gables, hips, parapets, awnings, chimneys, tanks,
vents, signs, fences, trees, parked cars.

- **Palette:** about 56 colours in ramps of 5, shifted to blue in shadow and to warm yellow in light. Ground
  is muted; saturation is reserved for roofs, signs, water and overlays.
- **Rules:** 2 to 4 volumes per building, never a single box. Something on every roof. A pavement
  edge and some green on every lot. No building fills its lot. One floor has the same height
  everywhere. Baked darkening at the foot of walls and under eaves.
- **Recognition:** each family must be readable as a flat black shape.
- **Variety:** at least 4 models per common class, times 3 colour schemes, times 4 orientations.
- **Gate:** iteration 1 produces a contact sheet. If it does not look deliberate, work stops there.

### 4.4 Networks

One engine serves power and water:

1. Every day, and at once after every change by the player, label connected components over conducting tiles.
2. Sort the consumers of a component by `(priority, network distance to a producer, building id)`. Pumps come first,
   then police, fire and hospitals, then everything else.
3. `cum(i)` is the demand of all consumers up to and including `i`, whether supplied or not. A supplied consumer stays on
   while `cum(i) <= supply`. A shed one returns at `cum(i) <= 0.95 * supply`, or after 30 days at
   `cum(i) <= supply`.

For constant demand this settles in one step. The 30-day rule prevents a permanent blackout at exactly full load.

Separate components do not share. Shortage advice and the warning at 85% therefore look at each grid by itself
(`surveyPower`). A grid that reaches neither a consumer nor a zone is idle: its plants stay dark at night and carry a warning icon, and
the power map shows it in blue. This is derived when needed and never
saved. The Power panel lists output, demand and reserve of every grid.

Power conducts through lines, buildings and zoned tiles. Water conducts through pipes and buildings, and
pumps need power. Warnings start at 85% load. Plants last 50 years (hydro and wind longer), with warnings
from year 45.

### 4.5 Traffic

Nodes are `(tile, mode)` for road, highway, rail and subway. Highways are one tile wide. Transfers exist only at ramps and
stations; tunnels are edges between portals. All edge costs are integers of at least 1, in tenths:
road 10, rail 6, highway 5, subway 4, ramp 10, station 20. The limit per trip is 400.

A building attaches to the nearest road tile and the nearest station within 3 tiles; ties go to the lowest index.
Trips per month, matched to the shares in 4.6 (one trip stands for 10 people or jobs):

| Purpose | Generated | Accepted | Unserved trips |
| --- | --- | --- | --- |
| Home to work | `W / 10` | `(Jc + Ji) / 10` | use up `E / 10`, then fail |
| Home to shop | `0.20 P / 10` | `1.5 Jc / 10` | fail |
| Goods | `Ji / 10` | `1.5 Jc / 10`, ports | exported if a neighbour or port is connected, else sold at the map edge without load |

Each month and purpose, starting from an empty network, the trips are assigned in 4 equal portions:

1. **Cost:** `base * (1 + 3 * min(1.5, r)^2)` rounded to an integer, where `r` is this month's load so far, scaled to a full
   month, over capacity. Last month plays no part, so traffic cannot swing from month to month.
2. **Search:** bucketed Dijkstra (bucket width 1) from all destinations with free capacity. Origins beyond the limit
   leave here with the reason "too far", or "no route".
3. **Forward sweep,** far to near: push flow along every edge with `dist[v] + cost(u,v) == dist[u]`, split
   evenly. Costs are positive integers, so this is acyclic and loses nothing.
4. **Backward sweep,** near to far: `success = min(1, free / arrivals)` at a destination, the average of its successors
   elsewhere. Accepted trips per origin are `trips * success`; accepted load per node is `flow * success`.
5. Unserved trips start again from home at step 2 until none are left or no free destination is in reach. Nothing is ever
   counted as served without a destination. The purposes run on separate days to stay within the time budget.

Places where a road, rail or highway leaves the map are destinations too: commuters to jobs outside and goods drive
there and load the network on the way. A highway needs two places with ramps, or one and the map edge; the query card
says so when it has fewer.

Unserved work trips with road access use up the external jobs before they count as "no free jobs". The result and
its reason are stored per building. A failed trip lowers local quality. It never evicts directly.

Capacity: road 100, highway 400, rail and subway 300. Bus depots remove a share of car trips within their radius,
depending on funding. Overlays, noise and pollution use a smoothed load (0.8 old, 0.2 new).

Invariant for tests: generated = accepted + external + failed.

### 4.6 Growth and money

One day per step, 25 days per month, 12 months per year. Speeds: 2, 6, 20 and 60 days per second. Each monthly phase
has a fixed day.

`P` people, `Jc` and `Ji` jobs, `W = 0.5 P` workers, `E` external jobs. `tax` is in percentage points, `rate = tax / 100`.

- **External jobs:** `E = 200`, +4% a year, +50 per connection to a neighbour, more with ports.
- **Open gaps:** `gapR = 2 (Jc + Ji + E) - P` people, `gapC = 0.20 P - Jc`, `gapI = 0.25 P + 50 - Ji` jobs. Education, parks and
  ports raise the two shares; their sum is capped at 0.48, because growth never stops at 0.5.
- **Demand:** `D* = clamp(2 gapR / max(W, 200), -1, 1) - 0.12 (tax - 7)` for R, and `4 gap / max(W, 200)` in the same form for C
  and I. `D` starts at `D*`; monthly `D += 0.15 (D* - D)`.
- **Moving in:** new *occupancy* per month is at most `0.25 * max(gap, 0) * clamp(D / 0.4, 0, 1)`, handed out by score with a
  seeded shuffle; the remainder is carried forward. The quota limits occupancy and not buildings, so a large
  building can be built and then fills up over months.
- **Construction:** a lot may start if `D > 0`, score > 0.1 and the vacancy of its zone type (including sites under
  construction) is below the open gap. Best score first.
- **Score:** `0.6 D + 0.4 quality`, where quality (-1 to 1) comes from land value, pollution, crime, trips and coverage.
- **Gates:** power, and a road within 3 tiles. Water is needed for dense buildings only. Trip results count
  after 3 months of occupation.
- **Larger footprints:** a dense lot that upgrades may absorb a flat 2x2 or 3x3 block of the same zone. Every absorbed
  building lies wholly inside the block and is at or below its level.
- **Decline:** a bad month has no power, more than half of the trips failed, or score < 0. After 3 in a row, occupancy falls
  by 5% a month. After 6, the building is abandoned. It is renewed when it would qualify for construction.
- **Capacity per tile:** light R 12; dense R 20, 35 or 60 by footprint. Jobs: light 9; dense 15, 30 or 50.
- **Land value:** water view, height, trees and parks raise it; pollution and crime lower it. Couplings use last
  month's values and stay at or below 0.3.
- **Tax income:** `rate * (P + jobs) * 6.5 * landValueFactor` a year, factor 0.6 to 1.6, booked monthly.
- **Start:** 20,000 (easy), 10,000 (medium), 10,000 as a bond (hard).
- **Costs:** road 10 (0.5 a year), zones 5 and 10, line 2, pipe 3, coal plant 4,000. Police and fire 250 a year, school 150,
  hospital 300. The remaining rows are set in the catalogue and validated by the scripted mayor.
- **Debt:** bonds of 10,000 at 6%, plus 1 point per open bond, at most 5. With negative funds, building is blocked;
  bulldozing, taxes and funding still work.
- **Year end:** the budget panel shows last year's actuals beside the forecast. The player can switch it to
  automatic.

**Balance check:** a scripted mayor zones ahead of demand, keeps power above demand and plays 50 years headless.
Expected at 7% tax: 600 to 1,000 people in year 1, 1,500 to 2,500 in year 3, 3,000 to 6,000 in year 10. After year 3,
no year loses more than 10% unless something is cut off.

### 4.7 Emergencies

While a disaster is active, `step()` advances emergency ticks and the date stands still. The app runs
them at a fixed rate whatever the speed, moves the camera once, and lets the player place fire and
police crews.

### 4.8 UI

Plain TypeScript and DOM. One `Panel` base with `build()` and `refresh()`; open panels refresh 4 times
per second. A list that changes keeps the buttons of every item that stays, so they keep the focus, and it waits while
a button is pressed. If the focused button goes away, the panel's Close button gets the focus. A tool rail with flyouts, a top bar with date, funds, population and demand, a minimap that doubles
as the overlay selector, and a query card that says *why* ("No power", "No free jobs within reach").
Only one panel is open at a time, and selecting a tile closes it if it would cover the query card. The minimap folds down to a row of icons (key M) and the browser remembers it. An active overlay keeps its list and legend.

Two reviewers accepted plain DOM and one preferred Preact. Plain DOM is the smaller commitment; the
`Panel` contract keeps a later switch local to `ui/`.

**Phones** (width up to 700 px or height up to 500 px) get the same elements in another place: tools at the bottom, the
minimap folded away, panels over the whole width or, on a phone on its side, next to the map. One finger uses the tool,
or moves the map while looking around. Two fingers always move and zoom and never build, so a second finger also takes
back a drag that has not ended. A finger hides what it points at, so a building, tunnel or ramp is only shown at first,
above the finger while it slides, and built after a confirmation. News appears one message at a time under the status, and waits in the newspaper while a
banner needs that place.

### 4.9 Tests

- Property tests: terrain invariant after random edits, levelled areas are level, trips are conserved, plan equals apply, save and resume equals uninterrupted run.
- Unit tests: network shedding, traffic on small hand-made maps (parallel roads, full destination, cut
  bridge, station transfer), budget arithmetic.
- Scenarios with the scripted mayor, asserting on ranges.
- One browser smoke test in headless Chrome: found, build, save, reload, compare the state hash.

**Time limits** only stop what hangs. They are far above the normal time, so a busy computer does not fail a correct test,
and they say nothing about speed; `scripts/profile.ts` measures that.

- All tests share the limit in the `test` script of `package.json`, and all steps of the smoke test share the default
  timeout of its page. No test or step gets its own number.
- Bun cannot stop a simulation that never returns, so `scripts/check.sh` also limits the whole test run. The limits of the
  CI jobs stay above that.
- A test plays as few years as its behaviour needs. The two long games need about 20 years because the first buildings are
  abandoned only after 10 to 14 years.
- Two workers run the test files. More would not finish sooner, because `test/balance.test.ts` alone takes half of the
  time, and they would slow down other work on the same computer.

## 5. Iterations

The owner sees the result at the end. Each iteration still has its own exit check.

| # | Content | Exit check |
| --- | --- | --- |
| 1 | Art spike on real terrain: 12 buildings, roads, trees, water, slopes, day and night | Contact sheet at 3 zooms and 4 rotations looks deliberate |
| 2 | Generator, new-city flow, camera, picking, terraforming, streams | Property tests; screenshots |
| 3 | Town: roads, zones, power, growth, funds, taxes, query, sounds, save | Scripted mayor hits the ranges for 10 years |
| 4 | Water, underground view, rail, subway, highway, ramps, stations, bridges, tunnels | Traffic unit maps; severed bridge scenario |
| 5 | Fields, services, bonds, ordinances, budget, overlays, graphs, ports | 50 year scenario |
| 6 | Emergencies, newspaper, advisors, rewards, arcologies, signs | Each event runs and ends |
| 7 | Music, balance, performance budgets, full-map test, polish | Budgets met; smoke test |
