import { type Decision, type DecisionReason, isDecisionReason } from "./decision";
import { isFiniteNumber, isRecord } from "./guards";

export type DailyStat = {
  videoId: string;
  title: string;
  day: string;
  attempts: number;
  blocked: Partial<Record<DecisionReason, number>>;
  played: number;
  listenedSeconds: number;
  maxWatchedPercentage: number;
};

export type DailyStats = Record<string, Record<string, DailyStat>>;

export type StatTarget = {
  videoId: string;
  day: string;
  title?: string;
};

export type DecisionStatInput = StatTarget & {
  decision: Decision;
};

export type ListeningStatInput = StatTarget & {
  listenedSeconds: number;
  maxWatchedPercentage: number;
};

export type TrackStats = {
  videoId: string;
  title: string;
  attempts: number;
  blocked: number;
  played: number;
  maxWatchedPercentage: number;
  listenedSeconds: number;
  days: string[];
};

const DECISION_REASONS: readonly DecisionReason[] = [
  "fresh",
  "user-gesture",
  "resumed",
  "live",
  "cooldown",
  "window-limit",
  "ban-track",
  "ban-channel",
];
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

function createDailyStat(videoId: string, day: string): DailyStat {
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

function titleForStat(stat: { title: string }, title: string | undefined): string {
  return title !== undefined && title !== "" ? title : stat.title;
}

function updateDailyStat(dailyStats: DailyStats, videoId: string, day: string, update: (stat: DailyStat) => DailyStat): DailyStats {
  const statsByDay = dailyStats[videoId] ?? {};
  const currentStat = statsByDay[day] ?? createDailyStat(videoId, day);

  return {
    ...dailyStats,
    [videoId]: {
      ...statsByDay,
      [day]: update(currentStat),
    },
  };
}

export function recordAttempt(dailyStats: DailyStats, { videoId, day, title }: StatTarget): DailyStats {
  return updateDailyStat(dailyStats, videoId, day, (stat) => ({
    ...stat,
    title: titleForStat(stat, title),
    attempts: stat.attempts + 1,
  }));
}

export function recordDecision(dailyStats: DailyStats, { videoId, day, title, decision }: DecisionStatInput): DailyStats {
  if (decision.action === "play") {
    return updateDailyStat(dailyStats, videoId, day, (stat) => ({
      ...stat,
      title: titleForStat(stat, title),
      played: stat.played + 1,
    }));
  }

  return updateDailyStat(dailyStats, videoId, day, (stat) => ({
    ...stat,
    title: titleForStat(stat, title),
    blocked: {
      ...stat.blocked,
      [decision.reason]: (stat.blocked[decision.reason] ?? 0) + 1,
    },
  }));
}

function clampPercentage(percentage: number): number {
  if (!isFiniteNumber(percentage)) {
    return MIN_PERCENTAGE;
  }

  return Math.min(MAX_PERCENTAGE, Math.max(MIN_PERCENTAGE, percentage));
}

export function recordListening(dailyStats: DailyStats, { videoId, day, listenedSeconds, maxWatchedPercentage }: ListeningStatInput): DailyStats {
  const addedSeconds = Math.max(listenedSeconds, 0);
  const watchedPercentage = clampPercentage(maxWatchedPercentage);

  return updateDailyStat(dailyStats, videoId, day, (stat) => ({
    ...stat,
    listenedSeconds: stat.listenedSeconds + addedSeconds,
    maxWatchedPercentage: Math.max(stat.maxWatchedPercentage, watchedPercentage),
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

function validateDailyStat(value: unknown): DailyStat | undefined {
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

export function validateDailyStats(value: unknown): DailyStats {
  if (!isRecord(value)) {
    return {};
  }

  const dailyStats: DailyStats = {};

  for (const [videoId, statsByDay] of Object.entries(value)) {
    if (!isRecord(statsByDay)) {
      continue;
    }

    const validByDay: Record<string, DailyStat> = {};

    for (const [day, rawStat] of Object.entries(statsByDay)) {
      const stat = validateDailyStat(rawStat);

      if (stat !== undefined && stat.videoId === videoId && stat.day === day) {
        validByDay[day] = stat;
      }
    }

    if (Object.keys(validByDay).length > 0) {
      dailyStats[videoId] = validByDay;
    }
  }

  return dailyStats;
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

function emptyTrackStats(videoId: string): TrackStats {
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

export function reduceTrackStats(trackStats: TrackStats, dailyStat: DailyStat): TrackStats {
  return {
    videoId: trackStats.videoId,
    title: titleForStat(trackStats, dailyStat.title),
    attempts: trackStats.attempts + dailyStat.attempts,
    blocked: trackStats.blocked + countBlocked(dailyStat.blocked),
    played: trackStats.played + dailyStat.played,
    maxWatchedPercentage: Math.max(trackStats.maxWatchedPercentage, dailyStat.maxWatchedPercentage),
    listenedSeconds: trackStats.listenedSeconds + dailyStat.listenedSeconds,
    days: dailyStat.attempts > 0 ? addStartDay(trackStats.days, dailyStat.day) : trackStats.days,
  };
}

export function aggregateTrackStats(dailyStats: DailyStats): TrackStats[] {
  return Object.entries(dailyStats)
    .map(([videoId, statsByDay]) => Object.values(statsByDay).reduce(reduceTrackStats, emptyTrackStats(videoId)))
    .sort((first, second) => first.videoId.localeCompare(second.videoId));
}
