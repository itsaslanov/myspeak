/*
 * Winter effect: when it shows, and the shapes it draws. Kept free of the DOM
 * so it can be tested; components/winter does the drawing.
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

const SAG_WIDTH = 136;
export const SAG_DEPTH = 12;
const BULB_SPACING = 36;

/** The wire as whole sags of about 136px, so it always ends at the container's edge. */
export function wireSags(width: number): { count: number; sagWidth: number } {
  const count = Math.max(1, Math.round(width / SAG_WIDTH));
  return { count, sagWidth: width / count };
}

/** How far the wire hangs below its start at `x`. */
export function wireY(x: number, sagWidth: number): number {
  const t = (((x % sagWidth) + sagWidth) % sagWidth) / sagWidth;
  return 4 * SAG_DEPTH * t * (1 - t);
}

/** SVG path of the whole wire. A quadratic curve reaches half its control point's depth. */
export function wirePath(width: number): string {
  const { count, sagWidth } = wireSags(width);
  let path = "M0 0";
  for (let i = 0; i < count; i++) path += ` Q${(i + 0.5) * sagWidth} ${SAG_DEPTH * 2} ${(i + 1) * sagWidth} 0`;
  return path;
}

/** Bulb positions along the wire, about 36px apart and inset half a gap at both ends. */
export function bulbPositions(width: number): Point[] {
  const count = Math.max(1, Math.round(width / BULB_SPACING));
  const gap = width / count;
  const { sagWidth } = wireSags(width);
  return Array.from({ length: count }, (_, i) => {
    const x = (i + 0.5) * gap;
    return { x, y: wireY(x, sagWidth) };
  });
}

/** Seconds for one glow to travel the whole string: slow enough to never feel like flashing. */
export function glowCycle(bulbCount: number): number {
  return Math.max(6, bulbCount * 0.24);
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

/** Snow rolled off a cap, 0 (none) to 1 (all gone), in equal steps along the card. */
export type Carved = number[];
export const CARVE_STEPS = 48;

/** Takes snow away around `at` (0 to 1 along the card), as a rolling ball does. */
export function carve(carved: Carved, at: number): Carved {
  return Array.from({ length: CARVE_STEPS + 1 }, (_, i) => {
    const distance = (i / CARVE_STEPS - at) * 14;
    return Math.min(1, (carved[i] ?? 0) + 0.55 * Math.exp(-distance * distance));
  });
}

/** A little snow settles back. Returns [] once the cap is whole again. */
export function regrow(carved: Carved, amount: number): Carved {
  const next = carved.map((value) => Math.max(0, value - amount));
  return next.some((value) => value > 0) ? next : [];
}

function carvedAt(carved: Carved, along: number): number {
  if (carved.length === 0) return 0;
  const at = Math.min(Math.max(along, 0), 1) * CARVE_STEPS;
  const i = Math.min(Math.floor(at), CARVE_STEPS - 1);
  return carved[i] + (carved[i + 1] - carved[i]) * (at - i);
}

/**
 * Outline of the snow on a card, relative to the card's top left corner: an
 * uneven ridge above the edge and a softer dip below it. Both follow the
 * rounded corners and meet on the card's outline at either end.
 */
export function snowCap(seed: string, width: number, cornerRadius: number, carved: Carved = []): { ridge: Point[]; dip: Point[] } {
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
    const fullness = t * t * (3 - 2 * t) * (1 - 0.88 * carvedAt(carved, x / width));
    const edge = cardEdgeY(x, width, radius);
    ridge.push({ x, y: edge - above(x) * fullness });
    dip.push({ x, y: edge + below(x) * fullness });
  }
  return { ridge, dip };
}

/** Closed SVG path of the snow on a card. */
export function snowCapPath(seed: string, width: number, cornerRadius: number, carved: Carved = []): string {
  const { ridge, dip } = snowCap(seed, width, cornerRadius, carved);
  const n = (value: number) => value.toFixed(1);
  const smooth = (points: Point[]) => {
    let path = "";
    for (let i = 1; i < points.length - 1; i++) {
      const next = points[i + 1];
      path += ` Q${n(points[i].x)} ${n(points[i].y)} ${n((points[i].x + next.x) / 2)} ${n((points[i].y + next.y) / 2)}`;
    }
    const last = points[points.length - 1];
    return `${path} L${n(last.x)} ${n(last.y)}`;
  };
  return `M${n(ridge[0].x)} ${n(ridge[0].y)}${smooth(ridge)}${smooth([...dip].reverse())} Z`;
}

/* Throwing: a snowball let go at speed flies on instead of being put down. */

export interface Sample extends Point {
  time: number;
}

/** Only the last moments before letting go decide how hard a ball is thrown. */
const FLICK_WINDOW_MS = 90;
const MAX_THROW = 1900;

/** Speed in px per second at the moment of letting go; 0 if the hand had already stopped. */
export function flick(samples: Sample[], now: number): Point & { speed: number } {
  const recent = samples.filter((sample) => now - sample.time <= FLICK_WINDOW_MS);
  if (recent.length < 2) return { x: 0, y: 0, speed: 0 };
  const first = recent[0];
  const last = recent[recent.length - 1];
  const seconds = Math.max(now - first.time, 16) / 1000;
  const x = (last.x - first.x) / seconds;
  const y = (last.y - first.y) / seconds;
  const speed = Math.hypot(x, y);
  const scale = speed > MAX_THROW ? MAX_THROW / speed : 1;
  return { x: x * scale, y: y * scale, speed: speed * scale };
}

/** What to call the nth hit in a row. */
export function hitWord(streak: number): string {
  return ["Splat!", "Double!", "Triple!"][streak - 1] ?? `×${streak}`;
}

/*
 * Snowmen: each is three hand-rolled snowballs, dressed with bulbs from the
 * string. They stand on a line; finished ones pair up two by two.
 */

export const SNOWBALLS = 3;
export const MAX_LIGHTS = 7;

export interface Snowman {
  id: number;
  /** Where it was put on the line, 0 to 1. Neighbours can nudge it a little. */
  x: number;
  /** Size of each snowball as it was rolled, 0 to 1, from the bottom up. */
  balls: number[];
  /** Bulbs it wears, by their position on the string. */
  lights: number[];
  partner?: number;
}

export type SnowmenAction =
  | { type: "start"; size: number; x: number }
  | { type: "stack"; id: number; size: number }
  | { type: "light"; id: number; bulb: number }
  | { type: "clear" };

export const isFinished = (snowman: Snowman) => snowman.balls.length === SNOWBALLS;

export const canWearLight = (snowman: Snowman) => isFinished(snowman) && snowman.lights.length < MAX_LIGHTS;

const unit = (value: number) => Math.min(1, Math.max(0, value));

/** A finished snowman without a partner goes to the nearest other one. */
function pairUp(snowmen: Snowman[], id: number): Snowman[] {
  const self = snowmen.find((man) => man.id === id);
  if (!self || !isFinished(self) || self.partner !== undefined) return snowmen;
  const [match] = snowmen
    .filter((man) => man.id !== id && isFinished(man) && man.partner === undefined)
    .sort((a, b) => Math.abs(a.x - self.x) - Math.abs(b.x - self.x));
  if (!match) return snowmen;
  return snowmen.map((man) =>
    man.id === id ? { ...man, partner: match.id } : man.id === match.id ? { ...man, partner: id } : man
  );
}

export function snowmenReducer(snowmen: Snowman[], action: SnowmenAction): Snowman[] {
  switch (action.type) {
    case "start": {
      const id = snowmen.reduce((max, man) => Math.max(max, man.id), 0) + 1;
      return [...snowmen, { id, x: unit(action.x), balls: [unit(action.size)], lights: [] }];
    }
    case "stack":
      return pairUp(
        snowmen.map((man) => (man.id === action.id && !isFinished(man) ? { ...man, balls: [...man.balls, unit(action.size)] } : man)),
        action.id
      );
    case "light":
      if (snowmen.some((man) => man.lights.includes(action.bulb))) return snowmen;
      return snowmen.map((man) => (man.id === action.id && canWearLight(man) ? { ...man, lights: [...man.lights, action.bulb] } : man));
    case "clear":
      return [];
  }
}

const SINGLE_WIDTH = 46;
const COUPLE_WIDTH = 82;
/** Distance between the two of a couple: close enough to hold hands. */
export const COUPLE_GAP = 40;
/** How tightly a crowd may stand before the line counts as full. */
const TIGHTEST = 0.6;

const groupsOf = (snowmen: Snowman[]) =>
  snowmen
    .filter((man) => man.partner === undefined || man.id < man.partner)
    .map((man) => {
      const partner = snowmen.find((other) => other.id === man.partner);
      const members = partner ? [man, partner].sort((a, b) => a.x - b.x || a.id - b.id) : [man];
      return {
        members,
        width: partner ? COUPLE_WIDTH : SINGLE_WIDTH,
        x: members.reduce((sum, member) => sum + member.x, 0) / members.length,
      };
    });

export function hasRoom(snowmen: Snowman[], width: number): boolean {
  const taken = groupsOf(snowmen).reduce((sum, group) => sum + group.width, 0);
  return (taken + SINGLE_WIDTH) * TIGHTEST <= width;
}

/** Centre of every snowman on a line of `width` px: as close as possible to where they were put, without overlapping. */
export function arrange(snowmen: Snowman[], width: number): Map<number, number> {
  const groups = groupsOf(snowmen).sort((a, b) => a.x - b.x || a.members[0].id - b.members[0].id);
  const needed = groups.reduce((sum, group) => sum + group.width, 0);
  const tight = needed > 0 ? Math.min(1, width / needed) : 1;

  let free = 0;
  const lefts = groups.map((group) => {
    const left = Math.max(free, group.x * width - (group.width * tight) / 2);
    free = left + group.width * tight;
    return left;
  });
  let limit = width;
  for (let i = groups.length - 1; i >= 0; i--) {
    lefts[i] = Math.min(lefts[i], limit - groups[i].width * tight);
    limit = lefts[i];
  }

  const centres = new Map<number, number>();
  groups.forEach((group, i) => {
    const middle = lefts[i] + (group.width * tight) / 2;
    if (group.members.length === 1) centres.set(group.members[0].id, middle);
    else group.members.forEach((member, side) => centres.set(member.id, middle + (side - 0.5) * COUPLE_GAP * tight));
  });
  return centres;
}

const SNOWMEN_KEY = "myspeak:snowmen";

export function loadSnowmen(): Snowman[] {
  try {
    const saved = JSON.parse(localStorage.getItem(SNOWMEN_KEY) || "[]") as unknown;
    if (!Array.isArray(saved)) return [];
    const numbers = (value: unknown) => (Array.isArray(value) ? value.filter((n): n is number => Number.isFinite(n)) : []);
    const snowmen = saved.slice(0, 60).flatMap((man: Partial<Snowman> | null): Snowman[] => {
      const balls = numbers(man?.balls).slice(0, SNOWBALLS).map(unit);
      if (!man || !Number.isInteger(man.id) || !Number.isFinite(man.x) || balls.length === 0) return [];
      return [{ id: man.id!, x: unit(man.x!), balls, lights: numbers(man.lights).slice(0, MAX_LIGHTS), partner: man.partner }];
    });
    // A partnership only counts when both sides agree.
    return snowmen.map((man) =>
      snowmen.some((other) => other.id === man.partner && other.partner === man.id && other.id !== man.id) ? man : { ...man, partner: undefined }
    );
  } catch {
    return [];
  }
}

export function saveSnowmen(snowmen: Snowman[]): void {
  try { localStorage.setItem(SNOWMEN_KEY, JSON.stringify(snowmen)); } catch {}
}
