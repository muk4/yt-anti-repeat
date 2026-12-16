export type HistoryEntry = {
  lastPlayedAt: number;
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
const MAX_SAMPLE_SECONDS = 5;

const clampPercentage = (percentage: number): number => Math.min(MAX_PERCENTAGE, Math.max(MIN_PERCENTAGE, percentage));

const watchedPercentageFor = ({ currentTimeSeconds, durationSeconds }: ListeningSample): number => {
  const isMeasurable = Number.isFinite(currentTimeSeconds) && Number.isFinite(durationSeconds) && durationSeconds > 0;

  if (!isMeasurable) {
    return MIN_PERCENTAGE;
  }

  const secondsRemaining = durationSeconds - currentTimeSeconds;

  if (secondsRemaining <= END_TOLERANCE_SECONDS) {
    return MAX_PERCENTAGE;
  }

  return clampPercentage((currentTimeSeconds / durationSeconds) * MAX_PERCENTAGE);
};

export const startListeningState = (previousMaxWatchedPercentage: number): ListeningState => ({
  maxWatchedPercentage: clampPercentage(previousMaxWatchedPercentage),
  listenedSeconds: 0,
});

export const accumulateListening = (state: ListeningState, sample: ListeningSample): ListeningState => {
  if (sample.isAdShowing) {
    return state;
  }

  return {
    maxWatchedPercentage: Math.max(state.maxWatchedPercentage, watchedPercentageFor(sample)),
    listenedSeconds: state.listenedSeconds + Math.min(Math.max(sample.playedSeconds, 0), MAX_SAMPLE_SECONDS),
  };
};

export const toHistoryEntry = (state: ListeningState, previousEntry: HistoryEntry | undefined, recordedAt: number): HistoryEntry => ({
  lastPlayedAt: recordedAt,
  maxWatchedPercentage: Math.max(state.maxWatchedPercentage, previousEntry?.maxWatchedPercentage ?? MIN_PERCENTAGE),
});

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

const isHistoryEntry = (value: unknown): value is HistoryEntry =>
  isRecord(value) &&
  isFiniteNumber(value.lastPlayedAt) &&
  value.lastPlayedAt >= 0 &&
  isFiniteNumber(value.maxWatchedPercentage) &&
  value.maxWatchedPercentage >= MIN_PERCENTAGE &&
  value.maxWatchedPercentage <= MAX_PERCENTAGE;

export const validateListeningHistory = (value: unknown): ListeningHistory => {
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
};
