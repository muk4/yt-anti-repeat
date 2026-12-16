import type { Settings } from "./shared/settings";
import { loadSettings, saveSettings } from "./shared/storage";

const enabledToggle = document.querySelector<HTMLInputElement>("#enabled-toggle");
const enabledStatus = document.querySelector<HTMLParagraphElement>("#enabled-status");

if (!enabledToggle || !enabledStatus) {
  throw new Error("Popup markup is missing expected elements");
}

let settings: Settings | undefined;

const renderEnabledState = (currentSettings: Settings) => {
  enabledToggle.checked = currentSettings.enabled;
  enabledStatus.textContent = currentSettings.enabled ? "Enabled" : "Disabled";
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
