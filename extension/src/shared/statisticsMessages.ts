import { type Decision, isDecisionReason } from "../core/decision";
import { isFiniteNumber, isRecord } from "../core/guards";

export const RECORD_STATISTICS_MESSAGE = "yt-anti-repeat:record-statistics";

export type StatisticsMessage =
  | { kind: typeof RECORD_STATISTICS_MESSAGE; type: "attempt"; videoId: string; title: string; day: string }
  | { kind: typeof RECORD_STATISTICS_MESSAGE; type: "decision"; videoId: string; title: string; day: string; decision: Decision }
  | {
      kind: typeof RECORD_STATISTICS_MESSAGE;
      type: "listening";
      videoId: string;
      day: string;
      listenedSecondsDelta: number;
      maxWatchedPercentage: number;
    };

function isStatisticsTarget(value: Record<string, unknown>): boolean {
  return typeof value.videoId === "string" && value.videoId !== "" && typeof value.day === "string" && value.day !== "";
}

function isDecision(value: unknown): value is Decision {
  if (!isRecord(value) || !isDecisionReason(value.reason)) {
    return false;
  }

  return value.action === "play" || value.action === "skip";
}

export function isStatisticsMessage(value: unknown): value is StatisticsMessage {
  if (!isRecord(value) || value.kind !== RECORD_STATISTICS_MESSAGE || !isStatisticsTarget(value)) {
    return false;
  }

  if (value.type === "attempt") {
    return typeof value.title === "string";
  }

  if (value.type === "decision") {
    return typeof value.title === "string" && isDecision(value.decision);
  }

  if (value.type === "listening") {
    return isFiniteNumber(value.listenedSecondsDelta) && isFiniteNumber(value.maxWatchedPercentage);
  }

  return false;
}
