import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, validateSettings } from "../src/shared/settings";

describe("DEFAULT_SETTINGS", () => {
  it("matches the spec defaults", () => {
    expect(DEFAULT_SETTINGS).toEqual({
      enabled: true,
      thresholdPct: 80,
      cooldownMs: 48 * 60 * 60 * 1000,
      windowCount: 1,
      windowMs: 14 * 24 * 60 * 60 * 1000,
      maxSkipAttempts: 3,
    });
  });
});

describe("validateSettings", () => {
  it.each([
    ["missing input", undefined],
    ["null", null],
    ["a string", "enabled"],
    ["an array", []],
  ])("falls back to defaults for %s", (_label, raw) => {
    expect(validateSettings(raw)).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps valid stored values", () => {
    const stored = {
      enabled: false,
      thresholdPct: 55,
      cooldownMs: 0,
      windowCount: 9,
      windowMs: 1,
      maxSkipAttempts: 20,
    };

    expect(validateSettings(stored)).toEqual(stored);
  });

  it("accepts the outer edges of the threshold range", () => {
    expect(validateSettings({ thresholdPct: 1 }).thresholdPct).toBe(1);
    expect(validateSettings({ thresholdPct: 100 }).thresholdPct).toBe(100);
  });

  it.each([
    ["below the threshold range", { thresholdPct: 0 }],
    ["above the threshold range", { thresholdPct: 101 }],
    ["a non-numeric threshold", { thresholdPct: "80" }],
    ["an infinite threshold", { thresholdPct: Number.POSITIVE_INFINITY }],
    ["a negative cooldown", { cooldownMs: -1 }],
    ["a zero window", { windowMs: 0 }],
    ["a fractional window count", { windowCount: 1.5 }],
    ["a zero window count", { windowCount: 0 }],
    ["a fractional attempt count", { maxSkipAttempts: 2.5 }],
    ["a zero attempt count", { maxSkipAttempts: 0 }],
    ["a non-boolean enabled flag", { enabled: "yes" }],
  ])("restores the default for %s", (_label, raw) => {
    expect(validateSettings(raw)).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps valid fields while restoring invalid ones", () => {
    expect(
      validateSettings({
        enabled: false,
        thresholdPct: 500,
        cooldownMs: 1000,
        windowCount: 0,
        windowMs: 2000,
        maxSkipAttempts: 7,
      }),
    ).toEqual({
      enabled: false,
      thresholdPct: DEFAULT_SETTINGS.thresholdPct,
      cooldownMs: 1000,
      windowCount: DEFAULT_SETTINGS.windowCount,
      windowMs: 2000,
      maxSkipAttempts: 7,
    });
  });
});
