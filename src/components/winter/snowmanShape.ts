/** Drawing units of a snowman: 88 wide, 100 tall, standing at y = 98 with its middle at x = 44. */
export const VIEW = { width: 88, height: 100, middle: 44, ground: 98 };
/** Rendered width in px, so one drawing unit is 0.84px. */
export const SNOWMAN_WIDTH = 74;
const PX_PER_UNIT = SNOWMAN_WIDTH / VIEW.width;

const baseRadius = (size: number) => 8 + 12 * size;

/** Radius in px of a ball in the hand: the size it will have as a base. */
export const ballRadius = (size: number) => baseRadius(size) * PX_PER_UNIT;

export interface Ball {
  y: number;
  r: number;
}

/** The balls from the bottom up, each sunk a little into the one below. */
export function stackBalls(sizes: number[]): Ball[] {
  const radii = sizes.map((size, i) => (i === 0 ? baseRadius(size) : i === 1 ? 6.5 + 8.5 * size : 6 + 5.5 * size));
  const balls: Ball[] = [];
  radii.forEach((r, i) => {
    const below = balls[i - 1];
    balls.push({ r, y: below ? below.y - (below.r + r) * (i === 1 ? 0.72 : 0.82) : VIEW.ground - r });
  });
  return balls;
}

/** Height in px of the top of a stack, above the line. */
export function stackHeight(sizes: number[]): number {
  const balls = stackBalls(sizes);
  const top = balls[balls.length - 1];
  return (VIEW.height - top.y + top.r) * PX_PER_UNIT;
}

const HEADSETS = ["#3b82f6", "#f43f5e", "#10b981", "#f59e0b", "#8b5cf6"];
const SCARVES = ["", "#dc2626", "", "#0d9488", "#7c3aed", ""];

/** Small differences that make each snowman its own. Neighbours never match. */
export const looksOf = (id: number) => ({
  headset: HEADSETS[(id - 1) % HEADSETS.length],
  scarf: SCARVES[id % SCARVES.length],
  smile: id % 3,
});
