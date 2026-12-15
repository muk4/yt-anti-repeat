const SETTINGS_KEY = "enabled";
const DEFAULT_ENABLED = true;

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.sync.get(SETTINGS_KEY);
  if (stored[SETTINGS_KEY] === undefined) {
    await chrome.storage.sync.set({ [SETTINGS_KEY]: DEFAULT_ENABLED });
  }
});
