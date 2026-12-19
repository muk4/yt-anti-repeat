import { type BansByTarget, findActiveBan, validateBans } from "./core/bans";
import { type Decision, type EntrySource, evaluate } from "./core/decision";
import { attemptEvent, decisionEvent, exhaustedEvent, type LogEvent, progressEvent, type SkipVia, skipEvent } from "./core/eventLog";
import {
  accumulateListening,
  isEmptyListeningHistory,
  type ListeningHistory,
  type ListeningState,
  startListeningState,
  toHistoryEntry,
} from "./core/listening";
import { type Settings, validateSettings } from "./core/settings";
import { canRunRelatedRescue, planQueueStep, planRelatedRescue, type QueueRow, type RelatedCandidate } from "./core/skip";
import { dayFromTimestamp } from "./core/statistics";
import { BANS_KEY, LISTENING_HISTORY_KEY, SETTINGS_KEY } from "./core/storageKeys";
import { RECORD_SKIP_MESSAGE } from "./shared/badge";
import { requestBans } from "./shared/bansMessages";
import { type CommandResult, type PlayerCommand, postToMainWorld, readMainToIsolated, type WatchEntry } from "./shared/bridge";
import { CLEAR_CURRENT_TRACK_MESSAGE, CURRENT_TRACK_MESSAGE, type CurrentTrack } from "./shared/currentTrack";
import { RECORD_STATISTICS_MESSAGE, type StatisticsMessage } from "./shared/statisticsMessages";
import { appendToEventLog, discardStoredListeningHistory, loadListeningHistory, loadSettings, saveListeningHistory } from "./shared/storage";

const MEASUREMENT_INTERVAL_MS = 1000;
const HISTORY_FLUSH_INTERVAL_MS = 5000;
const PROGRESS_LOG_INTERVAL_MS = 15000;
const COMMAND_TIMEOUT_MS = 3000;
const NAVIGATION_TIMEOUT_MS = 8000;
const LIST_READ_TIMEOUT_MS = 2500;
const LIST_READ_INTERVAL_MS = 250;

type TrackListening = {
  videoId: string;
  state: ListeningState;
  persistedListenedSeconds: number;
  hasCountedListen: boolean;
  lastFlushedAt: number;
  lastProgressLoggedAt: number;
};

type SkipRun = {
  attemptsUsed: number;
  checkedVideoIds: Set<string>;
  hasUsedRelatedRescue: boolean;
};

type PendingSkip = {
  from: string;
  attempt: number;
};

let settings: Settings | undefined;
let bansByTarget: BansByTarget = {};
let historyByVideoId: ListeningHistory = {};
let currentTrack: CurrentTrack | undefined;
let stateLoader: Promise<void> | undefined;
let trackListening: TrackListening | undefined;
let skipRun: SkipRun | undefined;
let pendingSkip: PendingSkip | undefined;
let blockedVideoId: string | undefined;
let measurementTimer: number | undefined;
let navigationTimer: number | undefined;
let lastSampleAt = 0;
let entrySequence = 0;
let nextRequestId = 1;
let historyEraseCount = 0;

const pendingCommands = new Map<number, (result: CommandResult) => void>();

function isRunActive(run: SkipRun, sequence: number): boolean {
  return sequence === entrySequence && skipRun === run;
}

function loadState(): Promise<void> {
  stateLoader ??= (async () => {
    const eraseCount = historyEraseCount;

    settings = await loadSettings();
    bansByTarget = await requestBans();
    const storedHistory = await loadListeningHistory();

    historyByVideoId = eraseCount === historyEraseCount ? storedHistory : {};
  })();

  return stateLoader;
}

function appendLog(event: LogEvent): void {
  void appendToEventLog(event);
}

function recordAttemptStatistics(now: number, videoId: string, title: string): void {
  sendRuntimeMessage({ kind: RECORD_STATISTICS_MESSAGE, type: "attempt", videoId, title, day: dayFromTimestamp(now) });
}

function recordDecisionStatistics(now: number, videoId: string, title: string, decision: Decision): void {
  sendRuntimeMessage({ kind: RECORD_STATISTICS_MESSAGE, type: "decision", videoId, title, day: dayFromTimestamp(now), decision });
}

function recordListeningStatistics(now: number, videoId: string, listenedSecondsDelta: number, maxWatchedPercentage: number): void {
  sendRuntimeMessage({
    kind: RECORD_STATISTICS_MESSAGE,
    type: "listening",
    videoId,
    day: dayFromTimestamp(now),
    listenedSecondsDelta,
    maxWatchedPercentage,
  });
}

function flushListening(now: number, isFinal: boolean) {
  const listening = trackListening;
  const currentSettings = settings;

  if (!listening || currentSettings === undefined) {
    return;
  }

  const previousEntry = historyByVideoId[listening.videoId];
  const hasNewListening = listening.state.listenedSeconds > listening.persistedListenedSeconds;
  const hasNewPercentage = listening.state.maxWatchedPercentage > (previousEntry?.maxWatchedPercentage ?? 0);

  if (!hasNewListening && !hasNewPercentage) {
    return;
  }

  const listenedSecondsDelta = listening.state.listenedSeconds - listening.persistedListenedSeconds;

  listening.persistedListenedSeconds = listening.state.listenedSeconds;
  const nextEntry = toHistoryEntry({
    state: listening.state,
    previousEntry,
    recordedAt: now,
    isNewListen: !listening.hasCountedListen,
    settings: currentSettings,
  });

  listening.hasCountedListen = true;
  historyByVideoId = { ...historyByVideoId, [listening.videoId]: nextEntry };
  saveListeningHistory(historyByVideoId);
  recordListeningStatistics(now, listening.videoId, listenedSecondsDelta, listening.state.maxWatchedPercentage);
  logProgressWhenDue(listening, now, isFinal);
}

function logProgressWhenDue(listening: TrackListening, now: number, isFinal: boolean) {
  if (!isFinal && now - listening.lastProgressLoggedAt < PROGRESS_LOG_INTERVAL_MS) {
    return;
  }

  listening.lastProgressLoggedAt = now;
  appendLog(
    progressEvent({
      now,
      videoId: listening.videoId,
      listenedSeconds: listening.state.listenedSeconds,
      maxWatchedPercentage: historyByVideoId[listening.videoId]?.maxWatchedPercentage ?? listening.state.maxWatchedPercentage,
    }),
  );
}

function measurePlayback() {
  const listening = trackListening;
  const video = document.querySelector<HTMLVideoElement>("video");

  if (!listening || !video) {
    return;
  }

  const now = Date.now();
  const isAdShowing = document.querySelector("#movie_player")?.classList.contains("ad-showing") ?? false;
  const elapsedSeconds = Math.max(0, (now - lastSampleAt) / 1000);

  lastSampleAt = now;
  const playedSeconds = video.paused || isAdShowing ? 0 : elapsedSeconds;

  listening.state = accumulateListening(listening.state, {
    currentTimeSeconds: video.currentTime,
    durationSeconds: video.duration,
    playedSeconds,
    isAdShowing,
  });

  if (now - listening.lastFlushedAt >= HISTORY_FLUSH_INTERVAL_MS) {
    listening.lastFlushedAt = now;
    flushListening(now, false);
  }
}

function stopTrackListening(now: number) {
  if (measurementTimer !== undefined) {
    window.clearInterval(measurementTimer);
    measurementTimer = undefined;
  }

  if (!trackListening) {
    return;
  }

  flushListening(now, true);
  trackListening = undefined;
}

function startTrackListening(videoId: string, now: number) {
  trackListening = createTrackListening(videoId, historyByVideoId[videoId]?.maxWatchedPercentage ?? 0, now);
  lastSampleAt = now;
  measurementTimer = window.setInterval(measurePlayback, MEASUREMENT_INTERVAL_MS);
}

function createTrackListening(videoId: string, maxWatchedPercentage: number, now: number): TrackListening {
  return {
    videoId,
    state: startListeningState(maxWatchedPercentage),
    persistedListenedSeconds: 0,
    hasCountedListen: false,
    lastFlushedAt: now,
    lastProgressLoggedAt: now,
  };
}

function forgetListeningHistory(now: number) {
  historyEraseCount += 1;
  historyByVideoId = {};

  if (trackListening === undefined) {
    return;
  }

  trackListening = createTrackListening(trackListening.videoId, 0, now);
  lastSampleAt = now;
}

function wait(delayMs: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, delayMs);
  });
}

function sendCommand(command: PlayerCommand): Promise<CommandResult | undefined> {
  const requestId = nextRequestId;

  nextRequestId += 1;

  return new Promise((resolve) => {
    const timeout = window.setTimeout(() => {
      pendingCommands.delete(requestId);
      resolve(undefined);
    }, COMMAND_TIMEOUT_MS);

    pendingCommands.set(requestId, (result) => {
      window.clearTimeout(timeout);
      resolve(result);
    });

    postToMainWorld({ ...command, requestId });
  });
}

async function pausePlayback(): Promise<void> {
  await sendCommand({ command: "pause" });
}

async function readQueueRows(): Promise<QueueRow[]> {
  const result = await sendCommand({ command: "readQueue" });

  return result?.command === "readQueue" ? result.rows : [];
}

async function readWhenReady<Item>(read: () => Promise<Item[]>, timeoutMs: number, run: SkipRun, sequence: number): Promise<Item[]> {
  const deadline = Date.now() + timeoutMs;

  while (true) {
    const items = await read();

    if (items.length > 0 || Date.now() >= deadline || !isRunActive(run, sequence)) {
      return items;
    }

    await wait(LIST_READ_INTERVAL_MS);
  }
}

function readQueueRowsWhenReady(run: SkipRun, sequence: number): Promise<QueueRow[]> {
  return readWhenReady(readQueueRows, LIST_READ_TIMEOUT_MS, run, sequence);
}

async function clickQueueRow(index: number): Promise<boolean> {
  const result = await sendCommand({ command: "clickQueueRow", index });

  return result?.command === "clickQueueRow" && result.isClicked;
}

async function clickNextTrack(): Promise<boolean> {
  const result = await sendCommand({ command: "clickNext" });

  return result?.command === "clickNext" && result.isClicked;
}

async function readRelatedCandidates(): Promise<RelatedCandidate[]> {
  const result = await sendCommand({ command: "readRelated" });

  return result?.command === "readRelated" ? result.candidates : [];
}

function readRelatedCandidatesWhenReady(run: SkipRun, sequence: number): Promise<RelatedCandidate[]> {
  return readWhenReady(readRelatedCandidates, LIST_READ_TIMEOUT_MS, run, sequence);
}

async function clickRelatedCandidate(videoId: string): Promise<boolean> {
  const result = await sendCommand({ command: "clickRelated", videoId });

  return result?.command === "clickRelated" && result.isClicked;
}

type RuntimeMessage =
  | { kind: typeof RECORD_SKIP_MESSAGE }
  | { kind: typeof CURRENT_TRACK_MESSAGE; track: CurrentTrack }
  | { kind: typeof CLEAR_CURRENT_TRACK_MESSAGE }
  | StatisticsMessage;

function sendRuntimeMessage(message: RuntimeMessage): void {
  chrome.runtime.sendMessage(message).catch(() => undefined);
}

function recordSkipOnBadge() {
  sendRuntimeMessage({ kind: RECORD_SKIP_MESSAGE });
}

function reportCurrentTrack(track: CurrentTrack) {
  sendRuntimeMessage({ kind: CURRENT_TRACK_MESSAGE, track });
}

function clearReportedCurrentTrack() {
  sendRuntimeMessage({ kind: CLEAR_CURRENT_TRACK_MESSAGE });
}

function clearNavigationTimer() {
  if (navigationTimer === undefined) {
    return;
  }

  window.clearTimeout(navigationTimer);
  navigationTimer = undefined;
}

function finishExhausted(videoId: string) {
  clearNavigationTimer();
  appendLog(exhaustedEvent({ now: Date.now(), videoId, candidatesChecked: skipRun?.checkedVideoIds.size ?? 0 }));
  skipRun = undefined;
  pendingSkip = undefined;
  void pausePlayback();
}

function scheduleExhaustion(videoId: string, run: SkipRun, sequence: number) {
  clearNavigationTimer();
  navigationTimer = window.setTimeout(() => {
    if (isRunActive(run, sequence)) {
      continueAfterFailure(videoId, run, sequence);
    }
  }, NAVIGATION_TIMEOUT_MS);
}

function logPendingSkip(now: number, videoId: string) {
  if (!pendingSkip) {
    return;
  }

  appendLog(skipEvent({ now, from: pendingSkip.from, to: videoId, via: "next-button", attempt: pendingSkip.attempt }));
  pendingSkip = undefined;
}

type TrackEvaluation = {
  source: EntrySource;
  videoId: string;
  channelId: string;
  isLive: boolean;
  settings: Settings;
  now: number;
};

function evaluateTrack({ source, videoId, channelId, isLive, settings: currentSettings, now }: TrackEvaluation): Decision {
  return evaluate({
    source,
    isLive,
    videoId,
    channelId,
    historyEntry: historyByVideoId[videoId],
    bansByTarget,
    settings: currentSettings,
    now,
  });
}

function evaluateCandidate(videoId: string, currentSettings: Settings): Decision {
  return evaluateTrack({ source: "unknown", videoId, channelId: "", isLive: false, settings: currentSettings, now: Date.now() });
}

function isCandidateAllowed(videoId: string, run: SkipRun, currentSettings: Settings): boolean {
  run.checkedVideoIds.add(videoId);

  return evaluateCandidate(videoId, currentSettings).action === "play";
}

function createCandidateCheck(run: SkipRun, currentSettings: Settings) {
  return (videoId: string) => isCandidateAllowed(videoId, run, currentSettings);
}

function finishJump(videoId: string, targetVideoId: string, via: SkipVia, skipAttempt: number, isClicked: boolean, run: SkipRun, sequence: number) {
  if (!isRunActive(run, sequence)) {
    return;
  }

  if (!isClicked) {
    continueAfterFailure(videoId, run, sequence);

    return;
  }

  appendLog(skipEvent({ now: Date.now(), from: videoId, to: targetVideoId, via, attempt: skipAttempt }));
  recordSkipOnBadge();
  blockedVideoId = undefined;
  scheduleExhaustion(videoId, run, sequence);
}

async function jumpToQueueRow(videoId: string, row: QueueRow, run: SkipRun, sequence: number) {
  const isClicked = await clickQueueRow(row.index);

  finishJump(videoId, row.videoId, "panel-index", run.attemptsUsed + 1, isClicked, run, sequence);
}

async function jumpToRelatedCandidate(videoId: string, candidate: RelatedCandidate, run: SkipRun, sequence: number) {
  run.attemptsUsed += 1;
  const isClicked = await clickRelatedCandidate(candidate.videoId);

  finishJump(videoId, candidate.videoId, "related", run.attemptsUsed, isClicked, run, sequence);
}

async function clickNextAndWait(videoId: string, run: SkipRun, sequence: number, currentSettings: Settings) {
  while (run.attemptsUsed < currentSettings.maxSkipAttempts) {
    run.attemptsUsed += 1;
    pendingSkip = { from: videoId, attempt: run.attemptsUsed };

    const isClicked = await clickNextTrack();

    if (!isRunActive(run, sequence)) {
      return;
    }

    if (isClicked) {
      recordSkipOnBadge();
      scheduleExhaustion(videoId, run, sequence);

      return;
    }

    pendingSkip = undefined;
  }

  await rescueFromRelated(videoId, run, sequence, currentSettings);
}

function continueAfterFailure(videoId: string, run: SkipRun, sequence: number) {
  if (!isRunActive(run, sequence)) {
    return;
  }

  const currentSettings = settings;

  if (!currentSettings) {
    finishExhausted(videoId);

    return;
  }

  if (run.attemptsUsed < currentSettings.maxSkipAttempts) {
    void clickNextAndWait(videoId, run, sequence, currentSettings);

    return;
  }

  void rescueFromRelated(videoId, run, sequence, currentSettings);
}

async function rescueFromRelated(videoId: string, run: SkipRun, sequence: number, currentSettings: Settings) {
  pendingSkip = undefined;

  const canRescue = canRunRelatedRescue({
    attemptsUsed: run.attemptsUsed,
    maxSkipAttempts: currentSettings.maxSkipAttempts,
    hasUsedRelatedRescue: run.hasUsedRelatedRescue,
  });

  if (!canRescue) {
    finishExhausted(videoId);

    return;
  }

  const relatedCandidates = await readRelatedCandidatesWhenReady(run, sequence);

  if (!isRunActive(run, sequence)) {
    return;
  }

  const plan = planRelatedRescue({
    relatedCandidates,
    hasUsedRelatedRescue: run.hasUsedRelatedRescue,
    isAllowed: createCandidateCheck(run, currentSettings),
  });

  if (plan.kind === "related") {
    run.hasUsedRelatedRescue = true;
    await jumpToRelatedCandidate(videoId, plan.candidate, run, sequence);

    return;
  }

  finishExhausted(videoId);
}

async function startSkip(videoId: string, sequence: number, currentSettings: Settings) {
  blockedVideoId = videoId;
  await pausePlayback();

  const run = skipRun ?? { attemptsUsed: 0, checkedVideoIds: new Set<string>(), hasUsedRelatedRescue: false };

  skipRun = run;
  run.checkedVideoIds.add(videoId);

  const rows = await readQueueRowsWhenReady(run, sequence);

  if (!isRunActive(run, sequence)) {
    return;
  }

  const plan = planQueueStep({
    rows,
    currentVideoId: videoId,
    attemptsUsed: run.attemptsUsed,
    maxSkipAttempts: currentSettings.maxSkipAttempts,
    isAllowed: createCandidateCheck(run, currentSettings),
  });

  if (!isRunActive(run, sequence)) {
    return;
  }

  if (plan.kind === "panel") {
    await jumpToQueueRow(videoId, plan.row, run, sequence);

    return;
  }

  if (plan.kind === "next") {
    await clickNextAndWait(videoId, run, sequence, currentSettings);

    return;
  }

  await rescueFromRelated(videoId, run, sequence, currentSettings);
}

async function handleWatchEntry(entry: WatchEntry) {
  await loadState();

  entrySequence += 1;
  const sequence = entrySequence;
  const now = Date.now();
  const currentSettings = settings;

  clearNavigationTimer();
  stopTrackListening(now);
  currentTrack = { videoId: entry.videoId, channelId: entry.channelId, title: entry.title };
  reportCurrentTrack(currentTrack);

  if (!currentSettings?.enabled) {
    skipRun = undefined;
    pendingSkip = undefined;
    blockedVideoId = undefined;

    return;
  }

  logPendingSkip(now, entry.videoId);
  appendLog(attemptEvent({ now, videoId: entry.videoId, source: entry.source }));
  recordAttemptStatistics(now, entry.videoId, entry.title);

  const decision = evaluateTrack({
    source: entry.source,
    videoId: entry.videoId,
    channelId: entry.channelId,
    isLive: entry.isLive,
    settings: currentSettings,
    now,
  });

  appendLog(decisionEvent({ now, videoId: entry.videoId, decision }));
  recordDecisionStatistics(now, entry.videoId, entry.title, decision);

  if (decision.action === "play") {
    skipRun = undefined;
    blockedVideoId = undefined;
    startTrackListening(entry.videoId, now);

    return;
  }

  void startSkip(entry.videoId, sequence, currentSettings);
}

async function handleUserGesture(videoId: string) {
  await loadState();

  const currentSettings = settings;

  if (!currentSettings?.enabled || blockedVideoId !== videoId) {
    return;
  }

  const now = Date.now();
  const channelId = currentTrack?.videoId === videoId ? currentTrack.channelId : "";
  const title = currentTrack?.videoId === videoId ? currentTrack.title : "";
  const decision = evaluateTrack({ source: "click", videoId, channelId, isLive: false, settings: currentSettings, now });

  appendLog(decisionEvent({ now, videoId, decision }));
  recordDecisionStatistics(now, videoId, title, decision);

  if (decision.action === "skip") {
    void pausePlayback();

    return;
  }

  entrySequence += 1;
  skipRun = undefined;
  pendingSkip = undefined;
  blockedVideoId = undefined;
  clearNavigationTimer();
  startTrackListening(videoId, now);
}

async function skipCurrentTrackWhenBanned() {
  await loadState();

  const currentSettings = settings;
  const track = currentTrack;
  const now = Date.now();
  const ban = track === undefined ? undefined : findActiveBan({ bansByTarget, videoId: track.videoId, channelId: track.channelId, now });

  if (!currentSettings?.enabled || !track || ban === undefined || trackListening?.videoId !== track.videoId) {
    return;
  }

  const reason = ban.scope === "track" ? "ban-track" : "ban-channel";
  const decision: Decision = { action: "skip", reason };

  entrySequence += 1;
  const sequence = entrySequence;

  clearNavigationTimer();
  appendLog(decisionEvent({ now, videoId: track.videoId, decision }));
  recordDecisionStatistics(now, track.videoId, track.title, decision);
  stopTrackListening(now);
  void startSkip(track.videoId, sequence, currentSettings);
}

function resolveCommand(message: { requestId: number; result: CommandResult }) {
  const resolve = pendingCommands.get(message.requestId);

  if (!resolve) {
    return;
  }

  pendingCommands.delete(message.requestId);
  resolve(message.result);
}

window.addEventListener("message", (event) => {
  const message = readMainToIsolated(event.data);

  if (!message) {
    return;
  }

  if (message.kind === "watchEntered") {
    void handleWatchEntry(message);

    return;
  }

  if (message.kind === "userGesture") {
    void handleUserGesture(message.videoId);

    return;
  }

  resolveCommand(message);
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") {
    return;
  }

  const settingsChange = changes[SETTINGS_KEY];

  if (settingsChange) {
    settings = validateSettings(settingsChange.newValue);

    if (!settings.enabled) {
      entrySequence += 1;
      skipRun = undefined;
      pendingSkip = undefined;
      blockedVideoId = undefined;
      clearNavigationTimer();
      stopTrackListening(Date.now());
    }
  }

  const bansChange = changes[BANS_KEY];

  if (bansChange) {
    bansByTarget = validateBans(bansChange.newValue);
    void skipCurrentTrackWhenBanned();
  }

  const historyChange = changes[LISTENING_HISTORY_KEY];

  if (historyChange && isEmptyListeningHistory(historyChange.newValue)) {
    forgetListeningHistory(Date.now());
    void discardStoredListeningHistory();
  }
});

document.addEventListener(
  "ended",
  () => {
    measurePlayback();
    flushListening(Date.now(), true);
  },
  true,
);

window.addEventListener("pagehide", () => {
  measurePlayback();
  stopTrackListening(Date.now());
  clearReportedCurrentTrack();
});

void loadState();
