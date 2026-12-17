import { formatBadgeText, isRecordSkipMessage } from "./shared/badge";
import { isClearCurrentTrackMessage, isCurrentTrackMessage } from "./shared/currentTrack";
import { clearCurrentTrack, loadSessionSkipCount, loadSettings, recordSessionSkip, resetSessionSkipCount, saveCurrentTrack } from "./shared/storage";

const showSkipCount = async (skipCount: number): Promise<void> => {
  await chrome.action.setBadgeText({ text: formatBadgeText(skipCount) });
};

chrome.runtime.onInstalled.addListener(async () => {
  await loadSettings();
});

chrome.runtime.onStartup.addListener(async () => {
  await resetSessionSkipCount();
  await showSkipCount(0);
});

chrome.runtime.onMessage.addListener((message) => {
  if (isRecordSkipMessage(message)) {
    void recordSessionSkip().then(showSkipCount);
    return;
  }

  if (isCurrentTrackMessage(message)) {
    void saveCurrentTrack(message.track);
    return;
  }

  if (isClearCurrentTrackMessage(message)) {
    void clearCurrentTrack();
  }
});

void loadSessionSkipCount().then(showSkipCount);
