# Council brief, round 2

You are one of three independent reviewers. Read-only: do not edit, create or delete files, do
not install anything, do not start subagents.

Read, in this order:

1. `docs/council/ROUND-1.md`: findings of round 1 and what was done with each.
2. `docs/DESIGN.md`: revision 2.

The project is greenfield; you are reviewing the design, not code. The builder is a coding agent. The owner
is a senior developer who values simplicity and robust software. Do not argue in terms of
team size or calendar time.

**Fixed by the owner, not up for debate:** the modernised isometric look, the full scope in section 2 for the first
version, and the most polish for landscape and infrastructure. Do not propose cutting scope. Do propose simpler ways
to deliver the same scope.

## What we need

1. For each accepted finding of round 1: is it really resolved? List only those still open, with the reason.
2. New flaws introduced by revision 2, above all in:
   - 4.1 slope, bridge, tunnel and stream rules: find a terrain state with no legal or a wrong result.
   - 4.2 geometry, instancing and shadows: what breaks or looks bad with a full 128x128 city?
   - 4.4 shedding with hysteresis: find a case that still flickers or is unfair.
   - 4.5 the assignment sweep: is it correct with equal-cost splits, transfers and full destinations? Check that it
     terminates and conserves trips.
   - 4.6 constants: compute one case by hand and say whether the first ten years work.
3. Anything the builder would have to guess. Name the missing rule and propose it.

A finding needs a concrete state and a concrete wrong result. Skip preferences. Mark nits as nits.

## Reply format

```
SCORE: n/10 (10 = build it as written)
STILL OPEN: <round 1 IDs and reason, or none>
N1 [blocker|should|nit] <section> <issue>. Failure: <state and wrong result>. Change: <smallest fix>
N2 ...
MISSING RULES: <rule and proposal>
```

At most 1200 words. Rank by impact.
