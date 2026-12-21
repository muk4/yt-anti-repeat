import { activeBanForTarget, type Ban, type BanScope, type BansByTarget, createBan } from "./core/bans";
import { DECISION_REASONS, type DecisionReason } from "./core/decision";
import { fromMilliseconds, isDurationUnit, toMilliseconds } from "./core/duration";
import type { EraseScope } from "./core/erase";
import { type DecisionLogEvent, historyClearedEvent, type LogEvent, recentDecisionEvents, settingsEvent } from "./core/eventLog";
import {
  createMessageFormatter,
  formatClockTime,
  formatDayDate,
  formatDayLabel,
  formatDayList,
  formatDuration,
  formatExpiryDate,
  formatListened,
  formatPercentage,
  formatThreshold,
  formatWindowLimit,
  joinLocalized,
  resolveLocale,
} from "./core/formatting";
import { type NumberRange, type NumberSetting, parseSettingsNumber, SETTINGS_LIMITS, type Settings, settingsChange } from "./core/settings";
import {
  aggregateTrackStatistics,
  type DailyStatisticsByTrack,
  type DailyTrackStatistics,
  dayFromTimestamp,
  type TrackStatistics,
} from "./core/statistics";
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

type TabName = "now" | "rules" | "history" | "data";
type HistoryView = "decisions" | "stats";
type IconName = "play" | "skip" | "chevron";

type TabControl<Name extends string> = {
  name: Name;
  button: HTMLButtonElement;
  panel: HTMLElement;
};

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
  label: HTMLElement;
  hint: HTMLElement;
  labelKey: MessageKey;
  doneKey: MessageKey;
};

type StatisticsMetric = {
  labelKey: MessageKey;
  value: string;
};

function queryRequired<ElementType extends Element>(selector: string): ElementType {
  const element = document.querySelector<ElementType>(selector);

  if (!element) {
    throw new Error(`Popup markup is missing ${selector}`);
  }

  return element;
}

function createElementWithClass<ElementType extends keyof HTMLElementTagNameMap>(
  tagName: ElementType,
  className: string,
  text?: string,
): HTMLElementTagNameMap[ElementType] {
  const element = document.createElement(tagName);

  element.className = className;

  if (text !== undefined) {
    element.textContent = text;
  }

  return element;
}

function createIcon(name: IconName): SVGSVGElement {
  const iconElement = document.createElementNS(VECTOR_GRAPHICS_NAMESPACE, "svg");
  const useElement = document.createElementNS(VECTOR_GRAPHICS_NAMESPACE, "use");

  iconElement.setAttribute("class", "ic");
  iconElement.setAttribute("aria-hidden", "true");
  useElement.setAttribute("href", `#i-${name}`);
  iconElement.append(useElement);

  return iconElement;
}

const RECENT_DECISIONS_LIMIT = 20;
const ERASE_CONFIRM_TIMEOUT_MS = 5000;
const VECTOR_GRAPHICS_NAMESPACE = "http://www.w3.org/2000/svg";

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

const localeSettings = resolveLocale(translate("languageCode"));
const activeLocale = localeSettings.locale;
const formatMessage = createMessageFormatter(activeLocale, translate);

const enabledToggle = queryRequired<HTMLInputElement>("#enabled-toggle");
const enabledStatus = queryRequired<HTMLSpanElement>("#enabled-status");
const switchText = queryRequired<HTMLSpanElement>("#switch-text");
const tabBody = queryRequired<HTMLDivElement>("#tab-body");
const currentTrackTitle = queryRequired<HTMLParagraphElement>("#current-track-title");
const noTrackHint = queryRequired<HTMLParagraphElement>("#no-track-hint");
const banTrackButton = queryRequired<HTMLButtonElement>("#ban-track-button");
const banChannelButton = queryRequired<HTMLButtonElement>("#ban-channel-button");
const banStatus = queryRequired<HTMLParagraphElement>("#ban-status");
const banStatusText = queryRequired<HTMLSpanElement>("#ban-status-text");
const editRulesButton = queryRequired<HTMLButtonElement>("#edit-rules-button");
const factThreshold = queryRequired<HTMLElement>("#fact-threshold");
const factCooldown = queryRequired<HTMLElement>("#fact-cooldown");
const factWindow = queryRequired<HTMLElement>("#fact-window");
const factAttempts = queryRequired<HTMLElement>("#fact-attempts");
const recentDecisionsList = queryRequired<HTMLOListElement>("#recent-decisions");
const decisionsEmpty = queryRequired<HTMLDivElement>("#decisions-empty");
const trackStatisticsElement = queryRequired<HTMLUListElement>("#track-statistics");
const statisticsEmpty = queryRequired<HTMLDivElement>("#stats-empty");
const eraseHistoryButton = queryRequired<HTMLButtonElement>("#erase-history-button");
const eraseAllButton = queryRequired<HTMLButtonElement>("#erase-all-button");
const eraseHistoryHint = queryRequired<HTMLParagraphElement>("#erase-history-hint");
const eraseAllHint = queryRequired<HTMLParagraphElement>("#erase-all-hint");
const eraseStatus = queryRequired<HTMLParagraphElement>("#erase-status");
const eraseStatusText = queryRequired<HTMLSpanElement>("#erase-status-text");

const tabControls: TabControl<TabName>[] = [
  { name: "now", button: queryRequired<HTMLButtonElement>("#tab-now"), panel: queryRequired<HTMLElement>("#panel-now") },
  { name: "rules", button: queryRequired<HTMLButtonElement>("#tab-rules"), panel: queryRequired<HTMLElement>("#panel-rules") },
  { name: "history", button: queryRequired<HTMLButtonElement>("#tab-history"), panel: queryRequired<HTMLElement>("#panel-history") },
  { name: "data", button: queryRequired<HTMLButtonElement>("#tab-data"), panel: queryRequired<HTMLElement>("#panel-data") },
];

const historyControls: TabControl<HistoryView>[] = [
  {
    name: "decisions",
    button: queryRequired<HTMLButtonElement>("#history-tab-decisions"),
    panel: queryRequired<HTMLElement>("#history-panel-decisions"),
  },
  {
    name: "stats",
    button: queryRequired<HTMLButtonElement>("#history-tab-stats"),
    panel: queryRequired<HTMLElement>("#history-panel-stats"),
  },
];

const thresholdField: NumberField = {
  setting: "thresholdPercentage",
  input: queryRequired<HTMLInputElement>("#threshold-input"),
  error: queryRequired<HTMLElement>("#threshold-error"),
  range: SETTINGS_LIMITS.thresholdPercentage,
};

const windowCountField: NumberField = {
  setting: "windowCount",
  input: queryRequired<HTMLInputElement>("#window-count-input"),
  error: queryRequired<HTMLElement>("#window-count-error"),
  range: SETTINGS_LIMITS.windowCount,
};

const attemptsField: NumberField = {
  setting: "maxSkipAttempts",
  input: queryRequired<HTMLInputElement>("#attempts-input"),
  error: queryRequired<HTMLElement>("#attempts-error"),
  range: SETTINGS_LIMITS.maxSkipAttempts,
};

const cooldownField: DurationField = {
  setting: "cooldownMs",
  input: queryRequired<HTMLInputElement>("#cooldown-input"),
  unitSelect: queryRequired<HTMLSelectElement>("#cooldown-unit"),
  error: queryRequired<HTMLElement>("#cooldown-error"),
  range: SETTINGS_LIMITS.cooldownMs,
};

const windowLengthField: DurationField = {
  setting: "windowMs",
  input: queryRequired<HTMLInputElement>("#window-length-input"),
  unitSelect: queryRequired<HTMLSelectElement>("#window-length-unit"),
  error: queryRequired<HTMLElement>("#window-length-error"),
  range: SETTINGS_LIMITS.windowMs,
};

const numberFields: NumberField[] = [thresholdField, windowCountField, attemptsField];
const durationFields: DurationField[] = [cooldownField, windowLengthField];
const settingsFieldsets: HTMLFieldSetElement[] = [
  queryRequired<HTMLFieldSetElement>("#repeat-fields"),
  queryRequired<HTMLFieldSetElement>("#skip-fields"),
];
const eraseActions: EraseAction[] = [
  {
    scope: "history",
    button: eraseHistoryButton,
    label: queryRequired<HTMLElement>("#erase-history-button [data-erase-text]"),
    hint: eraseHistoryHint,
    labelKey: "eraseHistory",
    doneKey: "eraseHistoryDone",
  },
  {
    scope: "all",
    button: eraseAllButton,
    label: queryRequired<HTMLElement>("#erase-all-button [data-erase-text]"),
    hint: eraseAllHint,
    labelKey: "eraseAll",
    doneKey: "eraseAllDone",
  },
];

const enqueueSettingsWrite = createWriteQueue();

let settings: Settings | undefined;
let bansByTarget: BansByTarget = {};
let currentTrack: CurrentTrack | undefined;
let armedEraseAction: EraseAction | undefined;
let eraseDisarmTimer: number | undefined;

function renderEnabledState(isEnabled: boolean) {
  enabledStatus.textContent = translate(isEnabled ? "statusActive" : "statusPaused");
  switchText.textContent = translate(isEnabled ? "switchOn" : "switchOff");
  document.body.classList.toggle("is-paused", !isEnabled);
}

function renderFacts(currentSettings: Settings) {
  factThreshold.textContent = formatThreshold(currentSettings.thresholdPercentage, formatMessage);
  factCooldown.textContent = currentSettings.cooldownMs === 0 ? translate("valueOff") : formatDuration(currentSettings.cooldownMs, formatMessage);
  factWindow.textContent = formatWindowLimit(currentSettings.windowCount, currentSettings.windowMs, formatMessage);
  factAttempts.textContent = String(currentSettings.maxSkipAttempts);
}

function renderBanStatus(blockingBan: Ban | undefined) {
  banStatus.hidden = blockingBan === undefined;

  if (blockingBan === undefined) {
    banStatusText.textContent = "";

    return;
  }

  banStatusText.textContent = formatMessage("blockedUntil", { date: formatExpiryDate(blockingBan.expiresAt, activeLocale) });
}

function renderCurrentTrack() {
  const track = currentTrack;

  if (!track) {
    currentTrackTitle.textContent = translate("noTrack");
    noTrackHint.hidden = false;
    banTrackButton.disabled = true;
    banChannelButton.disabled = true;
    renderBanStatus(undefined);

    return;
  }

  const now = Date.now();
  const trackBan = activeBanForTarget(bansByTarget, track.videoId, now);
  const channelBan = track.channelId === "" ? undefined : activeBanForTarget(bansByTarget, track.channelId, now);

  currentTrackTitle.textContent = track.title || track.videoId;
  noTrackHint.hidden = true;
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

    const savedSettings = await saveSettings({ ...currentSettings, [field]: value });

    settings = savedSettings;
    renderFacts(savedSettings);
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
  for (const field of numberFields) {
    renderNumberField(field, currentSettings[field.setting]);
    renderFieldError(field.input, field.error, true);
  }

  for (const field of durationFields) {
    renderDurationField(field, currentSettings[field.setting]);
    renderFieldError(field.input, field.error, true);
  }
}

function trackTitlesByVideoId(trackStatisticsList: TrackStatistics[]): Record<string, string> {
  const titleByVideoId: Record<string, string> = {};

  for (const trackStatistics of trackStatisticsList) {
    titleByVideoId[trackStatistics.videoId] = trackStatistics.title;
  }

  return titleByVideoId;
}

function createDayHeading(label: string): HTMLLIElement {
  const heading = document.createElement("li");

  heading.className = "pa-day";
  heading.textContent = label;

  return heading;
}

function createTitleAndId(title: string, videoId: string, titleClassName: string, idClassName: string): DocumentFragment {
  const fragment = document.createDocumentFragment();

  fragment.append(createElementWithClass("div", titleClassName, title || videoId));

  if (title !== "") {
    fragment.append(createElementWithClass("div", idClassName, videoId));
  }

  return fragment;
}

function createDecisionRow(event: DecisionLogEvent, titleByVideoId: Record<string, string>): HTMLLIElement {
  const title = titleByVideoId[event.videoId] ?? "";
  const isPlay = event.action === "play";
  const row = document.createElement("li");
  const main = createElementWithClass("div", "pa-dec-main");
  const side = createElementWithClass("div", "pa-dec-side");
  const action = createElementWithClass("div", `pa-dec-action ${isPlay ? "is-play" : "is-skip"}`);
  const actionText = createElementWithClass("span", "", translate(isPlay ? "decisionPlayed" : "decisionSkipped"));

  row.className = "pa-dec";
  main.append(createTitleAndId(title, event.videoId, "pa-dec-title", "pa-dec-id"));
  action.append(createIcon(isPlay ? "play" : "skip"), actionText);
  side.append(
    action,
    createElementWithClass("div", "pa-dec-reason", translate(REASON_MESSAGE_KEYS[event.reason])),
    createElementWithClass("div", "pa-dec-time", formatClockTime(event.t, activeLocale)),
  );
  row.append(main, side);

  return row;
}

function renderRecentDecisions(eventLog: LogEvent[], trackStatisticsList: TrackStatistics[]) {
  const titleByVideoId = trackTitlesByVideoId(trackStatisticsList);
  const decisionEvents = recentDecisionEvents(eventLog, RECENT_DECISIONS_LIMIT);
  const fragment = document.createDocumentFragment();
  const now = Date.now();
  let currentDayKey: string | undefined;

  for (const event of decisionEvents) {
    const eventDayKey = dayFromTimestamp(event.t);

    if (eventDayKey !== currentDayKey) {
      fragment.append(createDayHeading(formatDayLabel(event.t, now, activeLocale, formatMessage)));
      currentDayKey = eventDayKey;
    }

    fragment.append(createDecisionRow(event, titleByVideoId));
  }

  recentDecisionsList.replaceChildren(fragment);
  decisionsEmpty.hidden = decisionEvents.length > 0;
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

    return [formatMessage("reasonCount", { reason: translate(REASON_MESSAGE_KEYS[reason]), count })];
  });

  return joinLocalized(reasonCounts, formatMessage);
}

function formatDailyBlocked(blocked: Partial<Record<DecisionReason, number>>): string {
  const blockedTotal = totalBlocked(blocked);
  const skippedLabel = translate("statSkipped");

  if (blockedTotal === 0) {
    return formatMessage("dailySkippedNone", { label: skippedLabel, value: translate("dailyNone") });
  }

  return formatMessage("dailySkippedReasons", { label: skippedLabel, total: blockedTotal, reasons: formatBlockedReasons(blocked) });
}

function statisticsMetrics(trackStatistics: TrackStatistics): StatisticsMetric[] {
  return [
    { labelKey: "statAttempts", value: String(trackStatistics.attempts) },
    { labelKey: "statSkipped", value: String(trackStatistics.blocked) },
    { labelKey: "statPlayed", value: String(trackStatistics.played) },
    { labelKey: "statHeard", value: formatPercentage(trackStatistics.maxWatchedPercentage, activeLocale, formatMessage) },
    { labelKey: "statListened", value: formatListened(trackStatistics.listenedSeconds, formatMessage) },
  ];
}

function createMetric(metric: StatisticsMetric): HTMLSpanElement {
  const element = createElementWithClass("span", "pa-metric");

  element.append(createElementWithClass("span", "", translate(metric.labelKey)), createElementWithClass("b", "", metric.value));

  return element;
}

function formatDailyCounts(attempts: number, played: number): string {
  return formatMessage("dailyCounts", { attempts, plays: played });
}

function formatDailyDetails(record: DailyTrackStatistics): string {
  const blockedText = formatDailyBlocked(record.blocked);
  const heardText = formatMessage("statHeardValue", {
    label: translate("statHeard"),
    value: formatPercentage(record.maxWatchedPercentage, activeLocale, formatMessage),
  });
  const listenedText = formatMessage("statListenedValue", {
    label: translate("statListened"),
    value: formatListened(record.listenedSeconds, formatMessage),
  });

  return formatMessage("dailyDetails", { blocked: blockedText, heard: heardText, listened: listenedText });
}

function createDailyRow(record: DailyTrackStatistics): HTMLDivElement {
  const row = createElementWithClass("div", "pa-dayrow");
  const top = createElementWithClass("div", "pa-dayrow-top");

  top.append(
    createElementWithClass("span", "pa-dayrow-date", formatDayDate(record.day, activeLocale)),
    createElementWithClass("span", "pa-dayrow-counts", formatDailyCounts(record.attempts, record.played)),
  );
  row.append(top, createElementWithClass("div", "pa-dayrow-sub", formatDailyDetails(record)));

  return row;
}

function sortedDailyStatistics(dailyStatistics: DailyStatisticsByTrack, videoId: string): DailyTrackStatistics[] {
  return Object.values(dailyStatistics[videoId] ?? {}).sort((first, second) => first.day.localeCompare(second.day));
}

function createTrackStatisticsItem(trackStatistics: TrackStatistics, dailyRecords: DailyTrackStatistics[], isOpen: boolean): HTMLLIElement {
  const item = document.createElement("li");
  const details = createElementWithClass("details", "pa-stat");
  const summary = document.createElement("summary");
  const head = createElementWithClass("span", "pa-stat-head");
  const chevron = createIcon("chevron");
  const metrics = createElementWithClass("span", "pa-stat-metrics");
  const days = createElementWithClass(
    "span",
    "pa-stat-days",
    formatMessage("statDaysLine", {
      label: translate("statDays"),
      days: formatDayList(trackStatistics.days, activeLocale, formatMessage),
    }),
  );
  const daily = createElementWithClass("div", "pa-daily");

  details.open = isOpen;
  head.append(createTitleAndId(trackStatistics.title, trackStatistics.videoId, "pa-stat-title", "pa-stat-id"));
  chevron.classList.add("pa-stat-chev");

  for (const metric of statisticsMetrics(trackStatistics)) {
    metrics.append(createMetric(metric));
  }

  for (const record of dailyRecords) {
    daily.append(createDailyRow(record));
  }

  summary.append(head, chevron, metrics, days);
  details.append(summary, daily);
  item.append(details);

  return item;
}

function renderTrackStatistics(dailyStatistics: DailyStatisticsByTrack, trackStatisticsList: TrackStatistics[]) {
  const fragment = document.createDocumentFragment();

  trackStatisticsList.forEach((trackStatistics, index) => {
    const dailyRecords = sortedDailyStatistics(dailyStatistics, trackStatistics.videoId);

    fragment.append(createTrackStatisticsItem(trackStatistics, dailyRecords, index === 0));
  });

  trackStatisticsElement.replaceChildren(fragment);
  statisticsEmpty.hidden = trackStatisticsList.length > 0;
}

function renderDecisionViews(eventLog: LogEvent[], dailyStatistics: DailyStatisticsByTrack) {
  const trackStatisticsList = aggregateTrackStatistics(dailyStatistics);

  renderRecentDecisions(eventLog, trackStatisticsList);
  renderTrackStatistics(dailyStatistics, trackStatisticsList);
}

async function loadDecisionViews() {
  const [eventLog, dailyStatistics] = await Promise.all([loadEventLog(), loadDailyStatistics()]);

  renderDecisionViews(eventLog, dailyStatistics);
}

function renderEraseAction(action: EraseAction) {
  const isArmed = armedEraseAction === action;

  action.button.classList.toggle("is-armed", isArmed);
  action.label.textContent = translate(isArmed ? "eraseConfirm" : action.labelKey);
  action.hint.hidden = !isArmed;
}

function renderEraseActions() {
  for (const action of eraseActions) {
    renderEraseAction(action);
  }
}

function clearEraseTimer() {
  if (eraseDisarmTimer !== undefined) {
    window.clearTimeout(eraseDisarmTimer);
    eraseDisarmTimer = undefined;
  }
}

function disarmErase() {
  clearEraseTimer();
  armedEraseAction = undefined;
  renderEraseActions();
}

function armErase(action: EraseAction) {
  disarmErase();
  armedEraseAction = action;
  eraseDisarmTimer = window.setTimeout(disarmErase, ERASE_CONFIRM_TIMEOUT_MS);
  renderEraseActions();
}

function showEraseDone(doneKey: MessageKey) {
  eraseStatusText.textContent = translate(doneKey);
  eraseStatus.hidden = false;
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

  showEraseDone(action.doneKey);
  await loadDecisionViews();
}

function handleEraseClick(action: EraseAction) {
  if (armedEraseAction === action) {
    disarmErase();
    void eraseData(action);

    return;
  }

  armErase(action);
}

function activateTabControl<Name extends string>(controls: TabControl<Name>[], name: Name, shouldFocus: boolean) {
  for (const control of controls) {
    const isActive = control.name === name;

    control.button.setAttribute("aria-selected", String(isActive));
    control.button.tabIndex = isActive ? 0 : -1;
    control.panel.hidden = !isActive;

    if (isActive && shouldFocus) {
      control.button.focus();
    }
  }

  tabBody.scrollTop = 0;
}

function activateMainTab(name: TabName, shouldFocus: boolean) {
  activateTabControl(tabControls, name, shouldFocus);
}

function activateHistoryView(name: HistoryView, shouldFocus: boolean) {
  activateTabControl(historyControls, name, shouldFocus);
}

function getTabStep(key: string): number | undefined {
  if (key === "ArrowRight") {
    return 1;
  }

  if (key === "ArrowLeft") {
    return -1;
  }

  return undefined;
}

function handleTabKeydown<Name extends string>(
  event: KeyboardEvent,
  controls: TabControl<Name>[],
  currentName: Name,
  activate: (name: Name, shouldFocus: boolean) => void,
) {
  const step = getTabStep(event.key);

  if (step === undefined) {
    return;
  }

  const currentIndex = controls.findIndex((control) => control.name === currentName);
  const nextControl = controls[(currentIndex + step + controls.length) % controls.length];

  if (nextControl === undefined) {
    return;
  }

  event.preventDefault();
  activate(nextControl.name, true);
}

function bindTabList<Name extends string>(controls: TabControl<Name>[], activate: (name: Name, shouldFocus: boolean) => void) {
  for (const control of controls) {
    control.button.addEventListener("click", () => activate(control.name, false));
    control.button.addEventListener("keydown", (event) => handleTabKeydown(event, controls, control.name, activate));
  }
}

function enableControls() {
  enabledToggle.disabled = false;
  editRulesButton.disabled = false;

  for (const control of tabControls) {
    control.button.disabled = false;
  }

  for (const control of historyControls) {
    control.button.disabled = false;
  }

  for (const fieldset of settingsFieldsets) {
    fieldset.disabled = false;
  }

  for (const action of eraseActions) {
    action.button.disabled = false;
  }
}

async function loadPopup() {
  const [loadedSettings, loadedBans, loadedTrack, eventLog, dailyStatistics] = await Promise.all([
    loadSettings(),
    requestBans(),
    loadCurrentTrack(),
    loadEventLog(),
    loadDailyStatistics(),
  ]);

  settings = loadedSettings;
  bansByTarget = loadedBans;
  currentTrack = loadedTrack;
  enabledToggle.checked = loadedSettings.enabled;
  renderEnabledState(loadedSettings.enabled);
  renderSettings(loadedSettings);
  renderFacts(loadedSettings);
  renderCurrentTrack();
  renderDecisionViews(eventLog, dailyStatistics);
  enableControls();
}

document.documentElement.lang = localeSettings.language;
translateDocument(document);

enabledToggle.addEventListener("change", () => {
  const isEnabled = enabledToggle.checked;

  renderEnabledState(isEnabled);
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

bindTabList(tabControls, activateMainTab);
bindTabList(historyControls, activateHistoryView);

editRulesButton.addEventListener("click", () => {
  activateMainTab("rules", true);
});

void loadPopup();
