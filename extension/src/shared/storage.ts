import { type Settings, validateSettings } from "./settings";

const SETTINGS_KEY = "settings";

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
