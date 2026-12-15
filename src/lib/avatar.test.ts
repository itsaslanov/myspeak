import { describe, it, expect } from "vitest";
import { isMemoji, memojiValue, coerceAvatar } from "./avatar";

describe("memojiValue", () => {
  it("turns an index into a stored value", () => {
    expect(memojiValue(3)).toBe("memoji:3");
  });
});

describe("isMemoji", () => {
  it("accepts a valid memoji", () => {
    expect(isMemoji("memoji:0")).toBe(true);
  });

  it("rejects an old emoji", () => {
    expect(isMemoji("😀")).toBe(false);
  });

  it("rejects a number that's too big", () => {
    expect(isMemoji("memoji:99")).toBe(false);
  });

  it("rejects a negative number", () => {
    expect(isMemoji("memoji:-1")).toBe(false);
  });

  it("rejects a non-number", () => {
    expect(isMemoji("memoji:foo")).toBe(false);
  });

  it("rejects a non-string", () => {
    expect(isMemoji(null)).toBe(false);
    expect(isMemoji(undefined)).toBe(false);
  });
});

describe("coerceAvatar", () => {
  it("turns an old emoji into the default memoji", () => {
    expect(coerceAvatar("😀")).toBe("memoji:0");
  });

  // 👉 now you: "memoji:5" should stay "memoji:5"
  it("keeps the valid memoji value", () => {
    expect(coerceAvatar("memoji:5")).toBe("memoji:5");
  });
});