import { describe, expect, it } from "vitest";
import { createBan } from "../src/core/bans";
import {
  appendEvent,
  attemptEvent,
  banEvent,
  decisionEvent,
  exhaustedEvent,
  isLogEvent,
  type LogEvent,
  progressEvent,
  recentDecisionEvents,
  settingsEvent,
  skipEvent,
  trimEventLog,
} from "../src/core/eventLog";
import { aggregateTrackStatistics, recordAttempt, recordDecision } from "../src/core/statistics";

describe("log event builders", () => {
  it("stamps an attempt with the supplied time and source", () => {
    expect(attemptEvent({ now: 1000, videoId: "videoA", source: "click" })).toEqual({
      t: 1000,
      type: "attempt",
      videoId: "videoA",
      source: "click",
    });
  });

  it.each([
    { decision: { action: "play", reason: "fresh" }, label: "a play decision" },
    { decision: { action: "skip", reason: "cooldown" }, label: "a skip decision" },
  ] as const)("builds $label", ({ decision }) => {
    expect(decisionEvent({ now: 2000, videoId: "videoA", decision })).toEqual({
      t: 2000,
      type: "decision",
      videoId: "videoA",
      action: decision.action,
      reason: decision.reason,
    });
  });

  it("builds a progress entry", () => {
    expect(progressEvent({ now: 3000, videoId: "videoA", listenedSeconds: 42, maxWatchedPercentage: 80 })).toEqual({
      t: 3000,
      type: "progress",
      videoId: "videoA",
      listenedSeconds: 42,
      maxWatchedPercentage: 80,
    });
  });

  it.each(["panel-index", "next-button", "related"] as const)("builds a %s skip entry", (via) => {
    expect(skipEvent({ now: 4000, from: "videoA", to: "videoB", via, attempt: 2 })).toEqual({
      t: 4000,
      type: "skip",
      from: "videoA",
      to: "videoB",
      via,
      attempt: 2,
    });
  });

  it("builds an exhausted entry with the checked candidate count", () => {
    expect(exhaustedEvent({ now: 5000, videoId: "videoA", candidatesChecked: 7 })).toEqual({
      t: 5000,
      type: "exhausted",
      videoId: "videoA",
      candidatesChecked: 7,
    });
  });

  it.each(["track", "channel"] as const)("builds a %s ban entry with its expiry", (scope) => {
    const ban = createBan({ scope, target: "targetA", createdAt: 6000 });

    expect(banEvent(ban)).toEqual({
      t: 6000,
      type: "ban",
      scope,
      target: "targetA",
      expiresAt: ban.expiresAt,
    });
  });

  it("builds a settings entry with only the changed fields", () => {
    expect(settingsEvent({ now: 6000, changed: { cooldownMs: 1000 } })).toEqual({
      t: 6000,
      type: "settings",
      changed: { cooldownMs: 1000 },
    });
  });
});

describe("appendEvent", () => {
  it("keeps the arrival order and leaves the previous log untouched", () => {
    const first = attemptEvent({ now: 1, videoId: "videoA", source: "autoplay" });
    const second = decisionEvent({ now: 2, videoId: "videoA", decision: { action: "skip", reason: "cooldown" } });
    const log: LogEvent[] = [first];

    expect(appendEvent(log, second)).toEqual([first, second]);
    expect(log).toEqual([first]);
  });
});

function logByteSize(eventLog: LogEvent[]): number {
  return new TextEncoder().encode(JSON.stringify(eventLog)).length;
}

function sampleEvents(): LogEvent[] {
  return [
    attemptEvent({ now: 1, videoId: "videoA", source: "autoplay" }),
    decisionEvent({ now: 2, videoId: "videoA", decision: { action: "skip", reason: "cooldown" } }),
    progressEvent({ now: 3, videoId: "videoB", listenedSeconds: 30, maxWatchedPercentage: 60 }),
    skipEvent({ now: 4, from: "videoA", to: "videoB", via: "next-button", attempt: 1 }),
  ];
}

describe("trimEventLog", () => {
  it("keeps every event when the serialized log reaches the limit exactly", () => {
    const eventLog = sampleEvents();

    expect(trimEventLog(eventLog, logByteSize(eventLog))).toEqual(eventLog);
  });

  it("drops the oldest event when the log is one byte over the limit", () => {
    const eventLog = sampleEvents();

    expect(trimEventLog(eventLog, logByteSize(eventLog) - 1)).toEqual(eventLog.slice(1));
  });

  it("keeps the newest events within the limit and in arrival order", () => {
    const eventLog = sampleEvents();
    const newestTwo = eventLog.slice(2);
    const newestThree = eventLog.slice(1);
    const trimmed = trimEventLog(eventLog, logByteSize(newestThree));

    expect(trimmed).toEqual(newestThree);
    expect(logByteSize(trimmed)).toBeLessThanOrEqual(logByteSize(newestThree));
    expect(trimEventLog(eventLog, logByteSize(newestTwo))).toEqual(newestTwo);
  });

  it("drops an event that alone exceeds the limit", () => {
    const eventLog = [decisionEvent({ now: 2, videoId: "videoB", decision: { action: "skip", reason: "window-limit" } })];

    expect(logByteSize(eventLog)).toBeGreaterThan(16);
    expect(trimEventLog(eventLog, 16)).toEqual([]);
  });

  it.each([0, 1, 2, 1024])("returns no events for an empty log with a limit of %i bytes", (maxBytes) => {
    expect(trimEventLog([], maxBytes)).toEqual([]);
  });

  it("leaves the supplied log untouched", () => {
    const eventLog = sampleEvents();

    trimEventLog(eventLog, 32);

    expect(eventLog).toEqual(sampleEvents());
  });

  it("keeps the daily statistics aggregates unchanged", () => {
    const attempted = recordAttempt({}, { videoId: "videoA", day: "2026-12-17", title: "Full track title" });
    const statistics = recordDecision(attempted, { videoId: "videoA", day: "2026-12-17", decision: { action: "skip", reason: "cooldown" } });
    const aggregates = aggregateTrackStatistics(statistics);
    const eventLog = sampleEvents();

    const trimmed = trimEventLog(eventLog, 2);

    expect(trimmed).toEqual([]);
    expect(aggregateTrackStatistics(statistics)).toEqual(aggregates);
  });
});

describe("isLogEvent", () => {
  it.each([
    ["an attempt", attemptEvent({ now: 1, videoId: "videoA", source: "unknown" })],
    ["a decision", decisionEvent({ now: 2, videoId: "videoA", decision: { action: "play", reason: "fresh" } })],
  ])("accepts %s", (_label, event) => {
    expect(isLogEvent(event)).toBe(true);
  });

  it.each([
    ["null", null],
    ["an array", []],
    ["an event without a time", { type: "attempt" }],
    ["an event with an unknown type", { t: 1, type: "unknown" }],
    ["a string type value", { t: 1, type: 2 }],
  ])("rejects %s", (_label, value) => {
    expect(isLogEvent(value)).toBe(false);
  });
});

describe("recentDecisionEvents", () => {
  it("returns only decisions, newest first, limited to the requested count", () => {
    const first = decisionEvent({ now: 1, videoId: "videoA", decision: { action: "play", reason: "fresh" } });
    const second = decisionEvent({ now: 2, videoId: "videoB", decision: { action: "skip", reason: "cooldown" } });
    const third = decisionEvent({ now: 3, videoId: "videoC", decision: { action: "skip", reason: "ban-track" } });
    const log = [
      first,
      attemptEvent({ now: 4, videoId: "videoD", source: "autoplay" }),
      second,
      progressEvent({ now: 5, videoId: "videoB", listenedSeconds: 2, maxWatchedPercentage: 10 }),
      third,
    ];

    expect(recentDecisionEvents(log, 2)).toEqual([third, second]);
  });

  it.each([0, -1])("returns no decisions for a limit of %i", (limit) => {
    const log = [decisionEvent({ now: 1, videoId: "videoA", decision: { action: "play", reason: "fresh" } })];

    expect(recentDecisionEvents(log, limit)).toEqual([]);
  });

  it("returns an empty list when the log has no decisions", () => {
    const log = [attemptEvent({ now: 1, videoId: "videoA", source: "autoplay" })];

    expect(recentDecisionEvents(log, 10)).toEqual([]);
  });
});
