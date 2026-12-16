import type { Settings } from "./shared/settings";
import { loadSettings, saveSettings } from "./shared/storage";

const checkbox = document.querySelector<HTMLInputElement>("#enabled");
const status = document.querySelector<HTMLParagraphElement>("#status");

if (!checkbox || !status) {
  throw new Error("Popup markup is missing expected elements");
}

let settings: Settings | undefined;

const render = (current: Settings) => {
  checkbox.checked = current.enabled;
  status.textContent = current.enabled ? "Enabled" : "Disabled";
};

checkbox.addEventListener("change", async () => {
  if (!settings) {
    return;
  }

  settings = await saveSettings({ ...settings, enabled: checkbox.checked });
  render(settings);
});

loadSettings().then((loaded) => {
  settings = loaded;
  render(loaded);
  checkbox.disabled = false;
});
