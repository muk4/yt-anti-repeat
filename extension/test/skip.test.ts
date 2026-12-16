import { describe, expect, it } from "vitest";
import { firstAllowedQueueRow, planSkipStep, type QueueRow } from "../src/shared/skip";

const queueRows: QueueRow[] = [
  { index: 0, videoId: "alreadyPlayed" },
  { index: 1, videoId: "currentTrack" },
  { index: 2, videoId: "blockedTrack" },
  { index: 3, videoId: "allowedTrack" },
  { index: 4, videoId: "laterTrack" },
];

const isNotBlocked = (videoId: string) => videoId !== "blockedTrack";

describe("firstAllowedQueueRow", () => {
  it("returns the first allowed row after the current one", () => {
    expect(firstAllowedQueueRow(queueRows, "currentTrack", isNotBlocked)).toEqual({ index: 3, videoId: "allowedTrack" });
  });

  it("never goes back to rows before the current track", () => {
    const rows = [
      { index: 0, videoId: "allowedTrack" },
      { index: 1, videoId: "currentTrack" },
    ];

    expect(firstAllowedQueueRow(rows, "currentTrack", isNotBlocked)).toBeUndefined();
  });

  it("never returns the current row", () => {
    const rows = [{ index: 0, videoId: "currentTrack" }];

    expect(firstAllowedQueueRow(rows, "currentTrack", () => true)).toBeUndefined();
  });

  it("evaluates all rows in order when the current track is not in the queue", () => {
    const evaluated: string[] = [];
    const row = firstAllowedQueueRow(queueRows, "notInQueue", (videoId) => {
      evaluated.push(videoId);
      return videoId === "blockedTrack";
    });

    expect(row).toEqual({ index: 2, videoId: "blockedTrack" });
    expect(evaluated).toEqual(["alreadyPlayed", "currentTrack", "blockedTrack"]);
  });

  it("stops evaluating once a row is allowed", () => {
    const evaluated: string[] = [];
    const row = firstAllowedQueueRow(queueRows, "currentTrack", (videoId) => {
      evaluated.push(videoId);
      return videoId === "allowedTrack";
    });

    expect(row).toEqual({ index: 3, videoId: "allowedTrack" });
    expect(evaluated).toEqual(["blockedTrack", "allowedTrack"]);
  });

  it("returns nothing when the whole queue is blocked", () => {
    expect(firstAllowedQueueRow(queueRows, "currentTrack", () => false)).toBeUndefined();
  });
});

describe("planSkipStep", () => {
  it("jumps to the queue panel when an allowed row exists", () => {
    expect(planSkipStep({ rows: queueRows, currentVideoId: "currentTrack", attemptsUsed: 0, maxSkipAttempts: 3, isAllowed: isNotBlocked })).toEqual({
      kind: "panel",
      row: { index: 3, videoId: "allowedTrack" },
    });
  });

  it.each([
    { label: "before the first attempt", attemptsUsed: 0, maxSkipAttempts: 3 },
    { label: "before the last attempt", attemptsUsed: 2, maxSkipAttempts: 3 },
    { label: "with a single allowed attempt", attemptsUsed: 0, maxSkipAttempts: 1 },
  ])("clicks next $label", ({ attemptsUsed, maxSkipAttempts }) => {
    expect(planSkipStep({ rows: [], currentVideoId: "currentTrack", attemptsUsed, maxSkipAttempts, isAllowed: () => false })).toEqual({
      kind: "next",
    });
  });

  it.each([
    { label: "after the configured attempts", attemptsUsed: 3, maxSkipAttempts: 3 },
    { label: "after a single configured attempt", attemptsUsed: 1, maxSkipAttempts: 1 },
    { label: "with no queue and no attempts left", attemptsUsed: 10, maxSkipAttempts: 3 },
  ])("ends exhausted $label", ({ attemptsUsed, maxSkipAttempts }) => {
    expect(planSkipStep({ rows: queueRows, currentVideoId: "currentTrack", attemptsUsed, maxSkipAttempts, isAllowed: () => false })).toEqual({
      kind: "exhausted",
    });
  });
});
