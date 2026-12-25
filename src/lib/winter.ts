/*
 * Winter effect: when it shows, and the shapes it draws. Kept free of the DOM
 * so it can be tested; WinterEffects.tsx does the measuring and painting.
 */

export type WinterMode = "auto" | "on" | "off";

/** VITE_WINTER_EFFECTS: "auto" (December 1 to January 28), "on" or "off". */
export function winterMode(value: string | undefined = import.meta.env.VITE_WINTER_EFFECTS): WinterMode {
  return value === "on" || value === "off" ? value : "auto";
}

export function isWinterActive(mode: WinterMode = winterMode(), today: Date = new Date()): boolean {
  if (mode !== "auto") return mode === "on";
  const month = today.getMonth();
  return month === 11 || (month === 0 && today.getDate() <= 28);
}

export interface Point {
  x: number;
  y: number;
}

const SAG_WIDTH = 128;
const SAG_DEPTH = 10;
const BULB_SPACING = 27;

/** The wire as whole sags of about 128px, so it always ends at the container's edge. */
export function wireSags(width: number): { count: number; sagWidth: number } {
  const count = Math.max(1, Math.round(width / SAG_WIDTH));
  return { count, sagWidth: width / count };
}

/** How far the wire hangs below its start at `x`. */
export function wireY(x: number, sagWidth: number): number {
  const t = (((x % sagWidth) + sagWidth) % sagWidth) / sagWidth;
  return 4 * SAG_DEPTH * t * (1 - t);
}

/** Bulb positions along the wire, about 27px apart and inset half a gap at both ends. */
export function bulbPositions(width: number): Point[] {
  const count = Math.max(1, Math.round(width / BULB_SPACING));
  const gap = width / count;
  const { sagWidth } = wireSags(width);
  return Array.from({ length: count }, (_, i) => {
    const x = (i + 0.5) * gap;
    return { x, y: wireY(x, sagWidth) };
  });
}

/** Small seeded generator (mulberry32): the same seed always gives the same snow. */
function seededRandom(seed: string): () => number {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A smooth random curve between `min` and `max`, with a new value every `step` px. */
function smoothNoise(random: () => number, width: number, step: number, min: number, max: number) {
  const values = Array.from({ length: Math.ceil(width / step) + 2 }, () => min + random() * (max - min));
  return (x: number) => {
    const i = Math.floor(x / step);
    const t = (1 - Math.cos((x / step - i) * Math.PI)) / 2;
    return values[i] * (1 - t) + values[i + 1] * t;
  };
}

/** Height of a rounded card's outline below its top edge, at `x`. */
function cardEdgeY(x: number, width: number, radius: number): number {
  const inCorner = radius - Math.min(x, width - x);
  return inCorner > 0 ? radius - Math.sqrt(Math.max(0, radius * radius - inCorner * inCorner)) : 0;
}

const RIDGE_ABOVE = { min: 3, max: 8 };
const DIP_BELOW = { min: 1, max: 4 };
const POINT_STEP = 5;
const TAPER = 34;

/**
 * Outline of the snow on a card, relative to the card's top left corner: an
 * uneven ridge above the edge and a softer dip below it. Both follow the
 * rounded corners and meet on the card's outline at either end.
 */
export function snowCap(seed: string, width: number, cornerRadius: number): { ridge: Point[]; dip: Point[] } {
  const radius = Math.min(cornerRadius, width / 2);
  const random = seededRandom(seed);
  const above = smoothNoise(random, width, 19 + random() * 8, RIDGE_ABOVE.min, RIDGE_ABOVE.max);
  const below = smoothNoise(random, width, 12 + random() * 6, DIP_BELOW.min, DIP_BELOW.max);

  const start = radius * 0.3;
  const length = width - start * 2;
  const steps = Math.max(2, Math.round(length / POINT_STEP));
  const taper = Math.min(TAPER, length / 2);
  const ridge: Point[] = [];
  const dip: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const along = (i / steps) * length;
    const x = start + along;
    const t = Math.min(1, Math.min(along, length - along) / taper);
    const fullness = t * t * (3 - 2 * t);
    const edge = cardEdgeY(x, width, radius);
    ridge.push({ x, y: edge - above(x) * fullness });
    dip.push({ x, y: edge + below(x) * fullness });
  }
  return { ridge, dip };
}
