import { loadSettings } from "./shared/storage";

chrome.runtime.onInstalled.addListener(async () => {
  await loadSettings();
});
