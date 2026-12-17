import { type EntrySource, isEntrySource } from "../core/decision";
import { isRecord } from "../core/guards";
import type { QueueRow, RelatedCandidate } from "../core/skip";

const BRIDGE_NAMESPACE = "yt-anti-repeat";

export type PlayerCommand =
  | { command: "pause" }
  | { command: "readQueue" }
  | { command: "clickQueueRow"; index: number }
  | { command: "clickNext" }
  | { command: "readRelated" }
  | { command: "clickRelated"; videoId: string };

export type IsolatedToMain = PlayerCommand & { requestId: number };

export type CommandResult =
  | { command: "pause"; isPaused: boolean }
  | { command: "readQueue"; rows: QueueRow[] }
  | { command: "clickQueueRow"; isClicked: boolean }
  | { command: "clickNext"; isClicked: boolean }
  | { command: "readRelated"; candidates: RelatedCandidate[] }
  | { command: "clickRelated"; isClicked: boolean };

export type WatchEntry = {
  videoId: string;
  channelId: string;
  title: string;
  source: EntrySource;
  startSeconds: number;
  isLive: boolean;
};

type MainToIsolated =
  | ({ kind: "watchEntered" } & WatchEntry)
  | { kind: "userGesture"; videoId: string }
  | { kind: "commandResult"; requestId: number; result: CommandResult };

type BridgeEnvelope = { namespace: typeof BRIDGE_NAMESPACE; payload: unknown };

function isBridgeEnvelope(value: unknown): value is BridgeEnvelope {
  return isRecord(value) && value.namespace === BRIDGE_NAMESPACE;
}

function readBridgePayload(value: unknown): Record<string, unknown> | undefined {
  if (!isBridgeEnvelope(value) || !isRecord(value.payload)) {
    return undefined;
  }

  return value.payload;
}

export function postToMainWorld(payload: IsolatedToMain): void {
  window.postMessage({ namespace: BRIDGE_NAMESPACE, payload }, "*");
}

export function postToIsolatedWorld(payload: MainToIsolated): void {
  window.postMessage({ namespace: BRIDGE_NAMESPACE, payload }, "*");
}

function readQueueRows(value: unknown): QueueRow[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  return value.flatMap((row) => {
    if (!isRecord(row) || typeof row.index !== "number" || typeof row.videoId !== "string") {
      return [];
    }

    return [{ index: row.index, videoId: row.videoId }];
  });
}

function readRelatedCandidates(value: unknown): RelatedCandidate[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  return value.flatMap((candidate) => {
    if (!isRecord(candidate) || typeof candidate.videoId !== "string") {
      return [];
    }

    return [{ videoId: candidate.videoId }];
  });
}

export function readIsolatedToMain(value: unknown): IsolatedToMain | undefined {
  const payload = readBridgePayload(value);

  if (!payload) {
    return undefined;
  }

  const requestId = payload.requestId;

  if (typeof requestId !== "number") {
    return undefined;
  }

  switch (payload.command) {
    case "pause":
      return { requestId, command: "pause" };
    case "readQueue":
      return { requestId, command: "readQueue" };
    case "clickNext":
      return { requestId, command: "clickNext" };
    case "clickQueueRow":
      return typeof payload.index === "number" ? { requestId, command: "clickQueueRow", index: payload.index } : undefined;
    case "readRelated":
      return { requestId, command: "readRelated" };
    case "clickRelated":
      return typeof payload.videoId === "string" ? { requestId, command: "clickRelated", videoId: payload.videoId } : undefined;
    default:
      return undefined;
  }
}

function readCommandResult(payload: Record<string, unknown>): MainToIsolated | undefined {
  const requestId = payload.requestId;
  const result = payload.result;

  if (typeof requestId !== "number" || !isRecord(result)) {
    return undefined;
  }

  switch (result.command) {
    case "pause":
      return typeof result.isPaused === "boolean"
        ? { kind: "commandResult", requestId, result: { command: "pause", isPaused: result.isPaused } }
        : undefined;
    case "clickQueueRow":
      return typeof result.isClicked === "boolean"
        ? { kind: "commandResult", requestId, result: { command: "clickQueueRow", isClicked: result.isClicked } }
        : undefined;
    case "clickNext":
      return typeof result.isClicked === "boolean"
        ? { kind: "commandResult", requestId, result: { command: "clickNext", isClicked: result.isClicked } }
        : undefined;
    case "readQueue": {
      const rows = readQueueRows(result.rows);

      return rows === undefined ? undefined : { kind: "commandResult", requestId, result: { command: "readQueue", rows } };
    }
    case "readRelated": {
      const candidates = readRelatedCandidates(result.candidates);

      return candidates === undefined ? undefined : { kind: "commandResult", requestId, result: { command: "readRelated", candidates } };
    }
    case "clickRelated":
      return typeof result.isClicked === "boolean"
        ? { kind: "commandResult", requestId, result: { command: "clickRelated", isClicked: result.isClicked } }
        : undefined;
    default:
      return undefined;
  }
}

function isWatchEntryFields(payload: Record<string, unknown>): payload is WatchEntry {
  return (
    typeof payload.videoId === "string" &&
    typeof payload.channelId === "string" &&
    typeof payload.title === "string" &&
    isEntrySource(payload.source) &&
    typeof payload.startSeconds === "number" &&
    Number.isFinite(payload.startSeconds) &&
    typeof payload.isLive === "boolean"
  );
}

function readWatchEntered(payload: Record<string, unknown>): MainToIsolated | undefined {
  if (!isWatchEntryFields(payload)) {
    return undefined;
  }

  return {
    kind: "watchEntered",
    videoId: payload.videoId,
    channelId: payload.channelId,
    title: payload.title,
    source: payload.source,
    startSeconds: payload.startSeconds,
    isLive: payload.isLive,
  };
}

export function readMainToIsolated(value: unknown): MainToIsolated | undefined {
  const payload = readBridgePayload(value);

  if (!payload) {
    return undefined;
  }

  switch (payload.kind) {
    case "watchEntered":
      return readWatchEntered(payload);
    case "userGesture":
      return typeof payload.videoId === "string" ? { kind: "userGesture", videoId: payload.videoId } : undefined;
    case "commandResult":
      return readCommandResult(payload);
    default:
      return undefined;
  }
}
