import type { Settings } from "./shared/settings";
import { loadSettings, saveSettings } from "./shared/storage";

const enabledToggle = document.querySelector<HTMLInputElement>("#enabled");
const enabledStatus = document.querySelector<HTMLParagraphElement>("#status");

if (!enabledToggle || !enabledStatus) {
  throw new Error("Popup markup is missing expected elements");
}

let settings: Settings | undefined;

const renderEnabledState = (current: Settings) => {
  enabledToggle.checked = current.enabled;
  enabledStatus.textContent = current.enabled ? "Enabled" : "Disabled";
};

enabledToggle.addEventListener("change", async () => {
  if (!settings) {
    return;
  }

  settings = await saveSettings({ ...settings, enabled: enabledToggle.checked });
  renderEnabledState(settings);
});

loadSettings().then((loaded) => {
  settings = loaded;
  renderEnabledState(loaded);
  enabledToggle.disabled = false;
});
