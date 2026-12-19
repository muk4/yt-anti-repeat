import { isFiniteNumber, isRecord } from "./guards";
import type { Settings } from "./settings";

export type HistoryEntry = {
  listenTimesMs: number[];
  maxWatchedPercentage: number;
};

export type ListeningHistory = Record<string, HistoryEntry>;

export type ListeningState = {
  maxWatchedPercentage: number;
  listenedSeconds: number;
};

export type ListeningSample = {
  currentTimeSeconds: number;
  durationSeconds: number;
  playedSeconds: number;
  isAdShowing: boolean;
};

const MIN_PERCENTAGE = 0;
const MAX_PERCENTAGE = 100;
const END_TOLERANCE_SECONDS = 3;

function clampPercentage(percentage: number): number {
  return Math.min(MAX_PERCENTAGE, Math.max(MIN_PERCENTAGE, percentage));
}

function watchedPercentageFor({ currentTimeSeconds, durationSeconds }: ListeningSample): number {
  const isMeasurable = Number.isFinite(currentTimeSeconds) && Number.isFinite(durationSeconds) && durationSeconds > 0;

  if (!isMeasurable || currentTimeSeconds <= 0) {
    return MIN_PERCENTAGE;
  }

  const secondsRemaining = durationSeconds - currentTimeSeconds;

  if (secondsRemaining <= END_TOLERANCE_SECONDS) {
    return MAX_PERCENTAGE;
  }

  return clampPercentage((currentTimeSeconds / durationSeconds) * MAX_PERCENTAGE);
}

export function startListeningState(previousMaxWatchedPercentage: number): ListeningState {
  return {
    maxWatchedPercentage: clampPercentage(previousMaxWatchedPercentage),
    listenedSeconds: 0,
  };
}

export function accumulateListening(state: ListeningState, sample: ListeningSample): ListeningState {
  if (sample.isAdShowing) {
    return state;
  }

  return {
    maxWatchedPercentage: Math.max(state.maxWatchedPercentage, watchedPercentageFor(sample)),
    listenedSeconds: state.listenedSeconds + Math.max(sample.playedSeconds, 0),
  };
}

export type ListenRecord = {
  state: ListeningState;
  previousEntry: HistoryEntry | undefined;
  recordedAt: number;
  isNewListen: boolean;
  settings: Settings;
};

export function toHistoryEntry({ state, previousEntry, recordedAt, isNewListen, settings }: ListenRecord): HistoryEntry {
  const listenRetentionMs = Math.max(settings.cooldownMs, settings.windowMs);
  const retainedListenTimesMs = (previousEntry?.listenTimesMs ?? []).filter((listenTimeMs) => recordedAt - listenTimeMs <= listenRetentionMs);

  return {
    listenTimesMs: isNewListen ? [...retainedListenTimesMs, recordedAt] : retainedListenTimesMs,
    maxWatchedPercentage: Math.max(state.maxWatchedPercentage, previousEntry?.maxWatchedPercentage ?? MIN_PERCENTAGE),
  };
}

function isValidListenTime(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
}

function isHistoryEntry(value: unknown): value is HistoryEntry {
  return (
    isRecord(value) &&
    Array.isArray(value.listenTimesMs) &&
    value.listenTimesMs.length > 0 &&
    value.listenTimesMs.every(isValidListenTime) &&
    isFiniteNumber(value.maxWatchedPercentage) &&
    value.maxWatchedPercentage >= MIN_PERCENTAGE &&
    value.maxWatchedPercentage <= MAX_PERCENTAGE
  );
}

export function validateListeningHistory(value: unknown): ListeningHistory {
  if (!isRecord(value)) {
    return {};
  }

  const history: ListeningHistory = {};

  for (const [videoId, entry] of Object.entries(value)) {
    if (isHistoryEntry(entry)) {
      history[videoId] = entry;
    }
  }

  return history;
}

export function isEmptyListeningHistory(value: unknown): boolean {
  return Object.keys(validateListeningHistory(value)).length === 0;
}
