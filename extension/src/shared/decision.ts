import type { HistoryEntry } from "./listening";
import type { Settings } from "./settings";

export type EntrySource = "click" | "autoplay" | "resumed" | "restore" | "unknown";

export type DecisionReason = "fresh" | "user-gesture" | "resumed" | "live" | "cooldown" | "window-limit" | "ban-track" | "ban-channel";

export type Decision = { action: "play" | "skip"; reason: DecisionReason };

export type EvaluationInput = {
  source: EntrySource;
  historyEntry: HistoryEntry | undefined;
  settings: Settings;
};

export const isEntrySource = (value: unknown): value is EntrySource =>
  value === "click" || value === "autoplay" || value === "resumed" || value === "restore" || value === "unknown";

export const evaluate = ({ source, historyEntry, settings }: EvaluationInput): Decision => {
  if (source === "click") {
    return { action: "play", reason: "user-gesture" };
  }

  if (source === "resumed") {
    return { action: "play", reason: "resumed" };
  }

  const hasHeardEnough = historyEntry !== undefined && historyEntry.maxWatchedPercentage >= settings.thresholdPercentage;

  if (hasHeardEnough) {
    return { action: "skip", reason: "cooldown" };
  }

  return { action: "play", reason: "fresh" };
};
