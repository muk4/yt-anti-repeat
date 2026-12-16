import { formatBadgeText, isRecordSkipMessage } from "./shared/badge";
import { loadSessionSkipCount, loadSettings, recordSessionSkip, resetSessionSkipCount } from "./shared/storage";

const showSkipCount = async (skipCount: number): Promise<void> => {
  await chrome.action.setBadgeText({ text: formatBadgeText(skipCount) });
};

chrome.runtime.onInstalled.addListener(async () => {
  await loadSettings();
  await resetSessionSkipCount();
  await showSkipCount(0);
});

chrome.runtime.onStartup.addListener(async () => {
  await resetSessionSkipCount();
  await showSkipCount(0);
});

chrome.runtime.onMessage.addListener((message) => {
  if (!isRecordSkipMessage(message)) {
    return;
  }

  void recordSessionSkip().then(showSkipCount);
});

void loadSessionSkipCount().then(showSkipCount);
