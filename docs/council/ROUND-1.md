# Council round 1: findings and decisions

Scores: Claude Opus 6/10, GPT Astra 6/10, Gemini Neon 6/10.

`O` = Claude Opus, `A` = GPT Astra, `G` = Gemini Neon. Sections refer to `docs/DESIGN.md`, revision 2.

## Accepted

| ID | Finding | Resolution |
| --- | --- | --- |
| O-F1 | Art is the largest risk but no iteration tests it | Iteration 1 is an art spike with a gate |
| O-F3, A-F2, G-F2 | Buildings have no identity | Building table (3) |
| O-F4, A-F6, G-F4 | Terraforming, slopes, saddles and shoreline undefined | Transactional plan, no saddles, wet-tile rule, slope rules (4.1) |
| A-F1, G-F8 | Growth cannot start; water arrives after growth depends on it | External jobs, exemption for new lots, water only for dense (4.6) |
| O-F5 | No global limit on monthly growth | Quota of 25% of the gap (4.6) |
| O-F6, A-F8 | First fun check lacks money and diagnosis | Funds, taxes, query, sounds and save are in iteration 3 |
| O-F8, A-F5, G-F3 | Traffic oscillates and ignores destination capacity | Smoothed load, cost for full destinations, even split, arrivals capped (4.5) |
| O-F9 | Transport modes added later force a rewrite | `(tile, mode)` graph from the start (4.5) |
| O-F10 | No events out of the simulation | Typed events (3) |
| O-F11, A-F7 | Determinism holes | Restricted maths, phases complete within a day, dated command log (3) |
| O-F12, A-F4, G-F5 | Utility allocation depends on order, and flickers | Components, shed by distance, hysteresis (4.4) |
| O-F13, G-F2 | Saves can be evicted; positional arrays break on new fields | `persist()`, export, tagged chunks (3) |
| O-F14 | WebGL context loss | Rebuild from state (4.2) |
| G-F6 | Equal-density rule stalls large footprints | Upgrading lot absorbs lower neighbours (4.6) |
| G-F7 | Preview starves the renderer | Plan carries every affected tile (3) |
| all | Free sculpting, plant ageing, visible construction, sounds per tool, "why" in query | Sections 2, 4.2, 4.4, 4.8 |

## Superseded by the owner's choice of look

| ID | Finding | Why |
| --- | --- | --- |
| O-F2 | Native sprite size | No sprites; geometry with smooth zoom |
| O-F7, A-F3, G-F1 | Sorting, atlas size, mip bleeding | Depth buffer and real geometry |

## Declined

| Proposal | Why |
| --- | --- |
| Postpone highways, tunnels, subway, ports, arcologies, civic buildings, disasters (all three) | The owner wants everything in the first version and ranked infrastructure first. Civic buildings are catalogue rows |
| Drop streams above sea level (O) | The owner ranked landscape first, and hydro needs waterfalls. The cost argument was about sprites |
| 64x64 default map (G) | Too little room for landscape |
| Preact (G) | Two of three accept plain DOM; the choice stays local to `ui/` |

Adopted in part: ports are placed buildings with a fixed footprint (G) and not zones.
