import { type BansByTarget, findActiveBan } from "./bans";
import type { HistoryEntry } from "./listening";
import type { Settings } from "./settings";

export type EntrySource = "click" | "autoplay" | "resumed" | "restore" | "unknown";

export type DecisionReason = "fresh" | "user-gesture" | "resumed" | "live" | "cooldown" | "window-limit" | "ban-track" | "ban-channel";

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

export const isEntrySource = (value: unknown): value is EntrySource =>
  value === "click" || value === "autoplay" || value === "resumed" || value === "restore" || value === "unknown";

const lastListenMs = (historyEntry: HistoryEntry): number | undefined => historyEntry.listenTimesMs.at(-1);

const countListensInWindow = (historyEntry: HistoryEntry, now: number, windowMs: number): number =>
  historyEntry.listenTimesMs.filter((listenTimeMs) => now - listenTimeMs <= windowMs).length;

const hasHeardEnough = (historyEntry: HistoryEntry, thresholdPercentage: number): boolean => historyEntry.maxWatchedPercentage >= thresholdPercentage;

export const evaluate = ({ source, isLive, videoId, channelId, historyEntry, bansByTarget, settings, now }: EvaluationInput): Decision => {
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
};
