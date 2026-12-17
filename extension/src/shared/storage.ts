import { type Ban, type BansByTarget, pruneExpiredBans, validateBans } from "../core/bans";
import { appendEvent, isLogEvent, type LogEvent } from "../core/eventLog";
import { type ListeningHistory, validateListeningHistory } from "../core/listening";
import { type Settings, validateSettings } from "../core/settings";
import { type CurrentTrack, isCurrentTrack } from "./currentTrack";

export const SETTINGS_KEY = "settings";
export const BANS_KEY = "bans";

const CURRENT_TRACK_KEY = "currentTrack";
const LISTENING_HISTORY_KEY = "listeningHistory";
const EVENT_LOG_KEY = "eventLog";
const SESSION_SKIP_COUNT_KEY = "sessionSkipCount";

export const createWriteQueue = () => {
  let writer: Promise<void> = Promise.resolve();

  return (write: () => Promise<void>): Promise<void> => {
    writer = writer.then(write).catch(() => undefined);

    return writer;
  };
};

const enqueueBansWrite = createWriteQueue();
const enqueueHistoryWrite = createWriteQueue();
const enqueueEventLogWrite = createWriteQueue();

export const loadSettings = async (): Promise<Settings> => {
  const storedValues = await chrome.storage.local.get(SETTINGS_KEY);
  const storedSettings = storedValues[SETTINGS_KEY];
  const settings = validateSettings(storedSettings);

  if (storedSettings === undefined) {
    await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
  }

  return settings;
};

export const saveSettings = async (settings: Settings): Promise<Settings> => {
  const validatedSettings = validateSettings(settings);
  await chrome.storage.local.set({ [SETTINGS_KEY]: validatedSettings });

  return validatedSettings;
};

export const loadListeningHistory = async (): Promise<ListeningHistory> => {
  const storedValues = await chrome.storage.local.get(LISTENING_HISTORY_KEY);
  const storedHistory: unknown = storedValues[LISTENING_HISTORY_KEY];

  return validateListeningHistory(storedHistory);
};

export const saveListeningHistory = (history: ListeningHistory): void => {
  enqueueHistoryWrite(async () => {
    await chrome.storage.local.set({ [LISTENING_HISTORY_KEY]: history });
  });
};

export const loadBans = async (now: number): Promise<BansByTarget> => {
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
};

export const saveBan = async (ban: Ban): Promise<BansByTarget> => {
  let nextBans: BansByTarget = {};

  await enqueueBansWrite(async () => {
    const storedValues = await chrome.storage.local.get(BANS_KEY);
    const activeBans = pruneExpiredBans(validateBans(storedValues[BANS_KEY]), ban.createdAt);
    nextBans = { ...activeBans, [ban.target]: ban };
    await chrome.storage.local.set({ [BANS_KEY]: nextBans });
  });

  return nextBans;
};

const loadEventLog = async (): Promise<LogEvent[]> => {
  const storedValues = await chrome.storage.local.get(EVENT_LOG_KEY);
  const storedLog: unknown = storedValues[EVENT_LOG_KEY];

  return Array.isArray(storedLog) ? storedLog.filter(isLogEvent) : [];
};

export const appendToEventLog = (event: LogEvent): Promise<void> =>
  enqueueEventLogWrite(async () => {
    const eventLog = appendEvent(await loadEventLog(), event);
    await chrome.storage.local.set({ [EVENT_LOG_KEY]: eventLog });
  });

export const loadCurrentTrack = async (): Promise<CurrentTrack | undefined> => {
  const storedValues = await chrome.storage.session.get(CURRENT_TRACK_KEY);
  const storedTrack: unknown = storedValues[CURRENT_TRACK_KEY];

  return isCurrentTrack(storedTrack) ? storedTrack : undefined;
};

export const saveCurrentTrack = async (track: CurrentTrack): Promise<void> => {
  await chrome.storage.session.set({ [CURRENT_TRACK_KEY]: track });
};

export const clearCurrentTrack = async (): Promise<void> => {
  await chrome.storage.session.remove(CURRENT_TRACK_KEY);
};

const isSkipCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;

export const loadSessionSkipCount = async (): Promise<number> => {
  const storedValues = await chrome.storage.session.get(SESSION_SKIP_COUNT_KEY);
  const storedSkipCount: unknown = storedValues[SESSION_SKIP_COUNT_KEY];

  return isSkipCount(storedSkipCount) ? storedSkipCount : 0;
};

export const recordSessionSkip = async (): Promise<number> => {
  const skipCount = (await loadSessionSkipCount()) + 1;
  await chrome.storage.session.set({ [SESSION_SKIP_COUNT_KEY]: skipCount });

  return skipCount;
};

export const resetSessionSkipCount = async (): Promise<void> => {
  await chrome.storage.session.remove(SESSION_SKIP_COUNT_KEY);
};
