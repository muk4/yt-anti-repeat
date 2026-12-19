import { describe, expect, it } from "vitest";
import {
  canRunRelatedRescue,
  firstAllowedQueueRow,
  firstAllowedRelatedCandidate,
  planQueueStep,
  planRelatedRescue,
  type QueueRow,
  type QueueSkipInput,
  type RelatedCandidate,
  type RelatedRescueInput,
} from "../src/core/skip";

const queueRows: QueueRow[] = [
  { index: 0, videoId: "alreadyPlayed" },
  { index: 1, videoId: "currentTrack" },
  { index: 2, videoId: "blockedTrack" },
  { index: 3, videoId: "allowedTrack" },
  { index: 4, videoId: "laterTrack" },
];

const relatedCandidates: RelatedCandidate[] = [{ videoId: "blockedRelated" }, { videoId: "allowedRelated" }, { videoId: "laterRelated" }];

function isAllowed(videoId: string) {
  return videoId !== "blockedTrack" && videoId !== "blockedRelated";
}

function recordEvaluations(evaluated: string[], evaluate: (videoId: string) => boolean) {
  return (videoId: string) => {
    evaluated.push(videoId);

    return evaluate(videoId);
  };
}

function queueInput(overrides: Partial<QueueSkipInput> = {}): QueueSkipInput {
  return {
    rows: [],
    currentVideoId: "currentTrack",
    attemptsUsed: 0,
    maxSkipAttempts: 3,
    isAllowed,
    ...overrides,
  };
}

function rescueInput(overrides: Partial<RelatedRescueInput> = {}): RelatedRescueInput {
  return {
    relatedCandidates,
    hasUsedRelatedRescue: false,
    isAllowed,
    ...overrides,
  };
}

describe("firstAllowedQueueRow", () => {
  it("returns the first allowed row after the current one", () => {
    expect(firstAllowedQueueRow(queueRows, "currentTrack", isAllowed)).toEqual({ index: 3, videoId: "allowedTrack" });
  });

  it("never goes back to rows before the current track", () => {
    const rows = [
      { index: 0, videoId: "allowedTrack" },
      { index: 1, videoId: "currentTrack" },
    ];

    expect(firstAllowedQueueRow(rows, "currentTrack", isAllowed)).toBeUndefined();
  });

  it("never returns the current row", () => {
    const rows = [{ index: 0, videoId: "currentTrack" }];

    expect(firstAllowedQueueRow(rows, "currentTrack", () => true)).toBeUndefined();
  });

  it("does not use or evaluate the panel when the current track is not in the queue", () => {
    const evaluated: string[] = [];
    const row = firstAllowedQueueRow(
      queueRows,
      "notInQueue",
      recordEvaluations(evaluated, () => true),
    );

    expect(row).toBeUndefined();
    expect(evaluated).toEqual([]);
  });

  it("stops evaluating once a row is allowed", () => {
    const evaluated: string[] = [];
    const row = firstAllowedQueueRow(
      queueRows,
      "currentTrack",
      recordEvaluations(evaluated, (videoId) => videoId === "allowedTrack"),
    );

    expect(row).toEqual({ index: 3, videoId: "allowedTrack" });
    expect(evaluated).toEqual(["blockedTrack", "allowedTrack"]);
  });

  it("returns nothing when the whole queue is blocked", () => {
    expect(firstAllowedQueueRow(queueRows, "currentTrack", () => false)).toBeUndefined();
  });
});

describe("firstAllowedRelatedCandidate", () => {
  it("evaluates the related candidates once in order and stops at the first allowed one", () => {
    const evaluated: string[] = [];
    const candidate = firstAllowedRelatedCandidate(
      relatedCandidates,
      recordEvaluations(evaluated, (videoId) => videoId === "allowedRelated"),
    );

    expect(candidate).toEqual({ videoId: "allowedRelated" });
    expect(evaluated).toEqual(["blockedRelated", "allowedRelated"]);
  });

  it("evaluates every related candidate once when none is allowed", () => {
    const evaluated: string[] = [];
    const candidate = firstAllowedRelatedCandidate(
      relatedCandidates,
      recordEvaluations(evaluated, () => false),
    );

    expect(candidate).toBeUndefined();
    expect(evaluated).toEqual(["blockedRelated", "allowedRelated", "laterRelated"]);
  });
});

describe("canRunRelatedRescue", () => {
  it.each([
    { label: "before the attempts are exhausted", attemptsUsed: 0, maxSkipAttempts: 3, hasUsedRelatedRescue: false, expected: false },
    { label: "at the last attempt", attemptsUsed: 2, maxSkipAttempts: 3, hasUsedRelatedRescue: false, expected: false },
    { label: "after the attempts are exhausted", attemptsUsed: 3, maxSkipAttempts: 3, hasUsedRelatedRescue: false, expected: true },
    { label: "after the rescue was already used", attemptsUsed: 3, maxSkipAttempts: 3, hasUsedRelatedRescue: true, expected: false },
  ])("returns $expected $label", ({ attemptsUsed, maxSkipAttempts, hasUsedRelatedRescue, expected }) => {
    expect(canRunRelatedRescue({ attemptsUsed, maxSkipAttempts, hasUsedRelatedRescue })).toBe(expected);
  });
});

describe("planQueueStep", () => {
  it("jumps to the queue panel when an allowed row exists", () => {
    const evaluated: string[] = [];

    expect(planQueueStep(queueInput({ rows: queueRows, attemptsUsed: 3, isAllowed: recordEvaluations(evaluated, isAllowed) }))).toEqual({
      kind: "panel",
      row: { index: 3, videoId: "allowedTrack" },
    });
    expect(evaluated).toEqual(["blockedTrack", "allowedTrack"]);
  });

  it.each([
    { label: "before the first attempt", attemptsUsed: 0, maxSkipAttempts: 3 },
    { label: "before the last attempt", attemptsUsed: 2, maxSkipAttempts: 3 },
    { label: "with a single allowed attempt", attemptsUsed: 0, maxSkipAttempts: 1 },
  ])("clicks next $label", ({ attemptsUsed, maxSkipAttempts }) => {
    expect(planQueueStep(queueInput({ attemptsUsed, maxSkipAttempts, isAllowed: () => false }))).toEqual({ kind: "next" });
  });

  it.each([
    { label: "after the configured attempts", attemptsUsed: 3, maxSkipAttempts: 3 },
    { label: "after a single configured attempt", attemptsUsed: 1, maxSkipAttempts: 1 },
    { label: "with no queue and no attempts left", attemptsUsed: 10, maxSkipAttempts: 3 },
  ])("ends exhausted $label", ({ attemptsUsed, maxSkipAttempts }) => {
    expect(planQueueStep(queueInput({ rows: queueRows, attemptsUsed, maxSkipAttempts, isAllowed: () => false }))).toEqual({
      kind: "exhausted",
    });
  });
});

describe("planRelatedRescue", () => {
  it("rescues through the first allowed related candidate", () => {
    const evaluated: string[] = [];

    expect(planRelatedRescue(rescueInput({ isAllowed: recordEvaluations(evaluated, isAllowed) }))).toEqual({
      kind: "related",
      candidate: { videoId: "allowedRelated" },
    });
    expect(evaluated).toEqual(["blockedRelated", "allowedRelated"]);
  });

  it("refuses a second rescue pass after the rescue was already used", () => {
    const evaluated: string[] = [];

    expect(planRelatedRescue(rescueInput({ hasUsedRelatedRescue: true, isAllowed: recordEvaluations(evaluated, () => true) }))).toEqual({
      kind: "exhausted",
    });
    expect(evaluated).toEqual([]);
  });

  it("returns exhausted after evaluating every related candidate once when none is allowed", () => {
    const evaluated: string[] = [];

    expect(planRelatedRescue(rescueInput({ isAllowed: recordEvaluations(evaluated, () => false) }))).toEqual({ kind: "exhausted" });
    expect(evaluated).toEqual(["blockedRelated", "allowedRelated", "laterRelated"]);
  });
});
