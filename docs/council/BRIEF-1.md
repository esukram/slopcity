# Council brief, round 1

You are one of three independent reviewers. Read-only: do not edit, create or delete files, do
not install anything, do not start subagents. The other two reviewers see the same brief; you will
not see their answers.

Read `docs/DESIGN.md` in full. It proposes a browser city builder that recreates the experience
of a classic isometric city builder. The project is greenfield, so you are reviewing the design, not code.

The builder is a coding agent working through the iterations in section 5. The owner is a senior
developer who values simplicity, asks for robust software (Pragmatic Programmer, XP), and wants the
result to be fun. Do not argue in terms of team size or calendar time.

## What we need

1. **Flaws.** Decisions that will fail, contradict each other, or cost a rewrite later. Give the
   concrete failure: which input or state, and what goes wrong.
2. **Experience.** What made the classics of the genre feel the way they did that this design misses or gets
   wrong? Be specific about mechanics, feedback, pacing, looks and sound.
3. **Cuts.** What to delete or postpone. Over-engineering counts as a flaw.
4. **Simulation numbers.** For growth, demand, power, budget and traffic: concrete starting
   formulas or constants that give a playable first ten game years, and the feedback loops that
   could make a city explode, stall or oscillate.
5. **Art.** Concrete techniques that make generated isometric sprites look deliberate and not like
   programmer art. Name the palette approach, light direction, detail rules and typical mistakes.
6. **Answers** to the five open questions in section 6, one or two sentences each.

If you state facts about existing games, mark the ones you are not sure of.

## Reply format

```
SCORE: n/10 (10 = build it as written)
TOP 3: the three changes that would raise the score most
F1 [blocker|should|nit] <section> <issue>. Failure: <what goes wrong>. Change: <smallest fix>
F2 ...
EXPERIENCE: ...
CUTS: ...
NUMBERS: ...
ART: ...
ANSWERS: 1..5
```

At most 1500 words. Rank by impact.
