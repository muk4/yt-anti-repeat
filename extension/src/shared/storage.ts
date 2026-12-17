import { appendEvent, isLogEvent, type LogEvent } from "../core/eventLog";
import { type ListeningHistory, validateListeningHistory } from "../core/listening";
import { type Settings, validateSettings } from "../core/settings";

export const SETTINGS_KEY = "settings";

const LISTENING_HISTORY_KEY = "listeningHistory";
const EVENT_LOG_KEY = "eventLog";
const SESSION_SKIP_COUNT_KEY = "sessionSkipCount";

export const createWriteQueue = () => {
  let writer: Promise<void> = Promise.resolve();

  return (write: () => Promise<void>): void => {
    writer = writer.then(write).catch(() => undefined);
  };
};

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

const loadEventLog = async (): Promise<LogEvent[]> => {
  const storedValues = await chrome.storage.local.get(EVENT_LOG_KEY);
  const storedLog: unknown = storedValues[EVENT_LOG_KEY];

  return Array.isArray(storedLog) ? storedLog.filter(isLogEvent) : [];
};

export const appendToEventLog = (event: LogEvent): void => {
  enqueueEventLogWrite(async () => {
    const eventLog = appendEvent(await loadEventLog(), event);
    await chrome.storage.local.set({ [EVENT_LOG_KEY]: eventLog });
  });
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
