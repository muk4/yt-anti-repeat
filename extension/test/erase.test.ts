import { describe, expect, it } from "vitest";
import { type EraseScope, storageKeysToErase } from "../src/core/erase";
import { BANS_KEY, DAILY_STATISTICS_KEY, EVENT_LOG_KEY, LISTENING_HISTORY_KEY, SETTINGS_KEY } from "../src/core/storageKeys";

const storedKeys = [SETTINGS_KEY, BANS_KEY, LISTENING_HISTORY_KEY, DAILY_STATISTICS_KEY, EVENT_LOG_KEY];

function remainingKeys(scope: EraseScope): string[] {
  const erasedKeys = storageKeysToErase(scope, storedKeys);

  return storedKeys.filter((key) => !erasedKeys.includes(key));
}

describe("storageKeysToErase", () => {
  it("keeps only the settings on a full erase", () => {
    expect(remainingKeys("all")).toEqual([SETTINGS_KEY]);
  });

  it("erases every category on a full erase", () => {
    expect(storageKeysToErase("all", storedKeys)).toEqual([BANS_KEY, LISTENING_HISTORY_KEY, DAILY_STATISTICS_KEY, EVENT_LOG_KEY]);
  });

  it("keeps the bans, statistics and log when erasing the history", () => {
    expect(remainingKeys("history")).toEqual([SETTINGS_KEY, BANS_KEY, DAILY_STATISTICS_KEY, EVENT_LOG_KEY]);
  });

  it("erases only the history entries when erasing the history", () => {
    expect(storageKeysToErase("history", storedKeys)).toEqual([LISTENING_HISTORY_KEY]);
  });
});
