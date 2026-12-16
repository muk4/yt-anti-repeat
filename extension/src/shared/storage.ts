import { type Settings, validateSettings } from "./settings";

const SETTINGS_KEY = "settings";

export const loadSettings = async (): Promise<Settings> => {
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  const raw = stored[SETTINGS_KEY];
  const settings = validateSettings(raw);

  if (raw === undefined) {
    await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
  }

  return settings;
};

export const saveSettings = async (settings: Settings): Promise<Settings> => {
  const validated = validateSettings(settings);
  await chrome.storage.local.set({ [SETTINGS_KEY]: validated });
  return validated;
};
