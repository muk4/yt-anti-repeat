import { isRecord } from "../core/guards";

export const RECORD_SKIP_MESSAGE = "yt-anti-repeat:record-skip";
export const RESET_SKIP_COUNT_MESSAGE = "yt-anti-repeat:reset-skip-count";

const MAX_BADGE_COUNT = 9999;

export function formatBadgeText(skipCount: number): string {
  if (skipCount <= 0) {
    return "";
  }

  return skipCount > MAX_BADGE_COUNT ? `${MAX_BADGE_COUNT}+` : String(skipCount);
}

export function isRecordSkipMessage(value: unknown): value is { kind: typeof RECORD_SKIP_MESSAGE } {
  return isRecord(value) && value.kind === RECORD_SKIP_MESSAGE;
}

export function isResetSkipCountMessage(value: unknown): value is { kind: typeof RESET_SKIP_COUNT_MESSAGE } {
  return isRecord(value) && value.kind === RESET_SKIP_COUNT_MESSAGE;
}

export async function requestSkipCountReset(): Promise<void> {
  await chrome.runtime.sendMessage({ kind: RESET_SKIP_COUNT_MESSAGE }).catch(() => undefined);
}
