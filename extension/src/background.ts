import type { BansByTarget } from "./core/bans";
import { banEvent } from "./core/eventLog";
import { recordAttempt, recordDecision, recordListening } from "./core/statistics";
import { formatBadgeText, isRecordSkipMessage, isResetSkipCountMessage } from "./shared/badge";
import { type BansRequest, isBansRequest, LOAD_BANS_MESSAGE } from "./shared/bansMessages";
import { isClearCurrentTrackMessage, isCurrentTrackMessage } from "./shared/currentTrack";
import { isStatisticsMessage, type StatisticsMessage } from "./shared/statisticsMessages";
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
  updateDailyStatistics,
} from "./shared/storage";

const BADGE_BACKGROUND_COLOR = "#0b6b5b";
const BADGE_TEXT_COLOR = "#ffffff";

async function configureBadgeAppearance(): Promise<void> {
  await chrome.action.setBadgeBackgroundColor({ color: BADGE_BACKGROUND_COLOR });
  await chrome.action.setBadgeTextColor({ color: BADGE_TEXT_COLOR });
}

async function showSkipCount(skipCount: number): Promise<void> {
  await chrome.action.setBadgeText({ text: formatBadgeText(skipCount) });
}

async function initializeBadge(): Promise<void> {
  await configureBadgeAppearance();
  await showSkipCount(await loadSessionSkipCount());
}

async function clearSessionSkipCount(): Promise<void> {
  await resetSessionSkipCount();
  await showSkipCount(0);
}

async function answerBansRequest(request: BansRequest): Promise<BansByTarget> {
  if (request.kind === LOAD_BANS_MESSAGE) {
    return loadBans(Date.now());
  }

  const bansByTarget = await saveBan(request.ban);

  await appendToEventLog(banEvent(request.ban));

  return bansByTarget;
}

function applyStatisticsMessage(message: StatisticsMessage): Promise<void> {
  return updateDailyStatistics((dailyStatistics) => {
    if (message.type === "attempt") {
      return recordAttempt(dailyStatistics, { videoId: message.videoId, day: message.day, title: message.title });
    }

    if (message.type === "decision") {
      return recordDecision(dailyStatistics, {
        videoId: message.videoId,
        day: message.day,
        title: message.title,
        decision: message.decision,
      });
    }

    return recordListening(dailyStatistics, {
      videoId: message.videoId,
      day: message.day,
      listenedSecondsDelta: message.listenedSecondsDelta,
      maxWatchedPercentage: message.maxWatchedPercentage,
    });
  });
}

chrome.runtime.onInstalled.addListener(async () => {
  await loadSettings();
});

chrome.runtime.onStartup.addListener(async () => {
  await clearSessionSkipCount();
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

  if (isResetSkipCountMessage(message)) {
    void clearSessionSkipCount();

    return false;
  }

  if (isCurrentTrackMessage(message)) {
    void saveCurrentTrack(message.track);

    return false;
  }

  if (isClearCurrentTrackMessage(message)) {
    void clearCurrentTrack();
  }

  if (isStatisticsMessage(message)) {
    void applyStatisticsMessage(message);
  }

  return false;
});

void initializeBadge();
