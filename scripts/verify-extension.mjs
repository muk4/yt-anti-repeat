import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const distDir = fileURLToPath(new URL("../extension/dist/", import.meta.url));
const artifactsDir = fileURLToPath(new URL("../.artifacts/verify/", import.meta.url));
const braveCandidates = [
  process.env.BRAVE_PATH,
  "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
  "C:\\Program Files (x86)\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
  `${process.env.LOCALAPPDATA}\\BraveSoftware\\Brave-Browser\\Application\\brave.exe`,
].filter((candidate) => candidate && existsSync(candidate));

assert.ok(braveCandidates.length > 0, "Brave not found; set BRAVE_PATH");
assert.ok(existsSync(join(distDir, "manifest.json")), "Run `npm run build` first");

const manifest = JSON.parse(await readFile(join(distDir, "manifest.json"), "utf8"));
assert.equal(manifest.content_scripts, undefined, "Extension must not inject content scripts yet");

const profileDir = await mkdtemp(join(tmpdir(), "yt-anti-repeat-verify-"));
await mkdir(artifactsDir, { recursive: true });
const errors = [];
let activeBrowserContext;

const launchBrave = () =>
  chromium.launchPersistentContext(profileDir, {
    executablePath: braveCandidates[0],
    headless: true,
    ignoreDefaultArgs: ["--disable-extensions"],
    args: [`--disable-extensions-except=${distDir}`, `--load-extension=${distDir}`, "--no-first-run", "--no-default-browser-check"],
  });

const readExtensionId = async (browserContext) => {
  const worker = browserContext.serviceWorkers()[0] ?? (await browserContext.waitForEvent("serviceworker", { timeout: 20000 }));

  worker.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(`worker: ${message.text()}`);
    }
  });

  return new URL(worker.url()).host;
};

const openPopup = async (browserContext, extensionId) => {
  const page = await browserContext.newPage();
  await page.setViewportSize({ width: 320, height: 140 });
  page.on("pageerror", (error) => errors.push(`popup: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(`popup console: ${message.text()}`);
    }
  });

  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.waitForFunction(() => document.querySelector("#enabled-status")?.textContent !== "Loading…");

  return page;
};

const captureScreenshot = async (page, fileName) => {
  await page.screenshot({ path: join(artifactsDir, fileName) });
  console.log(`screenshot ${fileName}`);
};

try {
  activeBrowserContext = await launchBrave();
  const extensionId = await readExtensionId(activeBrowserContext);
  console.log(`loaded extension ${extensionId}`);

  let page = await openPopup(activeBrowserContext, extensionId);
  assert.equal(await page.locator("#enabled-status").textContent(), "Enabled");
  assert.equal(await page.locator("#enabled-toggle").isChecked(), true);
  assert.equal(await page.locator("#enabled-toggle").isDisabled(), false);

  const initialSettings = await page.evaluate(() => chrome.storage.local.get("settings"));
  assert.deepEqual(initialSettings.settings, {
    enabled: true,
    thresholdPercentage: 80,
    cooldownMs: 48 * 60 * 60 * 1000,
    windowCount: 1,
    windowMs: 14 * 24 * 60 * 60 * 1000,
    maxSkipAttempts: 3,
  });
  await captureScreenshot(page, "popup-enabled.png");
  console.log("settings seeded with spec defaults");

  await page.locator("#enabled-toggle").click();
  await page.waitForFunction(async () => {
    const storedData = await chrome.storage.local.get("settings");
    return storedData.settings?.enabled === false;
  });
  assert.equal(await page.locator("#enabled-status").textContent(), "Disabled");
  await captureScreenshot(page, "popup-disabled.png");
  console.log("toggle persisted to storage");

  await activeBrowserContext.close();
  activeBrowserContext = undefined;

  activeBrowserContext = await launchBrave();
  const restartedExtensionId = await readExtensionId(activeBrowserContext);
  assert.equal(restartedExtensionId, extensionId);

  page = await openPopup(activeBrowserContext, extensionId);
  assert.equal(await page.locator("#enabled-toggle").isChecked(), false);
  assert.equal(await page.locator("#enabled-status").textContent(), "Disabled");
  await captureScreenshot(page, "popup-after-restart.png");
  console.log("settings survived browser restart");

  assert.deepEqual(errors, [], `Runtime errors:\n${errors.join("\n")}`);
  console.log("verify OK");
} finally {
  if (activeBrowserContext) {
    await activeBrowserContext.close().catch(() => {});
  }
  await rm(profileDir, { recursive: true, force: true });
}
