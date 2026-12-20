import { activeBanForTarget, type Ban, type BanScope, type BansByTarget, createBan } from "./core/bans";
import { DECISION_REASONS, type DecisionReason } from "./core/decision";
import { fromMilliseconds, isDurationUnit, toMilliseconds } from "./core/duration";
import type { EraseScope } from "./core/erase";
import { type DecisionLogEvent, historyClearedEvent, type LogEvent, recentDecisionEvents, settingsEvent } from "./core/eventLog";
import { type NumberRange, type NumberSetting, parseSettingsNumber, SETTINGS_LIMITS, type Settings, settingsChange } from "./core/settings";
import { aggregateTrackStatistics, type DailyStatisticsByTrack, type DailyTrackStatistics, type TrackStatistics } from "./core/statistics";
import { requestSkipCountReset } from "./shared/badge";
import { requestBan, requestBans } from "./shared/bansMessages";
import type { CurrentTrack } from "./shared/currentTrack";
import { type MessageKey, translate, translateDocument } from "./shared/i18n";
import {
  appendToEventLog,
  createWriteQueue,
  eraseStoredData,
  loadCurrentTrack,
  loadDailyStatistics,
  loadEventLog,
  loadSettings,
  saveSettings,
} from "./shared/storage";

type NumberField = {
  setting: NumberSetting;
  input: HTMLInputElement;
  error: HTMLElement;
  range: NumberRange;
};

type DurationField = {
  setting: NumberSetting;
  input: HTMLInputElement;
  unitSelect: HTMLSelectElement;
  error: HTMLElement;
  range: NumberRange;
};

type EraseAction = {
  scope: EraseScope;
  button: HTMLButtonElement;
  labelKey: MessageKey;
  doneKey: MessageKey;
};

function queryRequired<ElementType extends Element>(selector: string): ElementType {
  const element = document.querySelector<ElementType>(selector);

  if (!element) {
    throw new Error(`Popup markup is missing ${selector}`);
  }

  return element;
}

const enabledToggle = queryRequired<HTMLInputElement>("#enabled-toggle");
const enabledStatus = queryRequired<HTMLParagraphElement>("#enabled-status");
const settingsFields = queryRequired<HTMLFieldSetElement>("#settings-fields");
const trackTitle = queryRequired<HTMLParagraphElement>("#current-track-title");
const banTrackButton = queryRequired<HTMLButtonElement>("#ban-track-button");
const banChannelButton = queryRequired<HTMLButtonElement>("#ban-channel-button");
const banStatus = queryRequired<HTMLParagraphElement>("#ban-status");
const recentDecisionsList = queryRequired<HTMLUListElement>("#recent-decisions");
const decisionsEmpty = queryRequired<HTMLParagraphElement>("#decisions-empty");
const trackStatisticsElement = queryRequired<HTMLUListElement>("#track-statistics");
const statisticsEmpty = queryRequired<HTMLParagraphElement>("#statistics-empty");
const eraseHistoryButton = queryRequired<HTMLButtonElement>("#erase-history-button");
const eraseAllButton = queryRequired<HTMLButtonElement>("#erase-all-button");
const eraseStatus = queryRequired<HTMLParagraphElement>("#erase-status");

const RECENT_DECISIONS_LIMIT = 20;
const ERASE_CONFIRM_TIMEOUT_MS = 5000;
const REASON_MESSAGE_KEYS: Record<DecisionReason, MessageKey> = {
  fresh: "reasonFresh",
  "user-gesture": "reasonUserGesture",
  resumed: "reasonResumed",
  live: "reasonLive",
  cooldown: "reasonCooldown",
  "window-limit": "reasonWindowLimit",
  "ban-track": "reasonBanTrack",
  "ban-channel": "reasonBanChannel",
};

const thresholdField: NumberField = {
  setting: "thresholdPercentage",
  input: queryRequired<HTMLInputElement>("#threshold-input"),
  error: queryRequired<HTMLParagraphElement>("#threshold-error"),
  range: SETTINGS_LIMITS.thresholdPercentage,
};

const windowCountField: NumberField = {
  setting: "windowCount",
  input: queryRequired<HTMLInputElement>("#window-count-input"),
  error: queryRequired<HTMLParagraphElement>("#window-count-error"),
  range: SETTINGS_LIMITS.windowCount,
};

const attemptsField: NumberField = {
  setting: "maxSkipAttempts",
  input: queryRequired<HTMLInputElement>("#attempts-input"),
  error: queryRequired<HTMLParagraphElement>("#attempts-error"),
  range: SETTINGS_LIMITS.maxSkipAttempts,
};

const cooldownField: DurationField = {
  setting: "cooldownMs",
  input: queryRequired<HTMLInputElement>("#cooldown-input"),
  unitSelect: queryRequired<HTMLSelectElement>("#cooldown-unit"),
  error: queryRequired<HTMLParagraphElement>("#cooldown-error"),
  range: SETTINGS_LIMITS.cooldownMs,
};

const windowLengthField: DurationField = {
  setting: "windowMs",
  input: queryRequired<HTMLInputElement>("#window-length-input"),
  unitSelect: queryRequired<HTMLSelectElement>("#window-length-unit"),
  error: queryRequired<HTMLParagraphElement>("#window-length-error"),
  range: SETTINGS_LIMITS.windowMs,
};

const numberFields = [thresholdField, windowCountField, attemptsField];
const durationFields = [cooldownField, windowLengthField];
const enqueueSettingsWrite = createWriteQueue();
const eraseActions: EraseAction[] = [
  { scope: "history", button: eraseHistoryButton, labelKey: "eraseHistoryButton", doneKey: "eraseHistoryDone" },
  { scope: "all", button: eraseAllButton, labelKey: "eraseAllButton", doneKey: "eraseAllDone" },
];
const disarmTimerByButton = new Map<HTMLButtonElement, number>();

let settings: Settings | undefined;
let bansByTarget: BansByTarget = {};
let currentTrack: CurrentTrack | undefined;

function renderEnabledState(currentSettings: Settings) {
  enabledToggle.checked = currentSettings.enabled;
  enabledStatus.textContent = translate(currentSettings.enabled ? "statusEnabled" : "statusDisabled");
}

function formatExpiryDate(expiresAt: number): string {
  return new Date(expiresAt).toLocaleDateString(chrome.i18n.getUILanguage(), { dateStyle: "medium" });
}

function renderBanStatus(blockingBan: Ban | undefined) {
  banStatus.hidden = blockingBan === undefined;

  if (blockingBan !== undefined) {
    banStatus.textContent = translate("bannedUntil", formatExpiryDate(blockingBan.expiresAt));
  }
}

function createTextElement(className: string, text: string): HTMLSpanElement {
  const element = document.createElement("span");

  element.className = className;
  element.textContent = text;

  return element;
}

function formatDecisionTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString(chrome.i18n.getUILanguage(), { dateStyle: "short", timeStyle: "short" });
}

function trackTitlesByVideoId(trackStatisticsList: TrackStatistics[]): Record<string, string> {
  const titleByVideoId: Record<string, string> = {};

  for (const trackStatistics of trackStatisticsList) {
    titleByVideoId[trackStatistics.videoId] = trackStatistics.title;
  }

  return titleByVideoId;
}

function appendTitleAndId(item: HTMLLIElement, title: string, videoId: string) {
  item.append(createTextElement("entry-title", title || videoId));

  if (title !== "") {
    item.append(createTextElement("entry-id", videoId));
  }
}

function createDecisionItem(event: DecisionLogEvent, titleByVideoId: Record<string, string>): HTMLLIElement {
  const actionKey = event.action === "play" ? "decisionPlayed" : "decisionSkipped";
  const item = document.createElement("li");

  item.className = "entry";
  appendTitleAndId(item, titleByVideoId[event.videoId] ?? "", event.videoId);
  item.append(
    createTextElement("entry-detail", translate(actionKey, translate(REASON_MESSAGE_KEYS[event.reason]))),
    createTextElement("entry-meta", formatDecisionTime(event.t)),
  );

  return item;
}

function renderRecentDecisions(eventLog: LogEvent[], trackStatisticsList: TrackStatistics[]) {
  const titleByVideoId = trackTitlesByVideoId(trackStatisticsList);
  const decisionEvents = recentDecisionEvents(eventLog, RECENT_DECISIONS_LIMIT);
  const fragment = document.createDocumentFragment();

  for (const event of decisionEvents) {
    fragment.append(createDecisionItem(event, titleByVideoId));
  }

  recentDecisionsList.replaceChildren(fragment);
  decisionsEmpty.hidden = decisionEvents.length > 0;
}

function formatPercentage(percentage: number): string {
  return String(Math.round(percentage * 10) / 10);
}

function totalBlocked(blocked: Partial<Record<DecisionReason, number>>): number {
  return DECISION_REASONS.reduce((total, reason) => total + (blocked[reason] ?? 0), 0);
}

function formatBlockedReasons(blocked: Partial<Record<DecisionReason, number>>): string {
  const reasonCounts = DECISION_REASONS.flatMap((reason) => {
    const count = blocked[reason] ?? 0;

    if (count === 0) {
      return [];
    }

    return [translate("trackStatisticsReasonCount", [translate(REASON_MESSAGE_KEYS[reason]), String(count)])];
  });

  return reasonCounts.length > 0 ? reasonCounts.join(", ") : translate("trackStatisticsNoBlocks");
}

function createDailyStatisticsLine(dailyStatistics: DailyTrackStatistics): HTMLSpanElement {
  return createTextElement(
    "entry-daily",
    translate("trackStatisticsDailyLine", [
      dailyStatistics.day,
      String(dailyStatistics.attempts),
      String(totalBlocked(dailyStatistics.blocked)),
      formatBlockedReasons(dailyStatistics.blocked),
      String(dailyStatistics.played),
      formatPercentage(dailyStatistics.maxWatchedPercentage),
      String(Math.round(dailyStatistics.listenedSeconds)),
    ]),
  );
}

function sortedDailyStatistics(dailyStatistics: DailyStatisticsByTrack, videoId: string): DailyTrackStatistics[] {
  return Object.values(dailyStatistics[videoId] ?? {}).sort((first, second) => first.day.localeCompare(second.day));
}

function createTrackStatisticsItem(trackStatistics: TrackStatistics, dailyRecords: DailyTrackStatistics[]): HTMLLIElement {
  const item = document.createElement("li");
  const counts = translate("trackStatisticsCounts", [
    String(trackStatistics.attempts),
    String(trackStatistics.blocked),
    String(trackStatistics.played),
  ]);
  const listening = translate("trackStatisticsListening", [
    formatPercentage(trackStatistics.maxWatchedPercentage),
    String(Math.round(trackStatistics.listenedSeconds)),
  ]);

  item.className = "entry";
  appendTitleAndId(item, trackStatistics.title, trackStatistics.videoId);
  item.append(
    createTextElement("entry-detail", counts),
    createTextElement("entry-detail", listening),
    createTextElement("entry-detail", translate("trackStatisticsDays", trackStatistics.days.join(", "))),
  );

  for (const dailyRecord of dailyRecords) {
    item.append(createDailyStatisticsLine(dailyRecord));
  }

  return item;
}

function renderTrackStatistics(dailyStatistics: DailyStatisticsByTrack, trackStatisticsList: TrackStatistics[]) {
  const fragment = document.createDocumentFragment();

  for (const trackStatistics of trackStatisticsList) {
    fragment.append(createTrackStatisticsItem(trackStatistics, sortedDailyStatistics(dailyStatistics, trackStatistics.videoId)));
  }

  trackStatisticsElement.replaceChildren(fragment);
  statisticsEmpty.hidden = trackStatisticsList.length > 0;
}

function renderCurrentTrack() {
  const track = currentTrack;

  if (!track) {
    trackTitle.textContent = translate("noTrackPlaying");
    banTrackButton.disabled = true;
    banChannelButton.disabled = true;
    renderBanStatus(undefined);

    return;
  }

  const now = Date.now();
  const trackBan = activeBanForTarget(bansByTarget, track.videoId, now);
  const channelBan = track.channelId === "" ? undefined : activeBanForTarget(bansByTarget, track.channelId, now);

  trackTitle.textContent = track.title || track.videoId;
  banTrackButton.disabled = trackBan !== undefined || channelBan !== undefined;
  banChannelButton.disabled = track.channelId === "" || channelBan !== undefined;
  renderBanStatus(trackBan ?? channelBan);
}

async function banCurrentTarget(scope: BanScope) {
  const track = currentTrack;
  const target = scope === "track" ? track?.videoId : track?.channelId;

  if (target === undefined || target === "") {
    return;
  }

  const now = Date.now();
  const ban = createBan({ scope, target, createdAt: now });

  bansByTarget = await requestBan(ban);
  renderCurrentTrack();
}

function renderFieldError(input: HTMLInputElement, error: HTMLElement, isValid: boolean) {
  error.hidden = isValid;
  input.setAttribute("aria-invalid", String(!isValid));
}

function applySettingsField<Field extends keyof Settings>(field: Field, value: Settings[Field]) {
  enqueueSettingsWrite(async () => {
    const currentSettings = settings;

    if (!currentSettings || currentSettings[field] === value) {
      return;
    }

    settings = await saveSettings({ ...currentSettings, [field]: value });
    await appendToEventLog(settingsEvent({ now: Date.now(), changed: settingsChange(field, value) }));
  });
}

function handleNumberFieldChange(field: NumberField) {
  const value = parseSettingsNumber(field.input.value, field.range);

  renderFieldError(field.input, field.error, value !== undefined);

  if (value === undefined) {
    return;
  }

  field.input.value = String(value);
  applySettingsField(field.setting, value);
}

function readDurationMs(field: DurationField): number | undefined {
  const amount = parseSettingsNumber(field.input.value, field.range);
  const unit = field.unitSelect.value;

  if (amount === undefined || !isDurationUnit(unit)) {
    return undefined;
  }

  return toMilliseconds({ amount, unit });
}

function handleDurationFieldChange(field: DurationField) {
  const milliseconds = readDurationMs(field);

  renderFieldError(field.input, field.error, milliseconds !== undefined);

  if (milliseconds === undefined) {
    return;
  }

  applySettingsField(field.setting, milliseconds);
}

function renderNumberField(field: NumberField, value: number) {
  field.input.value = String(value);
}

function renderDurationField(field: DurationField, milliseconds: number) {
  const duration = fromMilliseconds(milliseconds);

  field.input.value = String(duration.amount);
  field.unitSelect.value = duration.unit;
}

function renderSettings(currentSettings: Settings) {
  renderNumberField(thresholdField, currentSettings.thresholdPercentage);
  renderNumberField(windowCountField, currentSettings.windowCount);
  renderNumberField(attemptsField, currentSettings.maxSkipAttempts);
  renderDurationField(cooldownField, currentSettings.cooldownMs);
  renderDurationField(windowLengthField, currentSettings.windowMs);
  settingsFields.disabled = false;
}

async function loadDecisionViews() {
  const [eventLog, dailyStatistics] = await Promise.all([loadEventLog(), loadDailyStatistics()]);
  const trackStatisticsList = aggregateTrackStatistics(dailyStatistics);

  renderRecentDecisions(eventLog, trackStatisticsList);
  renderTrackStatistics(dailyStatistics, trackStatisticsList);
}

function disarmEraseButton(action: EraseAction) {
  const timer = disarmTimerByButton.get(action.button);

  if (timer !== undefined) {
    window.clearTimeout(timer);
    disarmTimerByButton.delete(action.button);
  }

  action.button.classList.remove("armed");
  action.button.textContent = translate(action.labelKey);
}

function armEraseButton(action: EraseAction) {
  for (const otherAction of eraseActions) {
    disarmEraseButton(otherAction);
  }

  disarmTimerByButton.set(
    action.button,
    window.setTimeout(() => disarmEraseButton(action), ERASE_CONFIRM_TIMEOUT_MS),
  );
  action.button.classList.add("armed");
  action.button.textContent = translate("eraseConfirmButton");
}

function isEraseArmed(action: EraseAction): boolean {
  return disarmTimerByButton.has(action.button);
}

async function eraseData(action: EraseAction) {
  await eraseStoredData(action.scope);

  if (action.scope === "history") {
    await appendToEventLog(historyClearedEvent({ now: Date.now() }));
  } else {
    bansByTarget = {};
    await requestSkipCountReset();
    renderCurrentTrack();
  }

  eraseStatus.textContent = translate(action.doneKey);
  eraseStatus.hidden = false;
  await loadDecisionViews();
}

function handleEraseClick(action: EraseAction) {
  if (isEraseArmed(action)) {
    disarmEraseButton(action);
    void eraseData(action);

    return;
  }

  armEraseButton(action);
}

document.documentElement.lang = chrome.i18n.getUILanguage();
translateDocument(document);

enabledToggle.addEventListener("change", () => {
  const isEnabled = enabledToggle.checked;

  enabledStatus.textContent = translate(isEnabled ? "statusEnabled" : "statusDisabled");
  applySettingsField("enabled", isEnabled);
});

banTrackButton.addEventListener("click", () => {
  void banCurrentTarget("track");
});

banChannelButton.addEventListener("click", () => {
  void banCurrentTarget("channel");
});

for (const action of eraseActions) {
  action.button.addEventListener("click", () => handleEraseClick(action));
}

for (const field of numberFields) {
  field.input.addEventListener("change", () => handleNumberFieldChange(field));
}

for (const field of durationFields) {
  field.input.addEventListener("change", () => handleDurationFieldChange(field));
  field.unitSelect.addEventListener("change", () => handleDurationFieldChange(field));
}

async function loadPopup() {
  const loadedSettings = await loadSettings();

  settings = loadedSettings;
  renderEnabledState(loadedSettings);
  renderSettings(loadedSettings);
  enabledToggle.disabled = false;
  bansByTarget = await requestBans();
  currentTrack = await loadCurrentTrack();
  renderCurrentTrack();
  await loadDecisionViews();
}

void loadPopup();
