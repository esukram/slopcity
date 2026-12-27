/**
 * One palette for all models. Ground tones are muted; saturated colours are for roofs, signs and
 * small accents only.
 */
export const C = {
  // ground
  lawn: 0x86a860,
  lawnDark: 0x6d9152,
  pavement: 0xc3bcae,
  plaza: 0xd6cdbb,
  asphalt: 0x565a63,
  soil: 0xa5825f,
  gravel: 0xa9a08f,
  sand: 0xddc99b,
  pool: 0x58b7c9,
  // walls
  white: 0xf3eee2,
  cream: 0xecdcb8,
  sandstone: 0xd9bd8f,
  brick: 0xb4614a,
  brickDark: 0x8f4b40,
  concrete: 0xc2beb4,
  concreteDark: 0x98958f,
  slate: 0x74818f,
  timber: 0x9c7350,
  tintable: 0xffffff,
  // roofs
  roofRed: 0xb0503f,
  roofBrown: 0x80584a,
  roofSlate: 0x56647a,
  roofGreen: 0x5c8a6c,
  roofTar: 0x6c6a68,
  roofGravel: 0x9d978a,
  // metal and machines
  steel: 0xa3afb8,
  steelDark: 0x5d6873,
  dark: 0x3b424d,
  rust: 0xa8623c,
  // accents
  red: 0xd3493b,
  orange: 0xe58a3a,
  yellow: 0xf0bd45,
  blue: 0x3f7fbe,
  teal: 0x3d9a94,
  // plants
  leaf: 0x5f8f4a,
  leafLight: 0x83ab52,
  pine: 0x3f7050,
  trunk: 0x74573f,
} as const;

/** Colour schemes for walls marked as tintable, one set per zone type. */
export const SCHEMES = {
  residential: [0xefdfbd, 0xe3b591, 0xc9d3c0, 0xdc9a80, 0xb9cad6, 0xf2ead8],
  commercial: [0xdfe3e6, 0xc9b79c, 0xa9bccb, 0xd8a48a, 0xb7c9bd, 0xe9dcc3],
  industrial: [0xc6b495, 0xa7b0b5, 0xb98d72, 0x9fb0a2, 0xc9c2b2, 0xa88f7d],
  none: [0xffffff],
} as const;
