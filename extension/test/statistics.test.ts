import { describe, expect, it } from "vitest";
import type { Decision, DecisionReason } from "../src/core/decision";
import {
  aggregateTrackStatistics,
  type DailyTrackStatistics,
  dayFromTimestamp,
  recordAttempt,
  recordDecision,
  recordListening,
  reduceTrackStatistics,
  type TrackStatistics,
  validateDailyStatistics,
} from "../src/core/statistics";

const EMPTY_TRACK_STATISTICS: TrackStatistics = {
  videoId: "videoA",
  title: "",
  attempts: 0,
  blocked: 0,
  played: 0,
  maxWatchedPercentage: 0,
  listenedSeconds: 0,
  days: [],
};

function dailyTrackStatistics(overrides: Partial<DailyTrackStatistics> = {}): DailyTrackStatistics {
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
        "2026-12-17": dailyTrackStatistics({ title: "Full track title", attempts: 1 }),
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
    const statisticsByDay = second.videoA;

    expect(Object.keys(statisticsByDay ?? {})).toEqual(["2026-12-17"]);
    expect(statisticsByDay?.["2026-12-17"]?.attempts).toBe(2);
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
      const dailyStatistics = recordDecision({}, { videoId: "videoA", day: "2026-12-17", decision });

      expect(dailyStatistics.videoA?.["2026-12-17"]).toEqual(dailyTrackStatistics({ played, blocked }));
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
      dailyTrackStatistics({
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
      existing: dailyTrackStatistics({ listenedSeconds: 20, maxWatchedPercentage: 40 }),
      input: { listenedSecondsDelta: 15, maxWatchedPercentage: 75 },
      expected: dailyTrackStatistics({ listenedSeconds: 35, maxWatchedPercentage: 75 }),
    },
    {
      label: "keeps the higher maximum percentage from an earlier measurement",
      existing: dailyTrackStatistics({ listenedSeconds: 20, maxWatchedPercentage: 80 }),
      input: { listenedSecondsDelta: 15, maxWatchedPercentage: 45 },
      expected: dailyTrackStatistics({ listenedSeconds: 35, maxWatchedPercentage: 80 }),
    },
    {
      label: "ignores negative listened seconds",
      existing: dailyTrackStatistics({ listenedSeconds: 20, maxWatchedPercentage: 40 }),
      input: { listenedSecondsDelta: -5, maxWatchedPercentage: 40 },
      expected: dailyTrackStatistics({ listenedSeconds: 20, maxWatchedPercentage: 40 }),
    },
    {
      label: "clamps the percentage to the valid range",
      existing: dailyTrackStatistics(),
      input: { listenedSecondsDelta: 5, maxWatchedPercentage: 150 },
      expected: dailyTrackStatistics({ listenedSeconds: 5, maxWatchedPercentage: 100 }),
    },
  ])("$label", ({ existing, input, expected }) => {
    const dailyStatistics = recordListening({ videoA: { "2026-12-17": existing } }, { videoId: "videoA", day: "2026-12-17", ...input });

    expect(dailyStatistics.videoA?.["2026-12-17"]).toEqual(expected);
  });

  it("updates a single record across several measurements on the same day", () => {
    const first = recordListening({}, { videoId: "videoA", day: "2026-12-17", listenedSecondsDelta: 12.5, maxWatchedPercentage: 30 });
    const second = recordListening(first, { videoId: "videoA", day: "2026-12-17", listenedSecondsDelta: 7.5, maxWatchedPercentage: 60 });

    expect(Object.keys(second.videoA ?? {})).toEqual(["2026-12-17"]);
    expect(second.videoA?.["2026-12-17"]).toEqual(dailyTrackStatistics({ listenedSeconds: 20, maxWatchedPercentage: 60 }));
  });
});

describe("validateDailyStatistics", () => {
  it.each([
    ["a missing value", undefined],
    ["a string", "stats"],
    ["an array", []],
  ])("returns an empty tree for %s", (_label, value) => {
    expect(validateDailyStatistics(value)).toEqual({});
  });

  it("keeps valid records and drops corrupted entries", () => {
    const valid = dailyTrackStatistics({ attempts: 2, blocked: { cooldown: 1 }, played: 1, listenedSeconds: 12.5, maxWatchedPercentage: 80 });
    const validated = validateDailyStatistics({
      videoA: {
        "2026-12-17": valid,
        "2026-12-18": dailyTrackStatistics({ day: "2026-12-18", attempts: -1 }),
        "2026-12-19": dailyTrackStatistics({ day: "2026-12-19", maxWatchedPercentage: 101 }),
        "2026-12-20": dailyTrackStatistics({ day: "2026-12-20", videoId: "videoB" }),
        "2026-12-21": dailyTrackStatistics({ day: "2026-12-20" }),
        invalidDay: dailyTrackStatistics({ day: "invalidDay" }),
      },
      videoB: "not a map",
    });

    expect(validated).toEqual({ videoA: { "2026-12-17": valid } });
  });

  it("drops corrupted block counts while keeping the record", () => {
    const validated = validateDailyStatistics({
      videoA: {
        "2026-12-17": {
          videoId: "videoA",
          title: "",
          day: "2026-12-17",
          attempts: 0,
          blocked: { cooldown: 2, fresh: -1, unknown: 3 },
          played: 0,
          listenedSeconds: 0,
          maxWatchedPercentage: 0,
        },
      },
    });

    expect(validated.videoA?.["2026-12-17"]?.blocked).toEqual({ cooldown: 2 });
  });

  it("keeps statistics stored before titles were added with an empty title", () => {
    const legacyStatistics = {
      videoId: "videoA",
      day: "2026-12-17",
      attempts: 1,
      blocked: {},
      played: 1,
      listenedSeconds: 10,
      maxWatchedPercentage: 50,
    };
    const validated = validateDailyStatistics({ videoA: { "2026-12-17": legacyStatistics } });

    expect(validated.videoA?.["2026-12-17"]).toEqual({ ...legacyStatistics, title: "" });
  });
});

type ReduceCase = {
  label: string;
  stats: DailyTrackStatistics[];
  expected: TrackStatistics;
};

const reduceCases: ReduceCase[] = [
  {
    label: "starts from empty totals",
    stats: [],
    expected: EMPTY_TRACK_STATISTICS,
  },
  {
    label: "sums attempts, blocks by reason, plays, listened seconds and keeps the maximum percentage",
    stats: [
      dailyTrackStatistics({
        day: "2026-12-16",
        attempts: 2,
        blocked: { cooldown: 1, "ban-track": 2 },
        played: 1,
        listenedSeconds: 30.5,
        maxWatchedPercentage: 45,
      }),
      dailyTrackStatistics({
        day: "2026-12-17",
        attempts: 1,
        blocked: { "window-limit": 1 },
        played: 1,
        listenedSeconds: 10,
        maxWatchedPercentage: 80,
      }),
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
      dailyTrackStatistics({ day: "2026-12-16", title: "Old title", attempts: 1 }),
      dailyTrackStatistics({ day: "2026-12-17", title: "", attempts: 1 }),
      dailyTrackStatistics({ day: "2026-12-18", title: "Full title", attempts: 1 }),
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
      dailyTrackStatistics({ day: "2026-12-16", attempts: 0, played: 1, listenedSeconds: 20, maxWatchedPercentage: 70 }),
      dailyTrackStatistics({ day: "2026-12-17", attempts: 1, played: 0, listenedSeconds: 5, maxWatchedPercentage: 30 }),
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
      dailyTrackStatistics({ day: "2026-12-17", attempts: 1 }),
      dailyTrackStatistics({ day: "2026-12-15", attempts: 1 }),
      dailyTrackStatistics({ day: "2026-12-17", attempts: 2 }),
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

describe("reduceTrackStatistics", () => {
  it.each(reduceCases)("$label", ({ stats, expected }) => {
    expect(stats.reduce(reduceTrackStatistics, EMPTY_TRACK_STATISTICS)).toEqual(expected);
  });

  it("does not mutate the previous aggregate", () => {
    const initial: TrackStatistics = { ...EMPTY_TRACK_STATISTICS, attempts: 1, days: ["2026-12-16"] };
    const next = reduceTrackStatistics(initial, dailyTrackStatistics({ day: "2026-12-17", attempts: 1, blocked: { cooldown: 1 } }));

    expect(initial).toEqual({ ...EMPTY_TRACK_STATISTICS, attempts: 1, days: ["2026-12-16"] });
    expect(next).toEqual({
      ...EMPTY_TRACK_STATISTICS,
      attempts: 2,
      blocked: 1,
      days: ["2026-12-16", "2026-12-17"],
    });
  });
});

describe("aggregateTrackStatistics", () => {
  it("groups daily records by track and sorts tracks by activity and days chronologically", () => {
    const withSecondTrack = recordAttempt({}, { videoId: "videoB", day: "2026-12-17", title: "Second full title" });
    const withFirstTrack = recordAttempt(withSecondTrack, { videoId: "videoA", day: "2026-12-17", title: "First full title" });
    const withEarlierDay = recordAttempt(withFirstTrack, { videoId: "videoB", day: "2026-12-15" });
    const withBlock = recordDecision(withEarlierDay, {
      videoId: "videoB",
      day: "2026-12-17",
      decision: { action: "skip", reason: "cooldown" },
    });

    expect(aggregateTrackStatistics(withBlock)).toEqual([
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
    ]);
  });
});
