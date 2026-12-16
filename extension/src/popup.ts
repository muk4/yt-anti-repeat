import { translate } from "./shared/messages";
import type { Settings } from "./shared/settings";
import { loadSettings, saveSettings } from "./shared/storage";

const enabledToggle = document.querySelector<HTMLInputElement>("#enabled-toggle");
const enabledLabel = document.querySelector<HTMLSpanElement>("#enabled-label");
const enabledStatus = document.querySelector<HTMLParagraphElement>("#enabled-status");

if (!enabledToggle || !enabledLabel || !enabledStatus) {
  throw new Error("Popup markup is missing expected elements");
}

document.title = translate("extensionName");
document.documentElement.lang = chrome.i18n.getUILanguage();
enabledLabel.textContent = translate("enabledToggleLabel");
enabledStatus.textContent = translate("statusLoading");

let settings: Settings | undefined;

const renderEnabledState = (currentSettings: Settings) => {
  enabledToggle.checked = currentSettings.enabled;
  enabledStatus.textContent = translate(currentSettings.enabled ? "statusEnabled" : "statusDisabled");
};

enabledToggle.addEventListener("change", async () => {
  if (!settings) {
    return;
  }

  settings = await saveSettings({ ...settings, enabled: enabledToggle.checked });
  renderEnabledState(settings);
});

loadSettings().then((loadedSettings) => {
  settings = loadedSettings;
  renderEnabledState(loadedSettings);
  enabledToggle.disabled = false;
});
