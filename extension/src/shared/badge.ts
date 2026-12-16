import { isRecord } from "../core/guards";

export const RECORD_SKIP_MESSAGE = "yt-anti-repeat:record-skip";

const MAX_BADGE_COUNT = 9999;

export const formatBadgeText = (skipCount: number): string => {
  if (skipCount <= 0) {
    return "";
  }

  return skipCount > MAX_BADGE_COUNT ? `${MAX_BADGE_COUNT}+` : String(skipCount);
};

export const isRecordSkipMessage = (value: unknown): value is { kind: typeof RECORD_SKIP_MESSAGE } =>
  isRecord(value) && value.kind === RECORD_SKIP_MESSAGE;
