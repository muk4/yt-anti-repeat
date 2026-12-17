import { type BansByTarget, findActiveBan, validateBans } from "./core/bans";
import { type Decision, type EntrySource, evaluate } from "./core/decision";
import { attemptEvent, decisionEvent, exhaustedEvent, type LogEvent, progressEvent, skipEvent } from "./core/eventLog";
import { accumulateListening, type ListeningHistory, type ListeningState, startListeningState, toHistoryEntry } from "./core/listening";
import { type Settings, validateSettings } from "./core/settings";
import { planSkipStep, type QueueRow } from "./core/skip";
import { RECORD_SKIP_MESSAGE } from "./shared/badge";
import { requestBans } from "./shared/bansMessages";
import { type CommandResult, type PlayerCommand, postToMainWorld, readMainToIsolated, type WatchEntry } from "./shared/bridge";
import { CLEAR_CURRENT_TRACK_MESSAGE, CURRENT_TRACK_MESSAGE, type CurrentTrack } from "./shared/currentTrack";
import { appendToEventLog, BANS_KEY, loadListeningHistory, loadSettings, SETTINGS_KEY, saveListeningHistory } from "./shared/storage";

const MEASUREMENT_INTERVAL_MS = 1000;
const HISTORY_FLUSH_INTERVAL_MS = 5000;
const PROGRESS_LOG_INTERVAL_MS = 15000;
const COMMAND_TIMEOUT_MS = 3000;
const NAVIGATION_TIMEOUT_MS = 8000;
const QUEUE_READ_TIMEOUT_MS = 2500;
const QUEUE_READ_INTERVAL_MS = 250;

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

const pendingCommands = new Map<number, (result: CommandResult) => void>();

const isRunActive = (run: SkipRun, sequence: number): boolean => sequence === entrySequence && skipRun === run;

const loadState = (): Promise<void> => {
  stateLoader ??= (async () => {
    settings = await loadSettings();
    bansByTarget = await requestBans();
    historyByVideoId = await loadListeningHistory();
  })();

  return stateLoader;
};

const appendLog = (event: LogEvent): void => {
  void appendToEventLog(event);
};

const flushListening = (now: number, isFinal: boolean) => {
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
  logProgressWhenDue(listening, now, isFinal);
};

const logProgressWhenDue = (listening: TrackListening, now: number, isFinal: boolean) => {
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
};

const measurePlayback = () => {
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
};

const stopTrackListening = (now: number) => {
  if (measurementTimer !== undefined) {
    window.clearInterval(measurementTimer);
    measurementTimer = undefined;
  }

  if (!trackListening) {
    return;
  }

  flushListening(now, true);
  trackListening = undefined;
};

const startTrackListening = (videoId: string, now: number) => {
  const previousEntry = historyByVideoId[videoId];

  trackListening = {
    videoId,
    state: startListeningState(previousEntry?.maxWatchedPercentage ?? 0),
    persistedListenedSeconds: 0,
    hasCountedListen: false,
    lastFlushedAt: now,
    lastProgressLoggedAt: now,
  };
  lastSampleAt = now;
  measurementTimer = window.setInterval(measurePlayback, MEASUREMENT_INTERVAL_MS);
};

const wait = (delayMs: number): Promise<void> =>
  new Promise((resolve) => {
    window.setTimeout(resolve, delayMs);
  });

const sendCommand = (command: PlayerCommand): Promise<CommandResult | undefined> => {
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
};

const pausePlayback = async (): Promise<void> => {
  await sendCommand({ command: "pause" });
};

const readQueueRows = async (): Promise<QueueRow[]> => {
  const result = await sendCommand({ command: "readQueue" });

  return result?.command === "readQueue" ? result.rows : [];
};

const readQueueRowsWhenReady = async (run: SkipRun, sequence: number): Promise<QueueRow[]> => {
  const deadline = Date.now() + QUEUE_READ_TIMEOUT_MS;

  while (true) {
    const rows = await readQueueRows();

    if (rows.length > 0 || Date.now() >= deadline || !isRunActive(run, sequence)) {
      return rows;
    }

    await wait(QUEUE_READ_INTERVAL_MS);
  }
};

const clickQueueRow = async (index: number): Promise<boolean> => {
  const result = await sendCommand({ command: "clickQueueRow", index });

  return result?.command === "clickQueueRow" && result.isClicked;
};

const clickNextTrack = async (): Promise<boolean> => {
  const result = await sendCommand({ command: "clickNext" });

  return result?.command === "clickNext" && result.isClicked;
};

type RuntimeMessage =
  | { kind: typeof RECORD_SKIP_MESSAGE }
  | { kind: typeof CURRENT_TRACK_MESSAGE; track: CurrentTrack }
  | { kind: typeof CLEAR_CURRENT_TRACK_MESSAGE };

const sendRuntimeMessage = (message: RuntimeMessage): void => {
  chrome.runtime.sendMessage(message).catch(() => undefined);
};

const recordSkipOnBadge = () => {
  sendRuntimeMessage({ kind: RECORD_SKIP_MESSAGE });
};

const reportCurrentTrack = (track: CurrentTrack) => {
  sendRuntimeMessage({ kind: CURRENT_TRACK_MESSAGE, track });
};

const clearReportedCurrentTrack = () => {
  sendRuntimeMessage({ kind: CLEAR_CURRENT_TRACK_MESSAGE });
};

const clearNavigationTimer = () => {
  if (navigationTimer === undefined) {
    return;
  }

  window.clearTimeout(navigationTimer);
  navigationTimer = undefined;
};

const finishExhausted = (videoId: string) => {
  clearNavigationTimer();
  appendLog(exhaustedEvent({ now: Date.now(), videoId, candidatesChecked: skipRun?.checkedVideoIds.size ?? 0 }));
  skipRun = undefined;
  pendingSkip = undefined;
  void pausePlayback();
};

const scheduleExhaustion = (videoId: string) => {
  clearNavigationTimer();
  navigationTimer = window.setTimeout(() => {
    if (skipRun !== undefined) {
      finishExhausted(videoId);
    }
  }, NAVIGATION_TIMEOUT_MS);
};

const logPendingSkip = (now: number, videoId: string) => {
  if (!pendingSkip) {
    return;
  }

  appendLog(skipEvent({ now, from: pendingSkip.from, to: videoId, via: "next-button", attempt: pendingSkip.attempt }));
  pendingSkip = undefined;
};

type TrackEvaluation = {
  source: EntrySource;
  videoId: string;
  channelId: string;
  isLive: boolean;
  settings: Settings;
  now: number;
};

const evaluateTrack = ({ source, videoId, channelId, isLive, settings: currentSettings, now }: TrackEvaluation): Decision =>
  evaluate({ source, isLive, videoId, channelId, historyEntry: historyByVideoId[videoId], bansByTarget, settings: currentSettings, now });

const evaluateCandidate = (videoId: string, currentSettings: Settings): Decision =>
  evaluateTrack({ source: "unknown", videoId, channelId: "", isLive: false, settings: currentSettings, now: Date.now() });

const jumpToQueueRow = async (videoId: string, row: QueueRow, run: SkipRun, sequence: number) => {
  const isClicked = await clickQueueRow(row.index);

  if (!isRunActive(run, sequence)) {
    return;
  }

  if (!isClicked) {
    finishExhausted(videoId);
    return;
  }

  appendLog(skipEvent({ now: Date.now(), from: videoId, to: row.videoId, via: "panel-index", attempt: run.attemptsUsed + 1 }));
  recordSkipOnBadge();
  blockedVideoId = undefined;
  scheduleExhaustion(videoId);
};

const clickNextAndWait = async (videoId: string, run: SkipRun, sequence: number) => {
  run.attemptsUsed += 1;
  pendingSkip = { from: videoId, attempt: run.attemptsUsed };

  const isClicked = await clickNextTrack();

  if (!isRunActive(run, sequence)) {
    return;
  }

  if (!isClicked) {
    pendingSkip = undefined;
    finishExhausted(videoId);
    return;
  }

  recordSkipOnBadge();
  scheduleExhaustion(videoId);
};

const startSkip = async (videoId: string, sequence: number, currentSettings: Settings) => {
  blockedVideoId = videoId;
  await pausePlayback();

  const run = skipRun ?? { attemptsUsed: 0, checkedVideoIds: new Set<string>() };
  skipRun = run;
  run.checkedVideoIds.add(videoId);

  const rows = await readQueueRowsWhenReady(run, sequence);

  if (!isRunActive(run, sequence)) {
    return;
  }

  const isAllowed = (candidateVideoId: string) => {
    run.checkedVideoIds.add(candidateVideoId);
    return evaluateCandidate(candidateVideoId, currentSettings).action === "play";
  };

  const plan = planSkipStep({
    rows,
    currentVideoId: videoId,
    attemptsUsed: run.attemptsUsed,
    maxSkipAttempts: currentSettings.maxSkipAttempts,
    isAllowed,
  });

  if (!isRunActive(run, sequence)) {
    return;
  }

  if (plan.kind === "panel") {
    await jumpToQueueRow(videoId, plan.row, run, sequence);
    return;
  }

  if (plan.kind === "next") {
    await clickNextAndWait(videoId, run, sequence);
    return;
  }

  finishExhausted(videoId);
};

const handleWatchEntry = async (entry: WatchEntry) => {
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

  const decision = evaluateTrack({
    source: entry.source,
    videoId: entry.videoId,
    channelId: entry.channelId,
    isLive: entry.isLive,
    settings: currentSettings,
    now,
  });
  appendLog(decisionEvent({ now, videoId: entry.videoId, decision }));

  if (decision.action === "play") {
    skipRun = undefined;
    blockedVideoId = undefined;
    startTrackListening(entry.videoId, now);
    return;
  }

  void startSkip(entry.videoId, sequence, currentSettings);
};

const handleUserGesture = async (videoId: string) => {
  await loadState();

  const currentSettings = settings;

  if (!currentSettings?.enabled || blockedVideoId !== videoId) {
    return;
  }

  const now = Date.now();
  const channelId = currentTrack?.videoId === videoId ? currentTrack.channelId : "";
  const decision = evaluateTrack({ source: "click", videoId, channelId, isLive: false, settings: currentSettings, now });

  appendLog(decisionEvent({ now, videoId, decision }));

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
};

const skipCurrentTrackWhenBanned = async () => {
  await loadState();

  const currentSettings = settings;
  const track = currentTrack;
  const now = Date.now();
  const ban = track === undefined ? undefined : findActiveBan({ bansByTarget, videoId: track.videoId, channelId: track.channelId, now });

  if (!currentSettings?.enabled || !track || ban === undefined || trackListening?.videoId !== track.videoId) {
    return;
  }

  const reason = ban.scope === "track" ? "ban-track" : "ban-channel";
  entrySequence += 1;
  const sequence = entrySequence;

  clearNavigationTimer();
  appendLog(decisionEvent({ now, videoId: track.videoId, decision: { action: "skip", reason } }));
  stopTrackListening(now);
  void startSkip(track.videoId, sequence, currentSettings);
};

const resolveCommand = (message: { requestId: number; result: CommandResult }) => {
  const resolve = pendingCommands.get(message.requestId);

  if (!resolve) {
    return;
  }

  pendingCommands.delete(message.requestId);
  resolve(message.result);
};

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
