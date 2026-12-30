/** Line icons on a 24 pixel grid. */
const PATHS = {
  query: "M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.3 15.3 20 20",
  bulldoze: "M3 8v9M3 17h3M6 13h9l1-6h-5v6M6 13v4h12a2 2 0 0 0 0-4h-2M9 17v0M14 17v0",
  land: "M2 18 9 7l4 6 2.5-3.5L22 18zM6.5 11l2.5 1.5 2-1.8",
  zones: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  road: "M8 3 4 21M16 3l4 18M12 4v3M12 10.5v3M12 17v3",
  rail: "M8 3v18M16 3v18M5 6h14M5 11h14M5 16h14",
  power: "M13.5 2 5 13.5h6L9.5 22 19 9.5h-6.2z",
  water: "M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11zM9 14.5a3 3 0 0 0 2.5 2.7",
  safety: "M12 3 5 5.5V12c0 4.500 3 7.500 7 9 4-1.500 7-4.500 7-9V5.500zM9 12l2.200 2.200L15.500 9.500",
  civic: "M3 9l9-5 9 5zM5 9v9M10 9v9M14 9v9M19 9v9M3 20h18",
  park: "M12 21v-6M12 15c-4 0-6-2.300-6-5.200C6 6 9 3 12 3s6 3 6 6.800c0 2.900-2 5.200-6 5.200zM7 21h10",
  special: "M12 3v4M9 21V9l3-2 3 2v12M5 21v-7l4-2M19 21v-7l-4-2M3 21h18",
  budget: "M4 7h16v11H4zM4 11h16M8 15h3",
  graph: "M4 4v16h16M7 15l4-5 3 3 5-7",
  rules: "M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7",
  people:
    "M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM3 20c0-3.500 2.500-6 6-6s6 2.500 6 6M16 4.500a3.500 3.500 0 0 1 0 6M17.500 14c2.200.800 3.500 3 3.500 6",
  news: "M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M7 9h7M7 12.500h7M7 16h4",
  city: "M4 20h16M6 20V10l5-3v13M11 20V4h7v16M14 8h1M14 12h1M14 16h1",
  left: "M4 12a8 8 0 1 0 2.500-5.800M4 3v5h5",
  right: "M20 12a8 8 0 1 1-2.500-5.800M20 3v5h-5",
  pause: "M8 5v14M16 5v14",
  play: "M8 5l10 7-10 7z",
  close: "M6 6l12 12M18 6 6 18",
  bin: "M4 7h16M9 7V4h6v3M6.500 7l1 13h9l1-13M10 11v5M14 11v5",
  save: "M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6",
  export: "M12 4v11M8 11l4 4 4-4M4 17v3h16v-3",
  open: "M3 19V5h6l2 3h9v3M3 19l3-8h16l-3 8z",
  map: "M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14",
  below: "M3 8l9-5 9 5-9 5zM3 12.500l9 5 9-5M3 17l9 5 9-5",
  help: "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.700.300-1 .800-1 1.700M12 16.800v0",
} as const;
export type IconName = keyof typeof PATHS;

export function icon(name: IconName): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("icon");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", PATHS[name]);
  svg.append(path);
  return svg;
}
