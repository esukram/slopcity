import { CATALOGUE } from "../sim/catalogue.ts";
import { type City, type DisasterKind, monthOf, yearOf } from "../sim/city.ts";
import type { CityEvent } from "../sim/events.ts";
import { count, MONTHS } from "./dom.ts";

export interface Story {
  date: string;
  headline: string;
  text: string;
  /** Map position to jump to. */
  at?: { x: number; y: number };
  urgent?: boolean;
}

const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

const STRUCK: Record<DisasterKind, readonly [string, string]> = {
  fire: ["Fire breaks out", "Residents are asked to step back and stop giving the crew advice."],
  flood: ["Water where it should not be", "The river has opened a branch office in the low districts."],
  tornado: ["Tornado touches down", "Several gardens have changed owners without paperwork."],
  earthquake: ["The ground moves", "The seismograph at the college has asked for a pay rise."],
  riot: ["Riot in the streets", "Officials say the mood is tense. The windows agree."],
  monster: ["Giant crab comes ashore", "Experts recommend not calling it dinner."],
};

const FILLER: readonly ((c: City) => readonly [string, string])[] = [
  () => [
    "Local cat elected chair of allotment society",
    "The vote was unanimous after the cat sat on the ballot papers.",
  ],
  () => ["Pothole celebrates tenth birthday", "Neighbours brought cake. The works office brought a cone."],
  () => ["Town clock right twice again", "The watchmaker calls it a strong result."],
  () => ["Man finds parking space, refuses to leave", "He has asked for his post to be forwarded."],
  () => ["Library reports missing silence", "It was last seen near the school groups."],
  () => ["Pigeon sworn in as acting statue", "The role was vacant and the pigeon was already there."],
  (c) => [`${c.name} baker makes world's longest pretzel`, "It had to be driven around the corner in two parts."],
  (c) => [
    `Survey: ${percentOf(c)} percent like living in ${c.name}`,
    "The rest were stuck in traffic and could not be reached.",
  ],
];
const percentOf = (c: City): number => Math.round(48 + c.stats.landValue * 60 - c.stats.crime * 40);

/** Turns events into newspaper stories. */
export class Newsroom {
  readonly stories: Story[] = [];
  private lastAbandoned = -1e9;

  constructor(
    private readonly city: () => City,
    private readonly onStory: (s: Story) => void,
  ) {}

  reset(): void {
    this.stories.length = 0;
  }

  private print(headline: string, text: string, extra: Partial<Story> = {}): void {
    const c = this.city();
    const story: Story = { date: `${MONTHS[monthOf(c)]} ${yearOf(c)}`, headline, text, ...extra };
    this.stories.unshift(story);
    this.stories.length = Math.min(this.stories.length, 40);
    this.onStory(story);
  }

  hear(e: CityEvent): void {
    const c = this.city();
    switch (e.type) {
      case "blackout":
        this.print(
          "Lights out",
          `${count(e.buildings)} ${e.buildings === 1 ? "building has" : "buildings have"} no electricity. Candle sales are up.`,
          { at: e, urgent: true },
        );
        break;
      case "powerTight":
        this.print(
          "Power plants near their limit",
          "The utilities office suggests a new plant, or a new hobby that needs no socket.",
        );
        break;
      case "waterShort":
        this.print("Taps run dry", "Some buildings get no water. More pumps would help, and so would rain.", {
          urgent: true,
        });
        break;
      case "plantAgeing":
        this.print(
          `${e.name} shows its age`,
          `Engineers give it ${e.yearsLeft} more ${e.yearsLeft === 1 ? "year" : "years"}. Then it has to be replaced.`,
          { at: e },
        );
        break;
      case "plantRetired":
        this.print(
          `${e.name} shut down for good`,
          "It reached the end of its life. The districts around it are waiting for a successor.",
          { at: e, urgent: true },
        );
        break;
      case "milestone":
        this.print(
          `${c.name} passes ${count(e.population)} people`,
          `The council thanks its mayor with a new landmark: ${e.name.toLowerCase()}. You can place it now.`,
        );
        break;
      case "available":
        this.print(`New on the market: ${e.name.toLowerCase()}`, CATALOGUE.find((t) => t.name === e.name)?.blurb ?? "");
        break;
      case "broke":
        this.print(
          "City treasury is empty",
          e.months > 1
            ? `For ${e.months} months the city has spent money it does not have.`
            : "Nothing can be built until there is money again. Taxes, funding and bonds are in the budget.",
          { urgent: true },
        );
        break;
      case "disasterStarted":
        this.print(STRUCK[e.kind][0], STRUCK[e.kind][1], { at: e, urgent: true });
        break;
      case "disasterEnded":
        this.print(
          "All clear",
          e.lost === 0
            ? "No building was lost. The crews are having coffee."
            : `${count(e.lost)} ${e.lost === 1 ? "building was" : "buildings were"} lost. Clearing up has begun.`,
        );
        break;
      case "abandoned":
        if (c.day - this.lastAbandoned > 150) {
          this.lastAbandoned = c.day;
          this.print("Tenants move out", "A building stands empty. Look around there to find out why.", { at: e });
        }
        break;
      case "yearEnded": {
        const h = c.history;
        const now = h.at(-1);
        const before = h.at(-2);
        if (now && before && now.people > before.people * 1.15)
          this.print(
            "Boom year",
            `${count(now.people - before.people)} new residents in twelve months. The baker is looking for staff.`,
          );
        else if (now && before && now.people < before.people * 0.95)
          this.print(
            "More farewells than arrivals",
            `${count(before.people - now.people)} people left the city this year.`,
          );
        else if (c.stats.people > 0) this.print(...pick(FILLER)(c));
        break;
      }
    }
  }
}
