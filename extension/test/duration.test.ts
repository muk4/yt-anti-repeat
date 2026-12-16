import { describe, expect, it } from "vitest";
import { fromMilliseconds, isDurationUnit, toMilliseconds } from "../src/core/duration";

const HOUR_MS = 60 * 60 * 1000;

describe("toMilliseconds", () => {
  it.each([
    ["h", 1, 1 * HOUR_MS],
    ["h", 12, 12 * HOUR_MS],
    ["d", 1, 24 * HOUR_MS],
    ["d", 14, 336 * HOUR_MS],
    ["w", 1, 168 * HOUR_MS],
    ["w", 2, 336 * HOUR_MS],
    ["mo", 1, 720 * HOUR_MS],
    ["mo", 6, 4320 * HOUR_MS],
  ] as const)("converts a duration in every unit to milliseconds", (unit, amount, expected) => {
    expect(toMilliseconds({ amount, unit })).toBe(expected);
  });
});

describe("fromMilliseconds", () => {
  it.each([
    [2 * 24 * HOUR_MS, { amount: 2, unit: "d" }],
    [2 * 168 * HOUR_MS, { amount: 2, unit: "w" }],
    [720 * HOUR_MS, { amount: 1, unit: "mo" }],
    [3 * HOUR_MS, { amount: 3, unit: "h" }],
    [0, { amount: 0, unit: "h" }],
  ] as const)("picks the largest whole unit for %i milliseconds", (milliseconds, expected) => {
    expect(fromMilliseconds(milliseconds)).toEqual(expected);
  });

  it("falls back to hours for a value that fits no whole unit", () => {
    expect(fromMilliseconds(90 * 60 * 1000)).toEqual({ amount: 1.5, unit: "h" });
  });

  it("round-trips every unit", () => {
    for (const unit of ["h", "d", "w", "mo"] as const) {
      expect(fromMilliseconds(toMilliseconds({ amount: 3, unit }))).toEqual({ amount: 3, unit });
    }
  });
});

describe("isDurationUnit", () => {
  it.each(["h", "d", "w", "mo"])("accepts %s", (unit) => {
    expect(isDurationUnit(unit)).toBe(true);
  });

  it.each(["m", "y", "", "H", 5, null, undefined])("rejects %s", (value) => {
    expect(isDurationUnit(value)).toBe(false);
  });
});
