# Council round 2: findings and decisions

Scores: Claude Opus 6/10, GPT Astra 7/10, Gemini Neon 7/10.

`O` = Claude Opus, `A` = GPT Astra, `G` = Gemini Neon. Sections refer to `docs/DESIGN.md`, revision 3.

| Topic | Findings | Resolution |
| --- | --- | --- |
| Nearest destination takes a whole street; parallel roads swap | O-N1, A-N5, G-N2 | Assignment in portions and rounds, only to free destinations, with this month's load. Last month is no input (4.5) |
| Trips cannot be attributed, may vanish | A-N1, A-N2, O-N11, G-N1, G-N3 | Integer costs, exact shortest-path edges, backward success sweep, limit applied at the origin (4.5) |
| External jobs are no destination | O-N3, G-N12, Astra rule | Unserved work trips use up `E` (4.5) |
| Quota blocks large buildings | O-N4, A-N9, G-N5 | Quota limits occupancy, vacancy limits construction (4.6) |
| Balance target contradicts itself; units ambiguous | A-N4, G-N10, O hand check | New ranges, decline-only bound, `rate = tax / 100`, gap in people, tax weight 0.12, quota scaled by demand (4.6) |
| Hydro and ports destroyed by levelling | A-N3, O-N2, G-N6 | `siting` per catalogue row (4.1) |
| Shedding flickers, starves, or cuts pumps first | O-N6, A-N6, G-N4 | Cumulative demand, priority order, 30-day return rule (4.4) |
| Bridges and tunnels underdefined | O-N7, O-N8, A-N7, G-N7, G-N11 | End, deck and cover rules (4.1) |
| Illegal tiles after terraforming | O-N5, A-N3 | Wet tiles are cleared; content must stay legal (4.1) |
| Saddle choice | A, O, G-N11 | Both corners move (4.1) |
| Budgets and shadows | O-N9, O-N10, A-N8, G-N9 | Budgets include the shadow pass; fitted, snapped shadow camera; prop meshes (4.2) |
| Absorbing half a building | O-N12 | Must lie wholly inside (4.6) |
| Emergency commands not replayable | A-N10, G-N8 | Step counter in the log (3) |
| Water coplanar with land | O-N13 | Drawn at 7.7 (4.1) |

## Choices between proposals

- **Quota:** debit later months (O), save up (A) or limit occupancy (G). G adds no extra state and shows buildings filling up.
- **Attribution:** batches per origin (A) or a backward sweep (G, O). The sweep gives the same result per building in one pass.
- **Instances:** `BatchedMesh` (G) or `InstancedMesh`. Kept `InstancedMesh`: it takes custom per-instance attributes directly, and the
  raised budget covers the missing culling.
