import { describe, expect, it } from "vitest";
import {
  accumulateListening,
  type HistoryEntry,
  isEmptyListeningHistory,
  type ListeningSample,
  type ListeningState,
  type ListenRecord,
  startListeningState,
  toHistoryEntry,
  validateListeningHistory,
} from "../src/core/listening";
import { DEFAULT_SETTINGS } from "../src/core/settings";

const DAY_MS = 24 * 60 * 60 * 1000;

function sample(overrides: Partial<ListeningSample>): ListeningSample {
  return {
    currentTimeSeconds: 0,
    durationSeconds: 100,
    playedSeconds: 1,
    isAdShowing: false,
    ...overrides,
  };
}

function stateAfter(samples: ListeningSample[], initialState: ListeningState = startListeningState(0)): ListeningState {
  return samples.reduce(accumulateListening, initialState);
}

describe("startListeningState", () => {
  it("starts from the accumulated maximum of previous attempts", () => {
    expect(startListeningState(80)).toEqual({ maxWatchedPercentage: 80, listenedSeconds: 0 });
  });

  it("clamps a corrupted maximum", () => {
    expect(startListeningState(-10).maxWatchedPercentage).toBe(0);
    expect(startListeningState(150).maxWatchedPercentage).toBe(100);
  });
});

describe("accumulateListening", () => {
  it.each([
    {
      label: "keeps the furthest reached position across samples",
      samples: [sample({ currentTimeSeconds: 10 }), sample({ currentTimeSeconds: 50 }), sample({ currentTimeSeconds: 30 })],
      initialState: undefined,
      expectedPercentage: 50,
    },
    {
      label: "counts a resume from halfway as the reached position",
      initialState: startListeningState(50),
      samples: [sample({ currentTimeSeconds: 50 }), sample({ currentTimeSeconds: 80 })],
      expectedPercentage: 80,
    },
    {
      label: "keeps the maximum accumulated by earlier attempts",
      initialState: startListeningState(80),
      samples: [sample({ currentTimeSeconds: 10 })],
      expectedPercentage: 80,
    },
    {
      label: "counts a manual seek near the end as fully watched",
      samples: [sample({ currentTimeSeconds: 98, playedSeconds: 0 })],
      initialState: undefined,
      expectedPercentage: 100,
    },
    {
      label: "ignores samples from an ad break",
      samples: [sample({ currentTimeSeconds: 40 }), sample({ currentTimeSeconds: 99, isAdShowing: true }), sample({ currentTimeSeconds: 45 })],
      initialState: undefined,
      expectedPercentage: 45,
    },
  ])("$label", ({ samples, initialState, expectedPercentage }) => {
    expect(stateAfter(samples, initialState).maxWatchedPercentage).toBe(expectedPercentage);
  });

  it("adds played seconds and drops the seconds spent in an ad break", () => {
    const state = stateAfter([sample({ playedSeconds: 2 }), sample({ playedSeconds: 3, isAdShowing: true }), sample({ playedSeconds: 4 })]);

    expect(state.listenedSeconds).toBe(6);
  });

  it("adds the played seconds from a long sample", () => {
    expect(stateAfter([sample({ playedSeconds: 30 })]).listenedSeconds).toBe(30);
  });

  it("does not count a short clip as watched before playback starts", () => {
    expect(stateAfter([sample({ durationSeconds: 2.5, currentTimeSeconds: 0, playedSeconds: 0 })]).maxWatchedPercentage).toBe(0);
    expect(stateAfter([sample({ durationSeconds: 2.5, currentTimeSeconds: 1, playedSeconds: 1 })]).maxWatchedPercentage).toBe(100);
  });

  it("ignores a negative played time", () => {
    expect(stateAfter([sample({ playedSeconds: -2 })]).listenedSeconds).toBe(0);
  });

  it.each([
    ["an unknown duration", sample({ durationSeconds: 0, currentTimeSeconds: 50 })],
    ["a missing duration", sample({ durationSeconds: Number.NaN })],
    ["a missing position", sample({ currentTimeSeconds: Number.NaN })],
  ])("keeps the percentage at zero for $label", (_label, brokenSample) => {
    expect(stateAfter([brokenSample]).maxWatchedPercentage).toBe(0);
  });
});

describe("toHistoryEntry", () => {
  const settings = { ...DEFAULT_SETTINGS, cooldownMs: 2 * DAY_MS, windowMs: 14 * DAY_MS };

  function historyEntry(overrides: Partial<ListenRecord> & Pick<ListenRecord, "recordedAt">): HistoryEntry {
    return toHistoryEntry({
      state: { maxWatchedPercentage: 70, listenedSeconds: 30 },
      previousEntry: undefined,
      isNewListen: true,
      settings,
      ...overrides,
    });
  }

  it("appends a new listen and keeps the maximum across attempts", () => {
    const entry = historyEntry({ recordedAt: 20, previousEntry: { listenTimesMs: [10], maxWatchedPercentage: 80 } });

    expect(entry).toEqual({ listenTimesMs: [10, 20], maxWatchedPercentage: 80 });
  });

  it("creates the first entry of a track", () => {
    expect(historyEntry({ recordedAt: 30 })).toEqual({ listenTimesMs: [30], maxWatchedPercentage: 70 });
  });

  it("does not append a listen for another flush of the same session", () => {
    const entry = historyEntry({ recordedAt: 40, isNewListen: false, previousEntry: { listenTimesMs: [30], maxWatchedPercentage: 50 } });

    expect(entry).toEqual({ listenTimesMs: [30], maxWatchedPercentage: 70 });
  });

  it("drops listens older than the longer of the cooldown and the window", () => {
    const entry = historyEntry({
      recordedAt: 100 * DAY_MS,
      previousEntry: { listenTimesMs: [80 * DAY_MS, 95 * DAY_MS], maxWatchedPercentage: 50 },
    });

    expect(entry.listenTimesMs).toEqual([95 * DAY_MS, 100 * DAY_MS]);
  });

  it("keeps listens inside a cooldown longer than the window", () => {
    const longCooldown = { ...settings, cooldownMs: 30 * DAY_MS, windowMs: DAY_MS };
    const entry = historyEntry({
      recordedAt: 40 * DAY_MS,
      previousEntry: { listenTimesMs: [5 * DAY_MS, 25 * DAY_MS], maxWatchedPercentage: 50 },
      settings: longCooldown,
    });

    expect(entry.listenTimesMs).toEqual([25 * DAY_MS, 40 * DAY_MS]);
  });
});

describe("validateListeningHistory", () => {
  it.each([
    ["a missing value", undefined],
    ["a string", "history"],
    ["an array", []],
  ])("returns an empty history for %s", (_label, value) => {
    expect(validateListeningHistory(value)).toEqual({});
  });

  it("keeps valid entries and drops corrupted ones", () => {
    const history = validateListeningHistory({
      validTrack: { listenTimesMs: [100, 200], maxWatchedPercentage: 80 },
      tooWatched: { listenTimesMs: [100], maxWatchedPercentage: 101 },
      negativeTime: { listenTimesMs: [-1], maxWatchedPercentage: 50 },
      textTime: { listenTimesMs: ["100"], maxWatchedPercentage: 50 },
      noListens: { listenTimesMs: [], maxWatchedPercentage: 50 },
      missingListens: { lastPlayedAt: 100, maxWatchedPercentage: 80 },
      notAnEntry: 5,
    });

    expect(history).toEqual({ validTrack: { listenTimesMs: [100, 200], maxWatchedPercentage: 80 } });
  });
});

describe("isEmptyListeningHistory", () => {
  it.each([
    ["a missing value", undefined],
    ["an empty map", {}],
    ["only corrupted entries", { broken: { lastPlayedAt: 1 } }],
  ])("treats %s as cleared", (_label, value) => {
    expect(isEmptyListeningHistory(value)).toBe(true);
  });

  it("sees valid entries as present", () => {
    expect(isEmptyListeningHistory({ videoA: { listenTimesMs: [100], maxWatchedPercentage: 50 } })).toBe(false);
  });
});
