import type { Ban } from "./bans";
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
  | { t: number; type: "ban"; scope: "track" | "channel"; target: string; expiresAt: number }
  | { t: number; type: "settings"; changed: Partial<Settings> }
  | { t: number; type: "history-cleared" };

type AttemptRecord = { now: number; videoId: string; source: EntrySource };
type DecisionRecord = { now: number; videoId: string; decision: Decision };
type ProgressRecord = { now: number; videoId: string; listenedSeconds: number; maxWatchedPercentage: number };
type BanRecord = { now: number; ban: Ban };
type SkipRecord = { now: number; from: string; to: string; via: SkipVia; attempt: number };
type ExhaustedRecord = { now: number; videoId: string; candidatesChecked: number };
type SettingsRecord = { now: number; changed: Partial<Settings> };

export const attemptEvent = ({ now, videoId, source }: AttemptRecord): LogEvent => ({ t: now, type: "attempt", videoId, source });

export const decisionEvent = ({ now, videoId, decision }: DecisionRecord): LogEvent => ({
  t: now,
  type: "decision",
  videoId,
  action: decision.action,
  reason: decision.reason,
});

export const progressEvent = ({ now, videoId, listenedSeconds, maxWatchedPercentage }: ProgressRecord): LogEvent => ({
  t: now,
  type: "progress",
  videoId,
  listenedSeconds,
  maxWatchedPercentage,
});

export const skipEvent = ({ now, from, to, via, attempt }: SkipRecord): LogEvent => ({ t: now, type: "skip", from, to, via, attempt });

export const exhaustedEvent = ({ now, videoId, candidatesChecked }: ExhaustedRecord): LogEvent => ({
  t: now,
  type: "exhausted",
  videoId,
  candidatesChecked,
});

export const banEvent = ({ now, ban }: BanRecord): LogEvent => ({
  t: now,
  type: "ban",
  scope: ban.scope,
  target: ban.target,
  expiresAt: ban.expiresAt,
});

export const settingsEvent = ({ now, changed }: SettingsRecord): LogEvent => ({ t: now, type: "settings", changed });

export const appendEvent = (eventLog: LogEvent[], event: LogEvent): LogEvent[] => [...eventLog, event];

const LOG_EVENT_TYPES: readonly string[] = ["attempt", "decision", "progress", "skip", "exhausted", "ban", "settings", "history-cleared"];

export const isLogEvent = (value: unknown): value is LogEvent =>
  isRecord(value) && typeof value.t === "number" && typeof value.type === "string" && LOG_EVENT_TYPES.includes(value.type);
