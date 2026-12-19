import { DECISION_REASONS, type Decision, type DecisionReason, isDecisionReason } from "./decision";
import { isFiniteNumber, isRecord } from "./guards";

export type DailyTrackStatistics = {
  videoId: string;
  title: string;
  day: string;
  attempts: number;
  blocked: Partial<Record<DecisionReason, number>>;
  played: number;
  listenedSeconds: number;
  maxWatchedPercentage: number;
};

export type DailyStatisticsByTrack = Record<string, Record<string, DailyTrackStatistics>>;

type StatisticsTarget = {
  videoId: string;
  day: string;
  title?: string;
};

type DecisionStatisticsInput = StatisticsTarget & {
  decision: Decision;
};

type ListeningStatisticsInput = StatisticsTarget & {
  listenedSecondsDelta: number;
  maxWatchedPercentage: number;
};

export type TrackStatistics = {
  videoId: string;
  title: string;
  attempts: number;
  blocked: number;
  played: number;
  maxWatchedPercentage: number;
  listenedSeconds: number;
  days: string[];
};

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MIN_PERCENTAGE = 0;
const MAX_PERCENTAGE = 100;

function padNumber(value: number, length: number): string {
  return String(value).padStart(length, "0");
}

export function dayFromTimestamp(timestamp: number): string {
  const date = new Date(timestamp);

  return `${padNumber(date.getFullYear(), 4)}-${padNumber(date.getMonth() + 1, 2)}-${padNumber(date.getDate(), 2)}`;
}

function createDailyTrackStatistics(videoId: string, day: string): DailyTrackStatistics {
  return {
    videoId,
    title: "",
    day,
    attempts: 0,
    blocked: {},
    played: 0,
    listenedSeconds: 0,
    maxWatchedPercentage: 0,
  };
}

function titleForStatistics(statistics: { title: string }, title: string | undefined): string {
  return title !== undefined && title !== "" ? title : statistics.title;
}

function updateDailyTrackStatistics(
  dailyStatistics: DailyStatisticsByTrack,
  videoId: string,
  day: string,
  update: (statistics: DailyTrackStatistics) => DailyTrackStatistics,
): DailyStatisticsByTrack {
  const statisticsByDay = dailyStatistics[videoId] ?? {};
  const currentStatistics = statisticsByDay[day] ?? createDailyTrackStatistics(videoId, day);

  return {
    ...dailyStatistics,
    [videoId]: {
      ...statisticsByDay,
      [day]: update(currentStatistics),
    },
  };
}

export function recordAttempt(dailyStatistics: DailyStatisticsByTrack, { videoId, day, title }: StatisticsTarget): DailyStatisticsByTrack {
  return updateDailyTrackStatistics(dailyStatistics, videoId, day, (statistics) => ({
    ...statistics,
    title: titleForStatistics(statistics, title),
    attempts: statistics.attempts + 1,
  }));
}

export function recordDecision(
  dailyStatistics: DailyStatisticsByTrack,
  { videoId, day, title, decision }: DecisionStatisticsInput,
): DailyStatisticsByTrack {
  if (decision.action === "play") {
    return updateDailyTrackStatistics(dailyStatistics, videoId, day, (statistics) => ({
      ...statistics,
      title: titleForStatistics(statistics, title),
      played: statistics.played + 1,
    }));
  }

  return updateDailyTrackStatistics(dailyStatistics, videoId, day, (statistics) => ({
    ...statistics,
    title: titleForStatistics(statistics, title),
    blocked: {
      ...statistics.blocked,
      [decision.reason]: (statistics.blocked[decision.reason] ?? 0) + 1,
    },
  }));
}

function clampPercentage(percentage: number): number {
  if (!isFiniteNumber(percentage)) {
    return MIN_PERCENTAGE;
  }

  return Math.min(MAX_PERCENTAGE, Math.max(MIN_PERCENTAGE, percentage));
}

export function recordListening(
  dailyStatistics: DailyStatisticsByTrack,
  { videoId, day, listenedSecondsDelta, maxWatchedPercentage }: ListeningStatisticsInput,
): DailyStatisticsByTrack {
  const addedSeconds = Math.max(listenedSecondsDelta, 0);
  const watchedPercentage = clampPercentage(maxWatchedPercentage);

  return updateDailyTrackStatistics(dailyStatistics, videoId, day, (statistics) => ({
    ...statistics,
    listenedSeconds: statistics.listenedSeconds + addedSeconds,
    maxWatchedPercentage: Math.max(statistics.maxWatchedPercentage, watchedPercentage),
  }));
}

function isCount(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 0;
}

function isSeconds(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
}

function isPercentage(value: unknown): value is number {
  return isFiniteNumber(value) && value >= MIN_PERCENTAGE && value <= MAX_PERCENTAGE;
}

function validateBlocked(value: unknown): Partial<Record<DecisionReason, number>> {
  if (!isRecord(value)) {
    return {};
  }

  const blocked: Partial<Record<DecisionReason, number>> = {};

  for (const [reason, count] of Object.entries(value)) {
    if (isDecisionReason(reason) && isCount(count)) {
      blocked[reason] = count;
    }
  }

  return blocked;
}

function validateDailyTrackStatistics(value: unknown): DailyTrackStatistics | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  if (typeof value.videoId !== "string" || value.videoId === "" || typeof value.day !== "string" || !DAY_PATTERN.test(value.day)) {
    return undefined;
  }

  if (!isCount(value.attempts) || !isCount(value.played) || !isSeconds(value.listenedSeconds) || !isPercentage(value.maxWatchedPercentage)) {
    return undefined;
  }

  return {
    videoId: value.videoId,
    title: typeof value.title === "string" ? value.title : "",
    day: value.day,
    attempts: value.attempts,
    blocked: validateBlocked(value.blocked),
    played: value.played,
    listenedSeconds: value.listenedSeconds,
    maxWatchedPercentage: value.maxWatchedPercentage,
  };
}

export function validateDailyStatistics(value: unknown): DailyStatisticsByTrack {
  if (!isRecord(value)) {
    return {};
  }

  const dailyStatistics: DailyStatisticsByTrack = {};

  for (const [videoId, statisticsByDay] of Object.entries(value)) {
    if (!isRecord(statisticsByDay)) {
      continue;
    }

    const validByDay: Record<string, DailyTrackStatistics> = {};

    for (const [day, rawStatistics] of Object.entries(statisticsByDay)) {
      const statistics = validateDailyTrackStatistics(rawStatistics);

      if (statistics !== undefined && statistics.videoId === videoId && statistics.day === day) {
        validByDay[day] = statistics;
      }
    }

    if (Object.keys(validByDay).length > 0) {
      dailyStatistics[videoId] = validByDay;
    }
  }

  return dailyStatistics;
}

function countBlocked(blocked: Partial<Record<DecisionReason, number>>): number {
  return DECISION_REASONS.reduce((total, reason) => total + (blocked[reason] ?? 0), 0);
}

function addStartDay(days: string[], day: string): string[] {
  if (days.includes(day)) {
    return days;
  }

  return [...days, day].sort();
}

function emptyTrackStatistics(videoId: string): TrackStatistics {
  return {
    videoId,
    title: "",
    attempts: 0,
    blocked: 0,
    played: 0,
    maxWatchedPercentage: 0,
    listenedSeconds: 0,
    days: [],
  };
}

export function reduceTrackStatistics(trackStatistics: TrackStatistics, dailyStatistics: DailyTrackStatistics): TrackStatistics {
  return {
    videoId: trackStatistics.videoId,
    title: titleForStatistics(trackStatistics, dailyStatistics.title),
    attempts: trackStatistics.attempts + dailyStatistics.attempts,
    blocked: trackStatistics.blocked + countBlocked(dailyStatistics.blocked),
    played: trackStatistics.played + dailyStatistics.played,
    maxWatchedPercentage: Math.max(trackStatistics.maxWatchedPercentage, dailyStatistics.maxWatchedPercentage),
    listenedSeconds: trackStatistics.listenedSeconds + dailyStatistics.listenedSeconds,
    days: dailyStatistics.attempts > 0 ? addStartDay(trackStatistics.days, dailyStatistics.day) : trackStatistics.days,
  };
}

function compareTrackStatistics(first: TrackStatistics, second: TrackStatistics): number {
  if (first.attempts !== second.attempts) {
    return second.attempts - first.attempts;
  }

  if (first.blocked !== second.blocked) {
    return second.blocked - first.blocked;
  }

  return first.videoId.localeCompare(second.videoId);
}

export function aggregateTrackStatistics(dailyStatistics: DailyStatisticsByTrack): TrackStatistics[] {
  return Object.entries(dailyStatistics)
    .map(([videoId, statisticsByDay]) => Object.values(statisticsByDay).reduce(reduceTrackStatistics, emptyTrackStatistics(videoId)))
    .sort(compareTrackStatistics);
}
