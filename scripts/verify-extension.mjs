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
let context;

const launch = () =>
  chromium.launchPersistentContext(profileDir, {
    executablePath: braveCandidates[0],
    headless: true,
    ignoreDefaultArgs: ["--disable-extensions"],
    args: [`--disable-extensions-except=${distDir}`, `--load-extension=${distDir}`, "--no-first-run", "--no-default-browser-check"],
  });

const extensionId = async (browser) => {
  const worker = browser.serviceWorkers()[0] ?? (await browser.waitForEvent("serviceworker", { timeout: 20000 }));

  worker.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(`worker: ${message.text()}`);
    }
  });

  return new URL(worker.url()).host;
};

const openPopup = async (browser, id) => {
  const page = await browser.newPage();
  await page.setViewportSize({ width: 320, height: 140 });
  page.on("pageerror", (error) => errors.push(`popup: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(`popup console: ${message.text()}`);
    }
  });

  await page.goto(`chrome-extension://${id}/popup.html`);
  await page.waitForFunction(() => document.querySelector("#status")?.textContent !== "Loading…");

  return page;
};

const capture = async (page, name) => {
  await page.screenshot({ path: join(artifactsDir, name) });
  console.log(`screenshot ${name}`);
};

try {
  context = await launch();
  const id = await extensionId(context);
  console.log(`loaded extension ${id}`);

  let page = await openPopup(context, id);
  assert.equal(await page.locator("#status").textContent(), "Enabled");
  assert.equal(await page.locator("#enabled").isChecked(), true);
  assert.equal(await page.locator("#enabled").isDisabled(), false);

  const initial = await page.evaluate(() => chrome.storage.local.get("settings"));
  assert.deepEqual(initial.settings, {
    enabled: true,
    thresholdPercentage: 80,
    cooldownMs: 48 * 60 * 60 * 1000,
    windowCount: 1,
    windowMs: 14 * 24 * 60 * 60 * 1000,
    maxSkipAttempts: 3,
  });
  await capture(page, "popup-enabled.png");
  console.log("settings seeded with spec defaults");

  await page.locator("#enabled").click();
  await page.waitForFunction(async () => {
    const stored = await chrome.storage.local.get("settings");
    return stored.settings?.enabled === false;
  });
  assert.equal(await page.locator("#status").textContent(), "Disabled");
  await capture(page, "popup-disabled.png");
  console.log("toggle persisted to storage");

  await context.close();
  context = undefined;

  context = await launch();
  const restartedId = await extensionId(context);
  assert.equal(restartedId, id);

  page = await openPopup(context, id);
  assert.equal(await page.locator("#enabled").isChecked(), false);
  assert.equal(await page.locator("#status").textContent(), "Disabled");
  await capture(page, "popup-after-restart.png");
  console.log("settings survived browser restart");

  assert.deepEqual(errors, [], `Runtime errors:\n${errors.join("\n")}`);
  console.log("verify OK");
} finally {
  if (context) {
    await context.close().catch(() => {});
  }
  await rm(profileDir, { recursive: true, force: true });
}
