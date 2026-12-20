import { describe, expect, it } from "vitest";
import { formatBadgeText, isRecordSkipMessage, isResetSkipCountMessage, RECORD_SKIP_MESSAGE, RESET_SKIP_COUNT_MESSAGE } from "../src/shared/badge";

describe("formatBadgeText", () => {
  it.each([
    ["no skips", 0, ""],
    ["a negative count", -1, ""],
    ["a single skip", 1, "1"],
    ["the largest displayable count", 9999, "9999"],
    ["a count past the display limit", 10000, "9999+"],
  ])("shows %s", (_label, skipCount, expectedText) => {
    expect(formatBadgeText(skipCount)).toBe(expectedText);
  });
});

describe("isRecordSkipMessage", () => {
  it("accepts the skip message", () => {
    expect(isRecordSkipMessage({ kind: RECORD_SKIP_MESSAGE })).toBe(true);
  });

  it.each([
    ["null", null],
    ["a string", RECORD_SKIP_MESSAGE],
    ["an unrelated message", { kind: "other" }],
  ])("rejects %s", (_label, value) => {
    expect(isRecordSkipMessage(value)).toBe(false);
  });
});

describe("isResetSkipCountMessage", () => {
  it("accepts the reset message", () => {
    expect(isResetSkipCountMessage({ kind: RESET_SKIP_COUNT_MESSAGE })).toBe(true);
  });

  it.each([
    ["null", null],
    ["a string", RESET_SKIP_COUNT_MESSAGE],
    ["the skip message", { kind: RECORD_SKIP_MESSAGE }],
  ])("rejects %s", (_label, value) => {
    expect(isResetSkipCountMessage(value)).toBe(false);
  });
});
