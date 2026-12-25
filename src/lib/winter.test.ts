import { describe, expect, it } from "vitest";
import { bulbPositions, isWinterActive, snowCap, winterMode, wireSags, wireY } from "./winter";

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
  it("fit the container in sags of about 128px with bulbs about every 27px", () => {
    for (const width of [358, 700, 960]) {
      const { count, sagWidth } = wireSags(width);
      expect(count * sagWidth).toBeCloseTo(width);
      expect(Math.abs(sagWidth - 128)).toBeLessThan(25);
      expect(wireY(0, sagWidth)).toBe(0);
      expect(wireY(sagWidth / 2, sagWidth)).toBeCloseTo(10);

      const bulbs = bulbPositions(width);
      expect(Math.abs(bulbs[1].x - bulbs[0].x - 27)).toBeLessThan(1.5);
      expect(bulbs.every((b) => b.x > 0 && b.x < width)).toBe(true);
    }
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
});
