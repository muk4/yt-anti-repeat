import { LISTENING_HISTORY_KEY, SETTINGS_KEY } from "./storageKeys";

export type EraseScope = "history" | "all";

export function storageKeysToErase(scope: EraseScope, storedKeys: readonly string[]): string[] {
  if (scope === "history") {
    return storedKeys.filter((key) => key === LISTENING_HISTORY_KEY);
  }

  return storedKeys.filter((key) => key !== SETTINGS_KEY);
}
