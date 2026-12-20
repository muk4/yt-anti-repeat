import { type Ban, type BansByTarget, pruneExpiredBans, validateBans } from "../core/bans";
import { type EraseScope, storageKeysToErase } from "../core/erase";
import { appendEvent, isLogEvent, type LogEvent, trimEventLog } from "../core/eventLog";
import { type ListeningHistory, validateListeningHistory } from "../core/listening";
import { type Settings, validateSettings } from "../core/settings";
import { type DailyStatisticsByTrack, validateDailyStatistics } from "../core/statistics";
import { BANS_KEY, DAILY_STATISTICS_KEY, EVENT_LOG_KEY, LISTENING_HISTORY_KEY, SETTINGS_KEY } from "../core/storageKeys";
import { type CurrentTrack, isCurrentTrack } from "./currentTrack";

const CURRENT_TRACK_KEY = "currentTrack";
const SESSION_SKIP_COUNT_KEY = "sessionSkipCount";

const EVENT_LOG_QUOTA_SHARE = 0.05;
const EVENT_LOG_LIMIT_BYTES = Math.floor(chrome.storage.local.QUOTA_BYTES * EVENT_LOG_QUOTA_SHARE);

export function createWriteQueue() {
  let writer: Promise<void> = Promise.resolve();

  return (write: () => Promise<void>): Promise<void> => {
    writer = writer.then(write).catch(() => undefined);

    return writer;
  };
}

const enqueueBansWrite = createWriteQueue();
const enqueueHistoryWrite = createWriteQueue();
const enqueueEventLogWrite = createWriteQueue();
const enqueueDailyStatisticsWrite = createWriteQueue();

export async function loadSettings(): Promise<Settings> {
  const storedValues = await chrome.storage.local.get(SETTINGS_KEY);
  const storedSettings = storedValues[SETTINGS_KEY];
  const settings = validateSettings(storedSettings);

  if (storedSettings === undefined) {
    await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
  }

  return settings;
}

export async function saveSettings(settings: Settings): Promise<Settings> {
  const validatedSettings = validateSettings(settings);

  await chrome.storage.local.set({ [SETTINGS_KEY]: validatedSettings });

  return validatedSettings;
}

async function writeClearedListeningHistory(): Promise<void> {
  await chrome.storage.local.set({ [LISTENING_HISTORY_KEY]: {} });
}

export async function eraseStoredData(scope: EraseScope): Promise<void> {
  await writeClearedListeningHistory();

  const storedValues: Record<string, unknown> = await chrome.storage.local.get(null);
  const keysToErase = storageKeysToErase(scope, Object.keys(storedValues));

  if (keysToErase.length === 0) {
    return;
  }

  await chrome.storage.local.remove(keysToErase);
}

export function discardStoredListeningHistory(): Promise<void> {
  return enqueueHistoryWrite(async () => {
    await chrome.storage.local.remove(LISTENING_HISTORY_KEY);
  });
}

export async function loadListeningHistory(): Promise<ListeningHistory> {
  const storedValues = await chrome.storage.local.get(LISTENING_HISTORY_KEY);
  const storedHistory: unknown = storedValues[LISTENING_HISTORY_KEY];

  return validateListeningHistory(storedHistory);
}

export function saveListeningHistory(history: ListeningHistory): void {
  enqueueHistoryWrite(async () => {
    await chrome.storage.local.set({ [LISTENING_HISTORY_KEY]: history });
  });
}

export async function loadBans(now: number): Promise<BansByTarget> {
  const storedValues = await chrome.storage.local.get(BANS_KEY);
  const storedBans = validateBans(storedValues[BANS_KEY]);
  const activeBans = pruneExpiredBans(storedBans, now);

  if (Object.keys(activeBans).length === Object.keys(storedBans).length) {
    return activeBans;
  }

  await enqueueBansWrite(async () => {
    const freshValues = await chrome.storage.local.get(BANS_KEY);
    const freshBans = validateBans(freshValues[BANS_KEY]);
    const prunedBans = pruneExpiredBans(freshBans, now);

    if (Object.keys(prunedBans).length !== Object.keys(freshBans).length) {
      await chrome.storage.local.set({ [BANS_KEY]: prunedBans });
    }
  });

  return activeBans;
}

export async function saveBan(ban: Ban): Promise<BansByTarget> {
  let nextBans: BansByTarget = {};

  await enqueueBansWrite(async () => {
    const storedValues = await chrome.storage.local.get(BANS_KEY);
    const activeBans = pruneExpiredBans(validateBans(storedValues[BANS_KEY]), ban.createdAt);

    nextBans = { ...activeBans, [ban.target]: ban };
    await chrome.storage.local.set({ [BANS_KEY]: nextBans });
  });

  return nextBans;
}

async function readStoredEventLog(): Promise<LogEvent[]> {
  const storedValues = await chrome.storage.local.get(EVENT_LOG_KEY);
  const storedLog: unknown = storedValues[EVENT_LOG_KEY];

  return Array.isArray(storedLog) ? storedLog.filter(isLogEvent) : [];
}

export async function loadEventLog(): Promise<LogEvent[]> {
  return trimEventLog(await readStoredEventLog(), EVENT_LOG_LIMIT_BYTES);
}

export function appendToEventLog(event: LogEvent): Promise<void> {
  return enqueueEventLogWrite(async () => {
    const eventLog = trimEventLog(appendEvent(await readStoredEventLog(), event), EVENT_LOG_LIMIT_BYTES);

    await chrome.storage.local.set({ [EVENT_LOG_KEY]: eventLog });
  });
}

export async function loadDailyStatistics(): Promise<DailyStatisticsByTrack> {
  const storedValues = await chrome.storage.local.get(DAILY_STATISTICS_KEY);
  const storedStatistics: unknown = storedValues[DAILY_STATISTICS_KEY];

  return validateDailyStatistics(storedStatistics);
}

export function updateDailyStatistics(update: (dailyStatistics: DailyStatisticsByTrack) => DailyStatisticsByTrack): Promise<void> {
  return enqueueDailyStatisticsWrite(async () => {
    const storedValues = await chrome.storage.local.get(DAILY_STATISTICS_KEY);
    const dailyStatistics = validateDailyStatistics(storedValues[DAILY_STATISTICS_KEY]);

    await chrome.storage.local.set({ [DAILY_STATISTICS_KEY]: update(dailyStatistics) });
  });
}

export async function loadCurrentTrack(): Promise<CurrentTrack | undefined> {
  const storedValues = await chrome.storage.session.get(CURRENT_TRACK_KEY);
  const storedTrack: unknown = storedValues[CURRENT_TRACK_KEY];

  return isCurrentTrack(storedTrack) ? storedTrack : undefined;
}

export async function saveCurrentTrack(track: CurrentTrack): Promise<void> {
  await chrome.storage.session.set({ [CURRENT_TRACK_KEY]: track });
}

export async function clearCurrentTrack(): Promise<void> {
  await chrome.storage.session.remove(CURRENT_TRACK_KEY);
}

function isSkipCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

export async function loadSessionSkipCount(): Promise<number> {
  const storedValues = await chrome.storage.session.get(SESSION_SKIP_COUNT_KEY);
  const storedSkipCount: unknown = storedValues[SESSION_SKIP_COUNT_KEY];

  return isSkipCount(storedSkipCount) ? storedSkipCount : 0;
}

export async function recordSessionSkip(): Promise<number> {
  const skipCount = (await loadSessionSkipCount()) + 1;

  await chrome.storage.session.set({ [SESSION_SKIP_COUNT_KEY]: skipCount });

  return skipCount;
}

export async function resetSessionSkipCount(): Promise<void> {
  await chrome.storage.session.remove(SESSION_SKIP_COUNT_KEY);
}
