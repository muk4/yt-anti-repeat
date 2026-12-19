import { describe, expect, it } from "vitest";
import type { Decision, DecisionReason } from "../src/core/decision";
import {
  aggregateTrackStats,
  type DailyStat,
  dayFromTimestamp,
  recordAttempt,
  recordDecision,
  recordListening,
  reduceTrackStats,
  type TrackStats,
  validateDailyStats,
} from "../src/core/statistics";

const EMPTY_TRACK_STATS: TrackStats = {
  videoId: "videoA",
  title: "",
  attempts: 0,
  blocked: 0,
  played: 0,
  maxWatchedPercentage: 0,
  listenedSeconds: 0,
  days: [],
};

function dailyStat(overrides: Partial<DailyStat> = {}): DailyStat {
  return {
    videoId: "videoA",
    title: "",
    day: "2026-12-17",
    attempts: 0,
    blocked: {},
    played: 0,
    listenedSeconds: 0,
    maxWatchedPercentage: 0,
    ...overrides,
  };
}

describe("dayFromTimestamp", () => {
  it.each([
    { label: "a regular day", timestamp: new Date(2026, 11, 17, 12).getTime(), expected: "2026-12-17" },
    { label: "single digit month and day", timestamp: new Date(2026, 0, 5, 12).getTime(), expected: "2026-01-05" },
    { label: "the first moment of a day", timestamp: new Date(2026, 11, 17, 0, 0, 0).getTime(), expected: "2026-12-17" },
    { label: "the last moment of a day", timestamp: new Date(2026, 11, 17, 23, 59, 59, 999).getTime(), expected: "2026-12-17" },
  ])("formats $label as a local YYYY-MM-DD", ({ timestamp, expected }) => {
    expect(dayFromTimestamp(timestamp)).toBe(expected);
  });
});

describe("recordAttempt", () => {
  it("creates the first daily record with one attempt and the full title", () => {
    expect(recordAttempt({}, { videoId: "videoA", day: "2026-12-17", title: "Full track title" })).toEqual({
      videoA: {
        "2026-12-17": dailyStat({ title: "Full track title", attempts: 1 }),
      },
    });
  });

  it("keeps the stored title when a later entry has no title", () => {
    const first = recordAttempt({}, { videoId: "videoA", day: "2026-12-17", title: "Full track title" });
    const second = recordAttempt(first, { videoId: "videoA", day: "2026-12-17" });

    expect(second.videoA?.["2026-12-17"]?.title).toBe("Full track title");
  });

  it("increments attempts on the same record without duplicating the day", () => {
    const first = recordAttempt({}, { videoId: "videoA", day: "2026-12-17" });
    const second = recordAttempt(first, { videoId: "videoA", day: "2026-12-17" });
    const dayStats = second.videoA;

    expect(Object.keys(dayStats ?? {})).toEqual(["2026-12-17"]);
    expect(dayStats?.["2026-12-17"]?.attempts).toBe(2);
  });

  it("keeps separate records for another day and another track", () => {
    const first = recordAttempt({}, { videoId: "videoA", day: "2026-12-17" });
    const withNextDay = recordAttempt(first, { videoId: "videoA", day: "2026-12-18" });
    const withNextTrack = recordAttempt(withNextDay, { videoId: "videoB", day: "2026-12-17" });

    expect(withNextTrack.videoA?.["2026-12-17"]?.attempts).toBe(1);
    expect(withNextTrack.videoA?.["2026-12-18"]?.attempts).toBe(1);
    expect(withNextTrack.videoB?.["2026-12-17"]?.attempts).toBe(1);
  });

  it("does not mutate the previous statistics tree", () => {
    const first = recordAttempt({}, { videoId: "videoA", day: "2026-12-17" });
    const second = recordAttempt(first, { videoId: "videoA", day: "2026-12-17" });

    expect(first.videoA?.["2026-12-17"]?.attempts).toBe(1);
    expect(second.videoA?.["2026-12-17"]?.attempts).toBe(2);
  });
});

describe("recordDecision", () => {
  it.each([
    { label: "a play decision", decision: { action: "play", reason: "fresh" }, played: 1, blocked: {} },
    { label: "a cooldown block", decision: { action: "skip", reason: "cooldown" }, played: 0, blocked: { cooldown: 1 } },
    { label: "a window limit block", decision: { action: "skip", reason: "window-limit" }, played: 0, blocked: { "window-limit": 1 } },
    { label: "a track ban block", decision: { action: "skip", reason: "ban-track" }, played: 0, blocked: { "ban-track": 1 } },
    { label: "a channel ban block", decision: { action: "skip", reason: "ban-channel" }, played: 0, blocked: { "ban-channel": 1 } },
  ] satisfies { label: string; decision: Decision; played: number; blocked: Partial<Record<DecisionReason, number>> }[])(
    "records $label on that day",
    ({ decision, played, blocked }) => {
      const dailyStats = recordDecision({}, { videoId: "videoA", day: "2026-12-17", decision });

      expect(dailyStats.videoA?.["2026-12-17"]).toEqual(dailyStat({ played, blocked }));
    },
  );

  it("adds block counts by reason on the same daily record", () => {
    const first = recordDecision({}, { videoId: "videoA", day: "2026-12-17", decision: { action: "skip", reason: "cooldown" } });
    const second = recordDecision(first, { videoId: "videoA", day: "2026-12-17", decision: { action: "skip", reason: "cooldown" } });
    const third = recordDecision(second, { videoId: "videoA", day: "2026-12-17", decision: { action: "skip", reason: "ban-track" } });

    expect(Object.keys(third.videoA ?? {})).toEqual(["2026-12-17"]);
    expect(third.videoA?.["2026-12-17"]?.blocked).toEqual({ cooldown: 2, "ban-track": 1 });
  });

  it("increments plays on the same daily record as attempts and blocks", () => {
    const attempted = recordAttempt({}, { videoId: "videoA", day: "2026-12-17" });
    const blocked = recordDecision(attempted, { videoId: "videoA", day: "2026-12-17", decision: { action: "skip", reason: "cooldown" } });
    const played = recordDecision(blocked, { videoId: "videoA", day: "2026-12-17", decision: { action: "play", reason: "fresh" } });

    expect(played.videoA?.["2026-12-17"]).toEqual(
      dailyStat({
        attempts: 1,
        blocked: { cooldown: 1 },
        played: 1,
      }),
    );
  });
});

describe("recordListening", () => {
  it.each([
    {
      label: "adds listened seconds and raises the maximum percentage",
      existing: dailyStat({ listenedSeconds: 20, maxWatchedPercentage: 40 }),
      input: { listenedSeconds: 15, maxWatchedPercentage: 75 },
      expected: dailyStat({ listenedSeconds: 35, maxWatchedPercentage: 75 }),
    },
    {
      label: "keeps the higher maximum percentage from an earlier measurement",
      existing: dailyStat({ listenedSeconds: 20, maxWatchedPercentage: 80 }),
      input: { listenedSeconds: 15, maxWatchedPercentage: 45 },
      expected: dailyStat({ listenedSeconds: 35, maxWatchedPercentage: 80 }),
    },
    {
      label: "ignores negative listened seconds",
      existing: dailyStat({ listenedSeconds: 20, maxWatchedPercentage: 40 }),
      input: { listenedSeconds: -5, maxWatchedPercentage: 40 },
      expected: dailyStat({ listenedSeconds: 20, maxWatchedPercentage: 40 }),
    },
    {
      label: "clamps the percentage to the valid range",
      existing: dailyStat(),
      input: { listenedSeconds: 5, maxWatchedPercentage: 150 },
      expected: dailyStat({ listenedSeconds: 5, maxWatchedPercentage: 100 }),
    },
  ])("$label", ({ existing, input, expected }) => {
    const dailyStats = recordListening({ videoA: { "2026-12-17": existing } }, { videoId: "videoA", day: "2026-12-17", ...input });

    expect(dailyStats.videoA?.["2026-12-17"]).toEqual(expected);
  });

  it("updates a single record across several measurements on the same day", () => {
    const first = recordListening({}, { videoId: "videoA", day: "2026-12-17", listenedSeconds: 12.5, maxWatchedPercentage: 30 });
    const second = recordListening(first, { videoId: "videoA", day: "2026-12-17", listenedSeconds: 7.5, maxWatchedPercentage: 60 });

    expect(Object.keys(second.videoA ?? {})).toEqual(["2026-12-17"]);
    expect(second.videoA?.["2026-12-17"]).toEqual(dailyStat({ listenedSeconds: 20, maxWatchedPercentage: 60 }));
  });
});

describe("validateDailyStats", () => {
  it.each([
    ["a missing value", undefined],
    ["a string", "stats"],
    ["an array", []],
  ])("returns an empty tree for %s", (_label, value) => {
    expect(validateDailyStats(value)).toEqual({});
  });

  it("keeps valid records and drops corrupted entries", () => {
    const valid = dailyStat({ attempts: 2, blocked: { cooldown: 1 }, played: 1, listenedSeconds: 12.5, maxWatchedPercentage: 80 });
    const validated = validateDailyStats({
      videoA: {
        "2026-12-17": valid,
        "2026-12-18": dailyStat({ day: "2026-12-18", attempts: -1 }),
        "2026-12-19": dailyStat({ day: "2026-12-19", maxWatchedPercentage: 101 }),
        "2026-12-20": dailyStat({ day: "2026-12-20", videoId: "videoB" }),
        "2026-12-21": dailyStat({ day: "2026-12-20" }),
        invalidDay: dailyStat({ day: "invalidDay" }),
      },
      videoB: "not a map",
    });

    expect(validated).toEqual({ videoA: { "2026-12-17": valid } });
  });

  it("drops corrupted block counts while keeping the record", () => {
    const validated = validateDailyStats({
      videoA: {
        "2026-12-17": dailyStat({ blocked: { cooldown: 2, fresh: -1, unknown: 3 } as Partial<Record<DecisionReason, number>> }),
      },
    });

    expect(validated.videoA?.["2026-12-17"]?.blocked).toEqual({ cooldown: 2 });
  });

  it("keeps statistics stored before titles were added with an empty title", () => {
    const legacyStat = { videoId: "videoA", day: "2026-12-17", attempts: 1, blocked: {}, played: 1, listenedSeconds: 10, maxWatchedPercentage: 50 };
    const validated = validateDailyStats({ videoA: { "2026-12-17": legacyStat } });

    expect(validated.videoA?.["2026-12-17"]).toEqual({ ...legacyStat, title: "" });
  });
});

type ReduceCase = {
  label: string;
  stats: DailyStat[];
  expected: TrackStats;
};

const reduceCases: ReduceCase[] = [
  {
    label: "starts from empty totals",
    stats: [],
    expected: EMPTY_TRACK_STATS,
  },
  {
    label: "sums attempts, blocks by reason, plays, listened seconds and keeps the maximum percentage",
    stats: [
      dailyStat({
        day: "2026-12-16",
        attempts: 2,
        blocked: { cooldown: 1, "ban-track": 2 },
        played: 1,
        listenedSeconds: 30.5,
        maxWatchedPercentage: 45,
      }),
      dailyStat({ day: "2026-12-17", attempts: 1, blocked: { "window-limit": 1 }, played: 1, listenedSeconds: 10, maxWatchedPercentage: 80 }),
    ],
    expected: {
      videoId: "videoA",
      title: "",
      attempts: 3,
      blocked: 4,
      played: 2,
      maxWatchedPercentage: 80,
      listenedSeconds: 40.5,
      days: ["2026-12-16", "2026-12-17"],
    },
  },
  {
    label: "keeps the most recent non-empty title across days",
    stats: [
      dailyStat({ day: "2026-12-16", title: "Old title", attempts: 1 }),
      dailyStat({ day: "2026-12-17", title: "", attempts: 1 }),
      dailyStat({ day: "2026-12-18", title: "Full title", attempts: 1 }),
    ],
    expected: {
      videoId: "videoA",
      title: "Full title",
      attempts: 3,
      blocked: 0,
      played: 0,
      maxWatchedPercentage: 0,
      listenedSeconds: 0,
      days: ["2026-12-16", "2026-12-17", "2026-12-18"],
    },
  },
  {
    label: "lists only the days with start attempts",
    stats: [
      dailyStat({ day: "2026-12-16", attempts: 0, played: 1, listenedSeconds: 20, maxWatchedPercentage: 70 }),
      dailyStat({ day: "2026-12-17", attempts: 1, played: 0, listenedSeconds: 5, maxWatchedPercentage: 30 }),
    ],
    expected: {
      videoId: "videoA",
      title: "",
      attempts: 1,
      blocked: 0,
      played: 1,
      maxWatchedPercentage: 70,
      listenedSeconds: 25,
      days: ["2026-12-17"],
    },
  },
  {
    label: "sorts days and keeps each start day once",
    stats: [
      dailyStat({ day: "2026-12-17", attempts: 1 }),
      dailyStat({ day: "2026-12-15", attempts: 1 }),
      dailyStat({ day: "2026-12-17", attempts: 2 }),
    ],
    expected: {
      videoId: "videoA",
      title: "",
      attempts: 4,
      blocked: 0,
      played: 0,
      maxWatchedPercentage: 0,
      listenedSeconds: 0,
      days: ["2026-12-15", "2026-12-17"],
    },
  },
];

describe("reduceTrackStats", () => {
  it.each(reduceCases)("$label", ({ stats, expected }) => {
    expect(stats.reduce(reduceTrackStats, EMPTY_TRACK_STATS)).toEqual(expected);
  });

  it("does not mutate the previous aggregate", () => {
    const initial: TrackStats = { ...EMPTY_TRACK_STATS, attempts: 1, days: ["2026-12-16"] };
    const next = reduceTrackStats(initial, dailyStat({ day: "2026-12-17", attempts: 1, blocked: { cooldown: 1 } }));

    expect(initial).toEqual({ ...EMPTY_TRACK_STATS, attempts: 1, days: ["2026-12-16"] });
    expect(next).toEqual({
      ...EMPTY_TRACK_STATS,
      attempts: 2,
      blocked: 1,
      days: ["2026-12-16", "2026-12-17"],
    });
  });
});

describe("aggregateTrackStats", () => {
  it("groups daily records by track and sorts tracks and days", () => {
    const withSecondTrack = recordAttempt({}, { videoId: "videoB", day: "2026-12-17", title: "Second full title" });
    const withFirstTrack = recordAttempt(withSecondTrack, { videoId: "videoA", day: "2026-12-17", title: "First full title" });
    const withEarlierDay = recordAttempt(withFirstTrack, { videoId: "videoB", day: "2026-12-15" });
    const withBlock = recordDecision(withEarlierDay, {
      videoId: "videoB",
      day: "2026-12-17",
      decision: { action: "skip", reason: "cooldown" },
    });

    expect(aggregateTrackStats(withBlock)).toEqual([
      {
        videoId: "videoA",
        title: "First full title",
        attempts: 1,
        blocked: 0,
        played: 0,
        maxWatchedPercentage: 0,
        listenedSeconds: 0,
        days: ["2026-12-17"],
      },
      {
        videoId: "videoB",
        title: "Second full title",
        attempts: 2,
        blocked: 1,
        played: 0,
        maxWatchedPercentage: 0,
        listenedSeconds: 0,
        days: ["2026-12-15", "2026-12-17"],
      },
    ]);
  });
});
