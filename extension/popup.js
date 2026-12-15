const SETTINGS_KEY = "enabled";

const checkbox = document.getElementById("enabled");
const status = document.getElementById("status");

const render = (enabled) => {
  checkbox.checked = enabled;
  status.textContent = enabled ? "Active on YouTube" : "Paused";
};

checkbox.addEventListener("change", async () => {
  await chrome.storage.sync.set({ [SETTINGS_KEY]: checkbox.checked });
  render(checkbox.checked);
});

chrome.storage.sync.get(SETTINGS_KEY).then((stored) => {
  render(stored[SETTINGS_KEY] !== false);
});
