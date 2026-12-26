import { describe, expect, it } from "vitest";
import {
  MAX_LIGHTS,
  arrange,
  bulbPositions,
  carve,
  flick,
  glowCycle,
  hasRoom,
  hitWord,
  isWinterActive,
  regrow,
  snowCap,
  snowmenReducer,
  winterMode,
  wireSags,
  wireY,
} from "./winter";
import type { Snowman, SnowmenAction } from "./winter";

describe("isWinterActive", () => {
  it("runs from December 1 to January 28 in auto mode", () => {
    const on = (month: number, day: number) => isWinterActive("auto", new Date(2026, month - 1, day, 12));
    expect([on(11, 30), on(12, 1), on(12, 31), on(1, 1), on(1, 28), on(1, 29), on(7, 1)]).toEqual([
      false, true, true, true, true, false, false,
    ]);
  });

  it("can be forced on or off, and treats anything else as auto", () => {
    expect(isWinterActive("on", new Date(2026, 6, 1))).toBe(true);
    expect(isWinterActive("off", new Date(2026, 11, 25))).toBe(false);
    expect([winterMode("on"), winterMode("off"), winterMode("auto"), winterMode("yes"), winterMode("")]).toEqual([
      "on", "off", "auto", "auto", "auto",
    ]);
  });
});

describe("string lights", () => {
  it("fit the container in sags of about 136px with bulbs about every 36px", () => {
    for (const width of [358, 700, 960]) {
      const { count, sagWidth } = wireSags(width);
      expect(count * sagWidth).toBeCloseTo(width);
      expect(Math.abs(sagWidth - 136)).toBeLessThan(25);
      expect(wireY(0, sagWidth)).toBe(0);
      expect(wireY(sagWidth / 2, sagWidth)).toBeCloseTo(12);

      const bulbs = bulbPositions(width);
      expect(Math.abs(bulbs[1].x - bulbs[0].x - 36)).toBeLessThan(2);
      expect(bulbs.every((b) => b.x > 0 && b.x < width)).toBe(true);
    }
  });

  it("glow slowly, each bulb well under three times a second", () => {
    for (const count of [10, 27, 60]) expect(glowCycle(count)).toBeGreaterThanOrEqual(6);
  });
});

describe("throwing", () => {
  const drag = (pxPerStep: number, steps = 8) => Array.from({ length: steps }, (_, i) => ({ x: i * pxPerStep, y: 0, time: i * 16 }));

  it("tells a flick from putting a ball down", () => {
    expect(flick(drag(20), 7 * 16).speed).toBeGreaterThan(900);
    expect(flick(drag(2), 7 * 16).speed).toBeLessThan(150);
    // Fast on the way, but held still before letting go.
    expect(flick(drag(40), 7 * 16 + 200).speed).toBe(0);
  });

  it("caps how hard a ball can fly and keeps its direction", () => {
    const thrown = flick(drag(200), 7 * 16);
    expect(thrown.speed).toBeCloseTo(1900);
    expect(thrown.x).toBeCloseTo(1900);
    expect(thrown.y).toBe(0);
  });

  it("counts hits in a row", () => {
    expect([1, 2, 3, 4, 12].map(hitWord)).toEqual(["Splat!", "Double!", "Triple!", "×4", "×12"]);
  });
});

describe("snowmen", () => {
  const run = (snowmen: Snowman[], ...actions: SnowmenAction[]) => actions.reduce(snowmenReducer, snowmen);
  const build = (snowmen: Snowman[], x: number, size = 0.5) => {
    const started = run(snowmen, { type: "start", size, x });
    const { id } = started[started.length - 1];
    return run(started, { type: "stack", id, size }, { type: "stack", id, size });
  };

  it("keep the sizes they were rolled at, three balls each", () => {
    const [man] = run([], { type: "start", size: 0.9, x: 0.5 }, { type: "stack", id: 1, size: 0.4 }, { type: "stack", id: 1, size: 0.1 }, { type: "stack", id: 1, size: 1 });
    expect(man.balls).toEqual([0.9, 0.4, 0.1]);
  });

  it("pair up two by two once finished, with the nearest single", () => {
    const one = build([], 0.1);
    expect(one[0].partner).toBeUndefined();
    const unfinished = run(one, { type: "start", size: 0.5, x: 0.2 });
    expect(unfinished.every((man) => man.partner === undefined)).toBe(true);

    let crowd = build(one, 0.9);
    expect(crowd.map((man) => man.partner)).toEqual([2, 1]);
    crowd = build(crowd, 0.5);
    expect(crowd[2].partner).toBeUndefined();
    crowd = build(crowd, 0.6);
    expect(crowd.map((man) => man.partner)).toEqual([2, 1, 4, 3]);
  });

  it("wear each bulb once, only when finished, up to the limit", () => {
    expect(run([], { type: "start", size: 1, x: 0 }, { type: "light", id: 1, bulb: 3 })[0].lights).toEqual([]);
    let crowd = build(build([], 0.2), 0.8);
    crowd = run(crowd, { type: "light", id: 1, bulb: 3 }, { type: "light", id: 2, bulb: 3 });
    expect(crowd.map((man) => man.lights)).toEqual([[3], []]);
    for (let bulb = 4; bulb < 30; bulb++) crowd = run(crowd, { type: "light", id: 1, bulb });
    expect(crowd[0].lights).toHaveLength(MAX_LIGHTS);
  });

  it("stand inside the line without overlapping, couples side by side", () => {
    const crowd = build(build(build([], 0), 1), 0.02);
    const at = arrange(crowd, 800);
    expect(at.get(2)! - at.get(1)!).toBeCloseTo(40);
    expect([...at.values()].every((x) => x >= 20 && x <= 780)).toBe(true);
    expect(Math.abs(at.get(3)! - at.get(1)!)).toBeGreaterThan(40);
  });

  it("make room for each other until the line is full", () => {
    let crowd: Snowman[] = [];
    while (hasRoom(crowd, 185)) crowd = build(crowd, 0.5);
    expect(crowd.length).toBeGreaterThanOrEqual(6);
    const xs = [...arrange(crowd, 185).values()].sort((a, b) => a - b);
    expect(xs[0]).toBeGreaterThan(0);
    expect(xs[xs.length - 1]).toBeLessThan(185);
    expect(xs.every((x, i) => i === 0 || x - xs[i - 1] > 14)).toBe(true);
  });
});

describe("snowCap", () => {
  const width = 306;
  const radius = 20;

  it("stays within 3 to 8px above and 1 to 4px below the edge", () => {
    for (const seed of ["duo", "trio", "stack", "4"]) {
      const { ridge, dip } = snowCap(seed, width, radius);
      const flat = (p: { x: number }) => p.x > 45 && p.x < width - 45;
      expect(ridge.filter(flat).every((p) => p.y <= -3 && p.y >= -8)).toBe(true);
      expect(dip.filter(flat).every((p) => p.y >= 1 && p.y <= 4)).toBe(true);
    }
  });

  it("tapers to nothing on the rounded corners", () => {
    const { ridge, dip } = snowCap("duo", width, radius);
    for (const [top, bottom] of [[ridge[0], dip[0]], [ridge[ridge.length - 1], dip[dip.length - 1]]]) {
      expect(top.y).toBeCloseTo(bottom.y);
      const fromCentre = radius - Math.min(top.x, width - top.x);
      expect(Math.hypot(fromCentre, radius - top.y)).toBeCloseTo(radius);
    }
  });

  it("is stable for a card and different between cards", () => {
    expect(snowCap("duo", width, radius)).toEqual(snowCap("duo", width, radius));
    expect(snowCap("duo", width, radius)).not.toEqual(snowCap("trio", width, radius));
  });

  it("gets thinner where snow was rolled off, and grows back", () => {
    const middle = (carved: number[]) => snowCap("duo", width, radius, carved).ridge.find((p) => p.x > width / 2)!.y;
    const rolled = carve(carve([], 0.5), 0.5);
    expect(middle(rolled)).toBeGreaterThan(-1.5);
    expect(middle([])).toBeLessThan(-2.9);
    expect(regrow(rolled, 1)).toEqual([]);
  });
});
