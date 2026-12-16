import { translate, translateDocument } from "./shared/messages";
import type { Settings } from "./shared/settings";
import { loadSettings, saveSettings } from "./shared/storage";

const enabledToggle = document.querySelector<HTMLInputElement>("#enabled-toggle");
const enabledStatus = document.querySelector<HTMLParagraphElement>("#enabled-status");

if (!enabledToggle || !enabledStatus) {
  throw new Error("Popup markup is missing expected elements");
}

document.documentElement.lang = chrome.i18n.getUILanguage();
translateDocument(document);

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
