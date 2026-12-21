import { describe, expect, it } from "vitest";
import { type Ban, type BansByTarget, createBan } from "../src/core/bans";
import { type Decision, type EntrySource, type EvaluationInput, evaluate } from "../src/core/decision";
import type { HistoryEntry } from "../src/core/listening";
import { DEFAULT_SETTINGS, type Settings } from "../src/core/settings";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const NOW = 1000 * DAY_MS;

function entryPlayedAt(listenTimesMs: number[], maxWatchedPercentage = 100): HistoryEntry {
  return { listenTimesMs, maxWatchedPercentage };
}

const heardEntry = entryPlayedAt([NOW - DAY_MS]);

const banCreatedAt = NOW - DAY_MS;
const trackBan = createBan({ scope: "track", target: "videoA", createdAt: banCreatedAt });
const channelBan = createBan({ scope: "channel", target: "channelA", createdAt: banCreatedAt });

function bansOf(...bans: Ban[]): BansByTarget {
  return Object.fromEntries(bans.map((ban) => [ban.target, ban]));
}

type EvaluationCase = {
  label: string;
  source: EntrySource;
  isLive: boolean;
  entry: HistoryEntry | undefined;
  settings: Settings;
  bans?: Ban[];
  videoId?: string;
  channelId?: string;
  now?: number;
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
    entry: entryPlayedAt([NOW - 10 * DAY_MS, NOW - 8 * DAY_MS]),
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
    entry: entryPlayedAt([NOW - 31 * DAY_MS]),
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
    entry: entryPlayedAt([NOW - 45 * DAY_MS, NOW - 35 * DAY_MS]),
    settings: { ...DEFAULT_SETTINGS, cooldownMs: 0, windowCount: 1 },
    expected: { action: "play", reason: "fresh" },
  },
  {
    label: "blocks a banned track that arrives on its own",
    source: "autoplay",
    isLive: false,
    entry: undefined,
    settings: DEFAULT_SETTINGS,
    bans: [trackBan],
    expected: { action: "skip", reason: "ban-track" },
  },
  {
    label: "blocks a track from a banned channel that arrives on its own",
    source: "autoplay",
    isLive: false,
    entry: undefined,
    settings: DEFAULT_SETTINGS,
    bans: [channelBan],
    expected: { action: "skip", reason: "ban-channel" },
  },
  {
    label: "keeps a track ban above a tile click",
    source: "click",
    isLive: false,
    entry: undefined,
    settings: DEFAULT_SETTINGS,
    bans: [trackBan],
    expected: { action: "skip", reason: "ban-track" },
  },
  {
    label: "keeps a channel ban above a tile click",
    source: "click",
    isLive: false,
    entry: heardEntry,
    settings: DEFAULT_SETTINGS,
    bans: [channelBan],
    expected: { action: "skip", reason: "ban-channel" },
  },
  {
    label: "keeps a track ban above a resume",
    source: "resumed",
    isLive: false,
    entry: undefined,
    settings: DEFAULT_SETTINGS,
    bans: [trackBan],
    expected: { action: "skip", reason: "ban-track" },
  },
  {
    label: "keeps a channel ban above a resume",
    source: "resumed",
    isLive: false,
    entry: undefined,
    settings: DEFAULT_SETTINGS,
    bans: [channelBan],
    expected: { action: "skip", reason: "ban-channel" },
  },
  {
    label: "keeps a track ban above the live rule",
    source: "autoplay",
    isLive: true,
    entry: undefined,
    settings: DEFAULT_SETTINGS,
    bans: [trackBan],
    expected: { action: "skip", reason: "ban-track" },
  },
  {
    label: "keeps a track ban above the cooldown and the window limit",
    source: "autoplay",
    isLive: false,
    entry: heardEntry,
    settings: DEFAULT_SETTINGS,
    bans: [trackBan],
    expected: { action: "skip", reason: "ban-track" },
  },
  {
    label: "prefers the track ban over the channel ban",
    source: "autoplay",
    isLive: false,
    entry: undefined,
    settings: DEFAULT_SETTINGS,
    bans: [channelBan, trackBan],
    expected: { action: "skip", reason: "ban-track" },
  },
  {
    label: "ignores an expired track ban",
    source: "click",
    isLive: false,
    entry: undefined,
    settings: DEFAULT_SETTINGS,
    bans: [trackBan],
    now: trackBan.expiresAt,
    expected: { action: "play", reason: "user-gesture" },
  },
  {
    label: "ignores an expired channel ban",
    source: "autoplay",
    isLive: false,
    entry: undefined,
    settings: DEFAULT_SETTINGS,
    bans: [channelBan],
    now: channelBan.expiresAt + 1,
    expected: { action: "play", reason: "fresh" },
  },
  {
    label: "keeps a track ban active a millisecond before it expires",
    source: "autoplay",
    isLive: false,
    entry: undefined,
    settings: DEFAULT_SETTINGS,
    bans: [trackBan],
    now: trackBan.expiresAt - 1,
    expected: { action: "skip", reason: "ban-track" },
  },
  {
    label: "ignores a channel ban when the channel is unknown",
    source: "autoplay",
    isLive: false,
    entry: undefined,
    settings: DEFAULT_SETTINGS,
    bans: [channelBan],
    channelId: "",
    expected: { action: "play", reason: "fresh" },
  },
  {
    label: "lets a track from another channel play when only that channel is banned",
    source: "autoplay",
    isLive: false,
    entry: undefined,
    settings: DEFAULT_SETTINGS,
    bans: [channelBan],
    videoId: "videoB",
    channelId: "channelB",
    expected: { action: "play", reason: "fresh" },
  },
];

function evaluateCase(testCase: EvaluationCase): Decision {
  return evaluate({
    source: testCase.source,
    isLive: testCase.isLive,
    videoId: testCase.videoId ?? "videoA",
    channelId: testCase.channelId ?? "channelA",
    historyEntry: testCase.entry,
    bansByTarget: bansOf(...(testCase.bans ?? [])),
    settings: testCase.settings,
    now: testCase.now ?? NOW,
  });
}

function evaluateWith(settings: Settings, entry: HistoryEntry | undefined, overrides: Partial<EvaluationInput> = {}): Decision {
  return evaluate({
    source: "autoplay",
    isLive: false,
    videoId: "videoA",
    channelId: "channelA",
    historyEntry: entry,
    bansByTarget: {},
    settings,
    now: NOW,
    ...overrides,
  });
}

describe("evaluate", () => {
  it.each(evaluationCases)("$label", (testCase) => {
    expect(evaluateCase(testCase)).toEqual(testCase.expected);
  });

  it("treats the threshold itself as already heard", () => {
    const settings = { ...DEFAULT_SETTINGS, thresholdPercentage: 55 };

    expect(evaluateWith(settings, entryPlayedAt([NOW], 55))).toEqual({
      action: "skip",
      reason: "cooldown",
    });
    expect(evaluateWith(settings, entryPlayedAt([NOW], 54.9))).toEqual({
      action: "play",
      reason: "fresh",
    });
  });

  it("honours a threshold of one hundred percent", () => {
    const settings = { ...DEFAULT_SETTINGS, thresholdPercentage: 100 };

    expect(evaluateWith(settings, entryPlayedAt([NOW])).action).toBe("skip");
    expect(evaluateWith(settings, entryPlayedAt([NOW], 99.9)).action).toBe("play");
  });

  it("passes a listen exactly as old as the cooldown", () => {
    const settings = { ...DEFAULT_SETTINGS, cooldownMs: 2 * DAY_MS, windowCount: 5 };

    expect(evaluateWith(settings, entryPlayedAt([NOW - 2 * DAY_MS]))).toEqual({
      action: "play",
      reason: "fresh",
    });
  });

  it("blocks a listen one millisecond newer than the cooldown", () => {
    const settings = { ...DEFAULT_SETTINGS, cooldownMs: 2 * DAY_MS, windowCount: 5 };

    expect(evaluateWith(settings, entryPlayedAt([NOW - 2 * DAY_MS + 1]))).toEqual({
      action: "skip",
      reason: "cooldown",
    });
  });

  it("counts a listen exactly at the window edge", () => {
    const settings = { ...DEFAULT_SETTINGS, cooldownMs: 0, windowCount: 1, windowMs: 14 * DAY_MS };

    expect(evaluateWith(settings, entryPlayedAt([NOW - 14 * DAY_MS]))).toEqual({
      action: "skip",
      reason: "window-limit",
    });
  });

  it("drops a listen one millisecond older than the window edge", () => {
    const settings = { ...DEFAULT_SETTINGS, cooldownMs: 0, windowCount: 1, windowMs: 14 * DAY_MS };

    expect(evaluateWith(settings, entryPlayedAt([NOW - 14 * DAY_MS - 1]))).toEqual({
      action: "play",
      reason: "fresh",
    });
  });

  it("does not apply the time rules of a track heard below the threshold", () => {
    const settings = { ...DEFAULT_SETTINGS, cooldownMs: 30 * DAY_MS, windowCount: 1 };

    expect(evaluateWith(settings, entryPlayedAt([NOW], 1))).toEqual({
      action: "play",
      reason: "fresh",
    });
  });

  it("does not judge a live stream by the repeat rules", () => {
    const settings = { ...DEFAULT_SETTINGS, cooldownMs: 30 * DAY_MS, windowCount: 1, windowMs: 30 * DAY_MS };

    expect(evaluateWith(settings, entryPlayedAt([NOW]), { isLive: true })).toEqual({
      action: "play",
      reason: "live",
    });
  });
});
