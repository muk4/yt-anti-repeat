import { type BansByTarget, findActiveBan } from "./bans";
import type { HistoryEntry } from "./listening";
import type { Settings } from "./settings";

export type EntrySource = "click" | "autoplay" | "resumed" | "restore" | "unknown";

export const DECISION_REASONS = ["fresh", "user-gesture", "resumed", "live", "cooldown", "window-limit", "ban-track", "ban-channel"] as const;

export type DecisionReason = (typeof DECISION_REASONS)[number];

export type Decision = { action: "play" | "skip"; reason: DecisionReason };

export type EvaluationInput = {
  source: EntrySource;
  isLive: boolean;
  videoId: string;
  channelId: string;
  historyEntry: HistoryEntry | undefined;
  bansByTarget: BansByTarget;
  settings: Settings;
  now: number;
};

export function isEntrySource(value: unknown): value is EntrySource {
  return value === "click" || value === "autoplay" || value === "resumed" || value === "restore" || value === "unknown";
}

export function isDecisionReason(value: unknown): value is DecisionReason {
  return DECISION_REASONS.some((reason) => reason === value);
}

function lastListenMs(historyEntry: HistoryEntry): number | undefined {
  return historyEntry.listenTimesMs.at(-1);
}

function countListensInWindow(historyEntry: HistoryEntry, now: number, windowMs: number): number {
  return historyEntry.listenTimesMs.filter((listenTimeMs) => now - listenTimeMs <= windowMs).length;
}

function hasHeardEnough(historyEntry: HistoryEntry, thresholdPercentage: number): boolean {
  return historyEntry.maxWatchedPercentage >= thresholdPercentage;
}

export function evaluate({ source, isLive, videoId, channelId, historyEntry, bansByTarget, settings, now }: EvaluationInput): Decision {
  const ban = findActiveBan({ bansByTarget, videoId, channelId, now });

  if (ban !== undefined) {
    return { action: "skip", reason: ban.scope === "track" ? "ban-track" : "ban-channel" };
  }

  if (source === "click") {
    return { action: "play", reason: "user-gesture" };
  }

  if (source === "resumed") {
    return { action: "play", reason: "resumed" };
  }

  if (isLive) {
    return { action: "play", reason: "live" };
  }

  if (historyEntry === undefined || !hasHeardEnough(historyEntry, settings.thresholdPercentage)) {
    return { action: "play", reason: "fresh" };
  }

  const lastListen = lastListenMs(historyEntry);

  if (lastListen !== undefined && now - lastListen < settings.cooldownMs) {
    return { action: "skip", reason: "cooldown" };
  }

  if (countListensInWindow(historyEntry, now, settings.windowMs) >= settings.windowCount) {
    return { action: "skip", reason: "window-limit" };
  }

  return { action: "play", reason: "fresh" };
}
