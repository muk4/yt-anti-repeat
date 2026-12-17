import { activeBanForTarget, type Ban, type BanScope, type BansByTarget, createBan } from "./core/bans";
import { fromMilliseconds, isDurationUnit, toMilliseconds } from "./core/duration";
import { settingsEvent } from "./core/eventLog";
import { type NumberRange, type NumberSetting, parseSettingsNumber, SETTINGS_LIMITS, type Settings, settingsChange } from "./core/settings";
import { requestBan, requestBans } from "./shared/bansMessages";
import type { CurrentTrack } from "./shared/currentTrack";
import { translate, translateDocument } from "./shared/i18n";
import { appendToEventLog, createWriteQueue, loadCurrentTrack, loadSettings, saveSettings } from "./shared/storage";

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

const queryRequired = <ElementType extends Element>(selector: string): ElementType => {
  const element = document.querySelector<ElementType>(selector);

  if (!element) {
    throw new Error(`Popup markup is missing ${selector}`);
  }

  return element;
};

const enabledToggle = queryRequired<HTMLInputElement>("#enabled-toggle");
const enabledStatus = queryRequired<HTMLParagraphElement>("#enabled-status");
const settingsFields = queryRequired<HTMLFieldSetElement>("#settings-fields");
const trackTitle = queryRequired<HTMLParagraphElement>("#current-track-title");
const banTrackButton = queryRequired<HTMLButtonElement>("#ban-track-button");
const banChannelButton = queryRequired<HTMLButtonElement>("#ban-channel-button");
const banStatus = queryRequired<HTMLParagraphElement>("#ban-status");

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

let settings: Settings | undefined;
let bansByTarget: BansByTarget = {};
let currentTrack: CurrentTrack | undefined;

const renderEnabledState = (currentSettings: Settings) => {
  enabledToggle.checked = currentSettings.enabled;
  enabledStatus.textContent = translate(currentSettings.enabled ? "statusEnabled" : "statusDisabled");
};

const formatExpiryDate = (expiresAt: number): string => new Date(expiresAt).toLocaleDateString(chrome.i18n.getUILanguage(), { dateStyle: "medium" });

const renderBanStatus = (blockingBan: Ban | undefined) => {
  banStatus.hidden = blockingBan === undefined;

  if (blockingBan !== undefined) {
    banStatus.textContent = translate("bannedUntil", formatExpiryDate(blockingBan.expiresAt));
  }
};

const renderCurrentTrack = () => {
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
};

const banCurrentTarget = async (scope: BanScope) => {
  const track = currentTrack;
  const target = scope === "track" ? track?.videoId : track?.channelId;

  if (target === undefined || target === "") {
    return;
  }

  const now = Date.now();
  const ban = createBan({ scope, target, createdAt: now });

  bansByTarget = await requestBan(ban);
  renderCurrentTrack();
};

const renderFieldError = (input: HTMLInputElement, error: HTMLElement, isValid: boolean) => {
  error.hidden = isValid;
  input.setAttribute("aria-invalid", String(!isValid));
};

const applySettingsField = <Field extends keyof Settings>(field: Field, value: Settings[Field]) => {
  enqueueSettingsWrite(async () => {
    const currentSettings = settings;

    if (!currentSettings || currentSettings[field] === value) {
      return;
    }

    settings = await saveSettings({ ...currentSettings, [field]: value });
    await appendToEventLog(settingsEvent({ now: Date.now(), changed: settingsChange(field, value) }));
  });
};

const handleNumberFieldChange = (field: NumberField) => {
  const value = parseSettingsNumber(field.input.value, field.range);

  renderFieldError(field.input, field.error, value !== undefined);

  if (value === undefined) {
    return;
  }

  field.input.value = String(value);
  applySettingsField(field.setting, value);
};

const readDurationMs = (field: DurationField): number | undefined => {
  const amount = parseSettingsNumber(field.input.value, field.range);
  const unit = field.unitSelect.value;

  if (amount === undefined || !isDurationUnit(unit)) {
    return undefined;
  }

  return toMilliseconds({ amount, unit });
};

const handleDurationFieldChange = (field: DurationField) => {
  const milliseconds = readDurationMs(field);

  renderFieldError(field.input, field.error, milliseconds !== undefined);

  if (milliseconds === undefined) {
    return;
  }

  applySettingsField(field.setting, milliseconds);
};

const renderNumberField = (field: NumberField, value: number) => {
  field.input.value = String(value);
};

const renderDurationField = (field: DurationField, milliseconds: number) => {
  const duration = fromMilliseconds(milliseconds);

  field.input.value = String(duration.amount);
  field.unitSelect.value = duration.unit;
};

const renderSettings = (currentSettings: Settings) => {
  renderNumberField(thresholdField, currentSettings.thresholdPercentage);
  renderNumberField(windowCountField, currentSettings.windowCount);
  renderNumberField(attemptsField, currentSettings.maxSkipAttempts);
  renderDurationField(cooldownField, currentSettings.cooldownMs);
  renderDurationField(windowLengthField, currentSettings.windowMs);
  settingsFields.disabled = false;
};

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

for (const field of numberFields) {
  field.input.addEventListener("change", () => handleNumberFieldChange(field));
}

for (const field of durationFields) {
  field.input.addEventListener("change", () => handleDurationFieldChange(field));
  field.unitSelect.addEventListener("change", () => handleDurationFieldChange(field));
}

const loadPopup = async () => {
  const loadedSettings = await loadSettings();

  settings = loadedSettings;
  renderEnabledState(loadedSettings);
  renderSettings(loadedSettings);
  enabledToggle.disabled = false;
  bansByTarget = await requestBans();
  currentTrack = await loadCurrentTrack();
  renderCurrentTrack();
};

void loadPopup();
