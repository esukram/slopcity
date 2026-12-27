import type { City } from "./city.ts";

export interface Ordinance {
  key: string;
  name: string;
  text: string;
  /** Dollars per year and 1,000 people; negative values are income. */
  cost: number;
}

export const ORDINANCES: readonly Ordinance[] = [
  { key: "detectors", name: "Smoke detectors", text: "Fires start less often. Toast is reported weekly.", cost: 25 },
  { key: "watch", name: "Neighbourhood watch", text: "Lowers crime a little and raises gossip a lot.", cost: 30 },
  { key: "cleanair", name: "Clean air act", text: "A fifth less pollution. Industry grumbles.", cost: 35 },
  { key: "clinics", name: "Free clinics", text: "Improves health where hospitals are far away.", cost: 40 },
  { key: "reading", name: "Reading campaign", text: "Raises education slowly but surely.", cost: 35 },
  { key: "saving", name: "Energy saving", text: "Homes and firms need 12% less electricity.", cost: 30 },
  { key: "ads", name: "Tourist advertising", text: "Attracts shops. Slogan pending since spring.", cost: 45 },
  { key: "parking", name: "Parking fines", text: "Brings in money and annoys residents.", cost: -40 },
  { key: "casino", name: "Legal gambling", text: "Brings in a lot of money and some interesting people.", cost: -75 },
];

export const has = (c: City, key: string): boolean => c.policy.ordinances.includes(key);

/** Dollars per year at the current size of the city; negative values are income. */
export const ordinanceCost = (c: City, o: Ordinance): number => (o.cost * c.stats.people) / 1000;
