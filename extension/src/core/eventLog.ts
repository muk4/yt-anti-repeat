import type { Ban, BanScope } from "./bans";
import type { Decision, DecisionReason, EntrySource } from "./decision";
import { isRecord } from "./guards";
import type { Settings } from "./settings";

export type SkipVia = "panel-index" | "next-button" | "related";

export type LogEvent =
  | { t: number; type: "attempt"; videoId: string; source: EntrySource }
  | { t: number; type: "decision"; videoId: string; action: Decision["action"]; reason: DecisionReason }
  | { t: number; type: "progress"; videoId: string; listenedSeconds: number; maxWatchedPercentage: number }
  | { t: number; type: "skip"; from: string; to: string; via: SkipVia; attempt: number }
  | { t: number; type: "exhausted"; videoId: string; candidatesChecked: number }
  | { t: number; type: "ban"; scope: BanScope; target: string; expiresAt: number }
  | { t: number; type: "settings"; changed: Partial<Settings> }
  | { t: number; type: "history-cleared" };

type AttemptRecord = { now: number; videoId: string; source: EntrySource };
type DecisionRecord = { now: number; videoId: string; decision: Decision };
type ProgressRecord = { now: number; videoId: string; listenedSeconds: number; maxWatchedPercentage: number };
type SkipRecord = { now: number; from: string; to: string; via: SkipVia; attempt: number };
type ExhaustedRecord = { now: number; videoId: string; candidatesChecked: number };
type SettingsRecord = { now: number; changed: Partial<Settings> };
type HistoryClearedRecord = { now: number };

export function attemptEvent({ now, videoId, source }: AttemptRecord): LogEvent {
  return { t: now, type: "attempt", videoId, source };
}

export function decisionEvent({ now, videoId, decision }: DecisionRecord): LogEvent {
  return {
    t: now,
    type: "decision",
    videoId,
    action: decision.action,
    reason: decision.reason,
  };
}

export function progressEvent({ now, videoId, listenedSeconds, maxWatchedPercentage }: ProgressRecord): LogEvent {
  return {
    t: now,
    type: "progress",
    videoId,
    listenedSeconds,
    maxWatchedPercentage,
  };
}

export function skipEvent({ now, from, to, via, attempt }: SkipRecord): LogEvent {
  return { t: now, type: "skip", from, to, via, attempt };
}

export function exhaustedEvent({ now, videoId, candidatesChecked }: ExhaustedRecord): LogEvent {
  return {
    t: now,
    type: "exhausted",
    videoId,
    candidatesChecked,
  };
}

export function banEvent(ban: Ban): LogEvent {
  return {
    t: ban.createdAt,
    type: "ban",
    scope: ban.scope,
    target: ban.target,
    expiresAt: ban.expiresAt,
  };
}

export function settingsEvent({ now, changed }: SettingsRecord): LogEvent {
  return { t: now, type: "settings", changed };
}

export function historyClearedEvent({ now }: HistoryClearedRecord): LogEvent {
  return { t: now, type: "history-cleared" };
}

export function appendEvent(eventLog: LogEvent[], event: LogEvent): LogEvent[] {
  return [...eventLog, event];
}

const JSON_ARRAY_BYTES = 2;
const JSON_SEPARATOR_BYTES = 1;
const textEncoder = new TextEncoder();

function jsonByteLength(value: unknown): number {
  return textEncoder.encode(JSON.stringify(value)).length;
}

export function trimEventLog(eventLog: LogEvent[], maxBytes: number): LogEvent[] {
  let keptBytes = JSON_ARRAY_BYTES;
  let keptEventCount = 0;

  while (keptEventCount < eventLog.length) {
    const eventBytes = jsonByteLength(eventLog[eventLog.length - 1 - keptEventCount]);
    const separatorBytes = keptEventCount === 0 ? 0 : JSON_SEPARATOR_BYTES;
    const nextBytes = keptBytes + eventBytes + separatorBytes;

    if (nextBytes > maxBytes) {
      break;
    }

    keptBytes = nextBytes;
    keptEventCount += 1;
  }

  return eventLog.slice(eventLog.length - keptEventCount);
}

const LOG_EVENT_TYPES: readonly string[] = ["attempt", "decision", "progress", "skip", "exhausted", "ban", "settings", "history-cleared"];

export function isLogEvent(value: unknown): value is LogEvent {
  return isRecord(value) && typeof value.t === "number" && typeof value.type === "string" && LOG_EVENT_TYPES.includes(value.type);
}

export type DecisionLogEvent = Extract<LogEvent, { type: "decision" }>;

export function recentDecisionEvents(eventLog: LogEvent[], limit: number): DecisionLogEvent[] {
  if (limit <= 0) {
    return [];
  }

  const decisionEvents = eventLog.filter((event): event is DecisionLogEvent => event.type === "decision");

  return decisionEvents.slice(-limit).reverse();
}
