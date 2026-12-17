import { describe, expect, it } from "vitest";
import { type Decision, type EntrySource, evaluate } from "../src/core/decision";
import type { HistoryEntry } from "../src/core/listening";
import { DEFAULT_SETTINGS, type Settings } from "../src/core/settings";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const NOW = 1000 * DAY_MS;

const entryPlayedAt = (listenTimesMs: number[], maxWatchedPercentage = 100): HistoryEntry => ({ listenTimesMs, maxWatchedPercentage });

const heardEntry = entryPlayedAt([NOW - DAY_MS]);

type EvaluationCase = {
  label: string;
  source: EntrySource;
  isLive: boolean;
  entry: HistoryEntry | undefined;
  settings: Settings;
  expected: Decision;
};

const evaluationCases: EvaluationCase[] = [
  {
    label: "plays a fresh track",
    source: "autoplay",
    isLive: false,
    entry: undefined,
    settings: DEFAULT_SETTINGS,
    expected: { action: "play", reason: "fresh" },
  },
  {
    label: "blocks a track heard up to the threshold inside the cooldown",
    source: "autoplay",
    isLive: false,
    entry: heardEntry,
    settings: DEFAULT_SETTINGS,
    expected: { action: "skip", reason: "cooldown" },
  },
  {
    label: "blocks a restore of a track heard up to the threshold",
    source: "restore",
    isLive: false,
    entry: heardEntry,
    settings: DEFAULT_SETTINGS,
    expected: { action: "skip", reason: "cooldown" },
  },
  {
    label: "blocks an unknown source of a track heard up to the threshold",
    source: "unknown",
    isLive: false,
    entry: heardEntry,
    settings: DEFAULT_SETTINGS,
    expected: { action: "skip", reason: "cooldown" },
  },
  {
    label: "plays a track heard below the threshold even inside the cooldown",
    source: "autoplay",
    isLive: false,
    entry: entryPlayedAt([NOW - HOUR_MS], 79),
    settings: DEFAULT_SETTINGS,
    expected: { action: "play", reason: "fresh" },
  },
  {
    label: "lets a tile click override the repeat rules",
    source: "click",
    isLive: false,
    entry: heardEntry,
    settings: DEFAULT_SETTINGS,
    expected: { action: "play", reason: "user-gesture" },
  },
  {
    label: "lets a resume override the repeat rules",
    source: "resumed",
    isLive: false,
    entry: heardEntry,
    settings: DEFAULT_SETTINGS,
    expected: { action: "play", reason: "resumed" },
  },
  {
    label: "keeps the user gesture above the resume when both apply",
    source: "click",
    isLive: false,
    entry: undefined,
    settings: DEFAULT_SETTINGS,
    expected: { action: "play", reason: "user-gesture" },
  },
  {
    label: "plays a live stream heard up to the threshold",
    source: "autoplay",
    isLive: true,
    entry: heardEntry,
    settings: DEFAULT_SETTINGS,
    expected: { action: "play", reason: "live" },
  },
  {
    label: "keeps the user gesture above the live rule",
    source: "click",
    isLive: true,
    entry: heardEntry,
    settings: DEFAULT_SETTINGS,
    expected: { action: "play", reason: "user-gesture" },
  },
  {
    label: "keeps the resume above the live rule",
    source: "resumed",
    isLive: true,
    entry: heardEntry,
    settings: DEFAULT_SETTINGS,
    expected: { action: "play", reason: "resumed" },
  },
  {
    label: "blocks a track after the cooldown while the window limit holds",
    source: "autoplay",
    isLive: false,
    entry: entryPlayedAt([NOW - 3 * DAY_MS]),
    settings: DEFAULT_SETTINGS,
    expected: { action: "skip", reason: "window-limit" },
  },
  {
    label: "keeps the cooldown reason while the window limit is not reached",
    source: "autoplay",
    isLive: false,
    entry: entryPlayedAt([NOW - DAY_MS]),
    settings: { ...DEFAULT_SETTINGS, windowCount: 3 },
    expected: { action: "skip", reason: "cooldown" },
  },
  {
    label: "plays a track outside both time rules",
    source: "autoplay",
    isLive: false,
    entry: entryPlayedAt([NOW - 30 * DAY_MS]),
    settings: DEFAULT_SETTINGS,
    expected: { action: "play", reason: "fresh" },
  },
  {
    label: "counts several listens in the window",
    source: "autoplay",
    isLive: false,
    entry: entryPlayedAt([NOW - 20 * DAY_MS, NOW - 5 * DAY_MS, NOW - 2 * DAY_MS, NOW - DAY_MS]),
    settings: { ...DEFAULT_SETTINGS, cooldownMs: 0, windowCount: 3 },
    expected: { action: "skip", reason: "window-limit" },
  },
  {
    label: "ignores listens older than the window",
    source: "autoplay",
    isLive: false,
    entry: entryPlayedAt([NOW - 20 * DAY_MS, NOW - 15 * DAY_MS]),
    settings: { ...DEFAULT_SETTINGS, cooldownMs: 0, windowCount: 1 },
    expected: { action: "play", reason: "fresh" },
  },
];

describe("evaluate", () => {
  it.each(evaluationCases)("$label", ({ source, isLive, entry, settings, expected }) => {
    expect(evaluate({ source, isLive, historyEntry: entry, settings, now: NOW })).toEqual(expected);
  });

  it("treats the threshold itself as already heard", () => {
    const settings = { ...DEFAULT_SETTINGS, thresholdPercentage: 55 };

    expect(evaluate({ source: "autoplay", isLive: false, historyEntry: entryPlayedAt([NOW], 55), settings, now: NOW })).toEqual({
      action: "skip",
      reason: "cooldown",
    });
    expect(evaluate({ source: "autoplay", isLive: false, historyEntry: entryPlayedAt([NOW], 54.9), settings, now: NOW })).toEqual({
      action: "play",
      reason: "fresh",
    });
  });

  it("honours a threshold of one hundred percent", () => {
    const settings = { ...DEFAULT_SETTINGS, thresholdPercentage: 100 };

    expect(evaluate({ source: "autoplay", isLive: false, historyEntry: entryPlayedAt([NOW]), settings, now: NOW }).action).toBe("skip");
    expect(evaluate({ source: "autoplay", isLive: false, historyEntry: entryPlayedAt([NOW], 99.9), settings, now: NOW }).action).toBe("play");
  });

  it("passes a listen exactly as old as the cooldown", () => {
    const settings = { ...DEFAULT_SETTINGS, cooldownMs: 2 * DAY_MS, windowCount: 5 };

    expect(evaluate({ source: "autoplay", isLive: false, historyEntry: entryPlayedAt([NOW - 2 * DAY_MS]), settings, now: NOW })).toEqual({
      action: "play",
      reason: "fresh",
    });
  });

  it("blocks a listen one millisecond newer than the cooldown", () => {
    const settings = { ...DEFAULT_SETTINGS, cooldownMs: 2 * DAY_MS, windowCount: 5 };

    expect(evaluate({ source: "autoplay", isLive: false, historyEntry: entryPlayedAt([NOW - 2 * DAY_MS + 1]), settings, now: NOW })).toEqual({
      action: "skip",
      reason: "cooldown",
    });
  });

  it("counts a listen exactly at the window edge", () => {
    const settings = { ...DEFAULT_SETTINGS, cooldownMs: 0, windowMs: 14 * DAY_MS };

    expect(evaluate({ source: "autoplay", isLive: false, historyEntry: entryPlayedAt([NOW - 14 * DAY_MS]), settings, now: NOW })).toEqual({
      action: "skip",
      reason: "window-limit",
    });
  });

  it("drops a listen one millisecond older than the window edge", () => {
    const settings = { ...DEFAULT_SETTINGS, cooldownMs: 0, windowMs: 14 * DAY_MS };

    expect(evaluate({ source: "autoplay", isLive: false, historyEntry: entryPlayedAt([NOW - 14 * DAY_MS - 1]), settings, now: NOW })).toEqual({
      action: "play",
      reason: "fresh",
    });
  });

  it("does not apply the time rules of a track heard below the threshold", () => {
    const settings = { ...DEFAULT_SETTINGS, cooldownMs: 30 * DAY_MS, windowCount: 1 };

    expect(evaluate({ source: "autoplay", isLive: false, historyEntry: entryPlayedAt([NOW], 1), settings, now: NOW })).toEqual({
      action: "play",
      reason: "fresh",
    });
  });

  it("does not judge a live stream by the repeat rules", () => {
    const settings = { ...DEFAULT_SETTINGS, cooldownMs: 30 * DAY_MS, windowCount: 1, windowMs: 30 * DAY_MS };

    expect(evaluate({ source: "autoplay", isLive: true, historyEntry: entryPlayedAt([NOW]), settings, now: NOW })).toEqual({
      action: "play",
      reason: "live",
    });
  });
});
