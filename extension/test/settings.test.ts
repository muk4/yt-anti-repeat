import { describe, expect, it } from "vitest";
import { fromMilliseconds, toMilliseconds } from "../src/core/duration";
import { DEFAULT_SETTINGS, parseSettingsNumber, SETTINGS_LIMITS, settingsChange, validateSettings } from "../src/core/settings";

describe("DEFAULT_SETTINGS", () => {
  it("matches the spec defaults", () => {
    expect(DEFAULT_SETTINGS).toEqual({
      enabled: true,
      thresholdPercentage: 80,
      cooldownMs: 7 * 24 * 60 * 60 * 1000,
      windowCount: 2,
      windowMs: 30 * 24 * 60 * 60 * 1000,
      maxSkipAttempts: 3,
    });
  });

  it("expresses the default cooldown and window in whole time units", () => {
    expect(toMilliseconds({ amount: 1, unit: "w" })).toBe(DEFAULT_SETTINGS.cooldownMs);
    expect(toMilliseconds({ amount: 1, unit: "mo" })).toBe(DEFAULT_SETTINGS.windowMs);
    expect(fromMilliseconds(DEFAULT_SETTINGS.cooldownMs)).toEqual({ amount: 1, unit: "w" });
    expect(fromMilliseconds(DEFAULT_SETTINGS.windowMs)).toEqual({ amount: 1, unit: "mo" });
  });
});

describe("validateSettings", () => {
  it.each([
    ["missing input", undefined],
    ["null", null],
    ["a string", "enabled"],
    ["an array", []],
  ])("falls back to defaults for %s", (_label, input) => {
    expect(validateSettings(input)).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps valid stored values", () => {
    const storedSettings = {
      enabled: false,
      thresholdPercentage: 55,
      cooldownMs: 0,
      windowCount: 9,
      windowMs: 1,
      maxSkipAttempts: 20,
    };

    expect(validateSettings(storedSettings)).toEqual(storedSettings);
  });

  it("accepts the outer edges of the threshold range", () => {
    expect(validateSettings({ thresholdPercentage: SETTINGS_LIMITS.thresholdPercentage.min }).thresholdPercentage).toBe(1);
    expect(validateSettings({ thresholdPercentage: SETTINGS_LIMITS.thresholdPercentage.max }).thresholdPercentage).toBe(100);
  });

  it.each([
    ["below the threshold range", { thresholdPercentage: 0 }],
    ["above the threshold range", { thresholdPercentage: 101 }],
    ["a non-numeric threshold", { thresholdPercentage: "80" }],
    ["an infinite threshold", { thresholdPercentage: Number.POSITIVE_INFINITY }],
    ["a negative cooldown", { cooldownMs: -1 }],
    ["a zero window", { windowMs: 0 }],
    ["a fractional window count", { windowCount: 1.5 }],
    ["a zero window count", { windowCount: 0 }],
    ["a fractional attempt count", { maxSkipAttempts: 2.5 }],
    ["a zero attempt count", { maxSkipAttempts: 0 }],
    ["a non-boolean enabled flag", { enabled: "yes" }],
  ])("restores the default for %s", (_label, input) => {
    expect(validateSettings(input)).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps valid fields while restoring invalid ones", () => {
    expect(
      validateSettings({
        enabled: false,
        thresholdPercentage: 500,
        cooldownMs: 1000,
        windowCount: 0,
        windowMs: 2000,
        maxSkipAttempts: 7,
      }),
    ).toEqual({
      enabled: false,
      thresholdPercentage: DEFAULT_SETTINGS.thresholdPercentage,
      cooldownMs: 1000,
      windowCount: DEFAULT_SETTINGS.windowCount,
      windowMs: 2000,
      maxSkipAttempts: 7,
    });
  });

  it("restores the defaults for an incomplete object", () => {
    expect(validateSettings({ enabled: false })).toEqual({ ...DEFAULT_SETTINGS, enabled: false });
  });
});

describe("parseSettingsNumber", () => {
  const attemptsRange = SETTINGS_LIMITS.maxSkipAttempts;

  it.each(["1", "3", " 12 ", "9999"])("accepts %s as a whole number in range", (rawValue) => {
    expect(parseSettingsNumber(rawValue, attemptsRange)).toBe(Number(rawValue.trim()));
  });

  it.each(["", "   ", "abc", "1.5", "0", "-3", "9007199254740992"])("rejects %s", (rawValue) => {
    expect(parseSettingsNumber(rawValue, attemptsRange)).toBeUndefined();
  });

  it("accepts zero when the range allows it", () => {
    expect(parseSettingsNumber("0", SETTINGS_LIMITS.cooldownMs)).toBe(0);
  });

  it("accepts the edges of the threshold range", () => {
    const range = SETTINGS_LIMITS.thresholdPercentage;

    expect(parseSettingsNumber("1", range)).toBe(1);
    expect(parseSettingsNumber("100", range)).toBe(100);
    expect(parseSettingsNumber("0", range)).toBeUndefined();
    expect(parseSettingsNumber("101", range)).toBeUndefined();
  });
});

describe("settingsChange", () => {
  it("carries only the changed field", () => {
    expect(settingsChange("cooldownMs", 1000)).toEqual({ cooldownMs: 1000 });
    expect(settingsChange("enabled", false)).toEqual({ enabled: false });
  });
});
