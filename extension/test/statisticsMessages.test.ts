import { describe, expect, it } from "vitest";
import { isStatisticsMessage, RECORD_STATISTICS_MESSAGE, type StatisticsMessage } from "../src/shared/statisticsMessages";

const target = {
  kind: RECORD_STATISTICS_MESSAGE,
  videoId: "videoA",
  title: "Full track title",
  day: "2026-12-17",
} as const;

describe("isStatisticsMessage", () => {
  it.each([
    { label: "an attempt", message: { ...target, type: "attempt" } },
    { label: "a play decision", message: { ...target, type: "decision", decision: { action: "play", reason: "fresh" } } },
    { label: "a skip decision", message: { ...target, type: "decision", decision: { action: "skip", reason: "cooldown" } } },
    {
      label: "a listening measurement",
      message: {
        kind: RECORD_STATISTICS_MESSAGE,
        type: "listening",
        videoId: "videoA",
        day: "2026-12-17",
        listenedSecondsDelta: 5,
        maxWatchedPercentage: 80,
      },
    },
  ] satisfies { label: string; message: StatisticsMessage }[])("accepts $label", ({ message }) => {
    expect(isStatisticsMessage(message)).toBe(true);
  });

  it.each([
    ["null", null],
    ["an unrelated message", { kind: "other" }],
    ["an unknown statistics type", { ...target, type: "unknown" }],
    ["an empty video id", { ...target, type: "attempt", videoId: "" }],
    ["a missing day", { ...target, type: "attempt", day: undefined }],
    ["a non-string title", { ...target, type: "attempt", title: 5 }],
    ["an invalid decision action", { ...target, type: "decision", decision: { action: "pause", reason: "fresh" } }],
    ["an invalid decision reason", { ...target, type: "decision", decision: { action: "skip", reason: "other" } }],
    [
      "a non-numeric listening delta",
      {
        kind: RECORD_STATISTICS_MESSAGE,
        type: "listening",
        videoId: "videoA",
        day: "2026-12-17",
        listenedSecondsDelta: "5",
        maxWatchedPercentage: 80,
      },
    ],
  ])("rejects %s", (_label, value) => {
    expect(isStatisticsMessage(value)).toBe(false);
  });
});
