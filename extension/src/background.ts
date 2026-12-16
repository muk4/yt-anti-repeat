import { loadSettings, removeLegacySyncKey } from './shared/storage';

chrome.runtime.onInstalled.addListener(async () => {
  await removeLegacySyncKey();
  await loadSettings();
});
