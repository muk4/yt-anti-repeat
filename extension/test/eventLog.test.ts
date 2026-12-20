import { describe, expect, it } from "vitest";
import { createBan } from "../src/core/bans";
import {
  appendEvent,
  attemptEvent,
  banEvent,
  decisionEvent,
  exhaustedEvent,
  historyClearedEvent,
  isLogEvent,
  type LogEvent,
  progressEvent,
  recentDecisionEvents,
  settingsEvent,
  skipEvent,
  trimEventLog,
} from "../src/core/eventLog";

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

  it("builds a history-cleared marker", () => {
    expect(historyClearedEvent({ now: 7000 })).toEqual({ t: 7000, type: "history-cleared" });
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

const FIRST_ATTEMPT: LogEvent = { t: 1, type: "attempt", videoId: "videoA", source: "autoplay" };
const SECOND_ATTEMPT: LogEvent = { t: 2, type: "attempt", videoId: "videoB", source: "autoplay" };
const THIRD_ATTEMPT: LogEvent = { t: 3, type: "attempt", videoId: "videoC", source: "autoplay" };

describe("trimEventLog", () => {
  it("keeps the whole log when it fits the limit exactly", () => {
    expect(trimEventLog([FIRST_ATTEMPT, SECOND_ATTEMPT], 129)).toEqual([FIRST_ATTEMPT, SECOND_ATTEMPT]);
  });

  it("drops the oldest event when the limit is one byte short", () => {
    expect(trimEventLog([FIRST_ATTEMPT, SECOND_ATTEMPT], 128)).toEqual([SECOND_ATTEMPT]);
  });

  it("keeps the newest events in their arrival order", () => {
    expect(trimEventLog([FIRST_ATTEMPT, SECOND_ATTEMPT, THIRD_ATTEMPT], 129)).toEqual([SECOND_ATTEMPT, THIRD_ATTEMPT]);
  });

  it("drops a single event that cannot fit together with the array brackets", () => {
    expect(trimEventLog([FIRST_ATTEMPT], 65)).toEqual([FIRST_ATTEMPT]);
    expect(trimEventLog([FIRST_ATTEMPT], 64)).toEqual([]);
  });

  it.each([0, 1, 2, 1024])("returns no events for an empty log with a limit of %i bytes", (maxBytes) => {
    expect(trimEventLog([], maxBytes)).toEqual([]);
  });

  it("leaves the supplied log untouched", () => {
    const eventLog = [FIRST_ATTEMPT, SECOND_ATTEMPT];

    trimEventLog(eventLog, 64);

    expect(eventLog).toEqual([FIRST_ATTEMPT, SECOND_ATTEMPT]);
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
