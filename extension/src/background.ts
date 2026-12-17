import type { BansByTarget } from "./core/bans";
import { banEvent } from "./core/eventLog";
import { formatBadgeText, isRecordSkipMessage } from "./shared/badge";
import { type BansRequest, isBansRequest, LOAD_BANS_MESSAGE } from "./shared/bansMessages";
import { isClearCurrentTrackMessage, isCurrentTrackMessage } from "./shared/currentTrack";
import {
  appendToEventLog,
  clearCurrentTrack,
  loadBans,
  loadSessionSkipCount,
  loadSettings,
  recordSessionSkip,
  resetSessionSkipCount,
  saveBan,
  saveCurrentTrack,
} from "./shared/storage";

const showSkipCount = async (skipCount: number): Promise<void> => {
  await chrome.action.setBadgeText({ text: formatBadgeText(skipCount) });
};

const answerBansRequest = async (request: BansRequest): Promise<BansByTarget> => {
  if (request.kind === LOAD_BANS_MESSAGE) {
    return loadBans(Date.now());
  }

  const bansByTarget = await saveBan(request.ban);
  await appendToEventLog(banEvent(request.ban));

  return bansByTarget;
};

chrome.runtime.onInstalled.addListener(async () => {
  await loadSettings();
});

chrome.runtime.onStartup.addListener(async () => {
  await resetSessionSkipCount();
  await showSkipCount(0);
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (isBansRequest(message)) {
    void answerBansRequest(message).then((bansByTarget) => sendResponse({ bansByTarget }));

    return true;
  }

  if (isRecordSkipMessage(message)) {
    void recordSessionSkip().then(showSkipCount);

    return false;
  }

  if (isCurrentTrackMessage(message)) {
    void saveCurrentTrack(message.track);

    return false;
  }

  if (isClearCurrentTrackMessage(message)) {
    void clearCurrentTrack();
  }

  return false;
});

void loadSessionSkipCount().then(showSkipCount);
