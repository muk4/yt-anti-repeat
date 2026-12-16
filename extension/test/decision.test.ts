import { describe, expect, it } from "vitest";
import { type EntrySource, evaluate } from "../src/shared/decision";
import type { HistoryEntry } from "../src/shared/listening";
import { DEFAULT_SETTINGS } from "../src/shared/settings";

const heardEntry: HistoryEntry = { lastPlayedAt: 1, maxWatchedPercentage: 80 };

type EvaluationCase = {
  label: string;
  source: EntrySource;
  entry: HistoryEntry | undefined;
  expected: ReturnType<typeof evaluate>;
};

const evaluationCases: EvaluationCase[] = [
  {
    label: "plays a fresh track",
    source: "autoplay",
    entry: undefined,
    expected: { action: "play", reason: "fresh" },
  },
  {
    label: "blocks a track heard up to the threshold",
    source: "autoplay",
    entry: heardEntry,
    expected: { action: "skip", reason: "cooldown" },
  },
  {
    label: "blocks a restore of a track heard up to the threshold",
    source: "restore",
    entry: heardEntry,
    expected: { action: "skip", reason: "cooldown" },
  },
  {
    label: "blocks an unknown source of a track heard up to the threshold",
    source: "unknown",
    entry: heardEntry,
    expected: { action: "skip", reason: "cooldown" },
  },
  {
    label: "plays a track heard below the threshold",
    source: "autoplay",
    entry: { lastPlayedAt: 1, maxWatchedPercentage: 79 },
    expected: { action: "play", reason: "fresh" },
  },
  {
    label: "lets a tile click override the threshold rule",
    source: "click",
    entry: heardEntry,
    expected: { action: "play", reason: "user-gesture" },
  },
  {
    label: "lets a resume override the threshold rule",
    source: "resumed",
    entry: heardEntry,
    expected: { action: "play", reason: "resumed" },
  },
  {
    label: "keeps the user gesture above the resume when both apply",
    source: "click",
    entry: undefined,
    expected: { action: "play", reason: "user-gesture" },
  },
];

describe("evaluate", () => {
  it.each(evaluationCases)("$label", ({ source, entry, expected }) => {
    expect(evaluate({ source, historyEntry: entry, settings: DEFAULT_SETTINGS })).toEqual(expected);
  });

  it("treats the threshold itself as already heard", () => {
    const settings = { ...DEFAULT_SETTINGS, thresholdPercentage: 55 };

    expect(evaluate({ source: "autoplay", historyEntry: { lastPlayedAt: 1, maxWatchedPercentage: 55 }, settings })).toEqual({
      action: "skip",
      reason: "cooldown",
    });
    expect(evaluate({ source: "autoplay", historyEntry: { lastPlayedAt: 1, maxWatchedPercentage: 54.9 }, settings })).toEqual({
      action: "play",
      reason: "fresh",
    });
  });

  it("honours a threshold of one hundred percent", () => {
    const settings = { ...DEFAULT_SETTINGS, thresholdPercentage: 100 };

    expect(evaluate({ source: "autoplay", historyEntry: { lastPlayedAt: 1, maxWatchedPercentage: 100 }, settings }).action).toBe("skip");
    expect(evaluate({ source: "autoplay", historyEntry: { lastPlayedAt: 1, maxWatchedPercentage: 99.9 }, settings }).action).toBe("play");
  });
});
