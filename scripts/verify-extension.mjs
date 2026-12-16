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

const englishPopup = {
  enabledLabel: "Skip repeats on YouTube",
  statusEnabled: "Enabled",
  statusDisabled: "Disabled",
  statusLoading: "Loading...",
};

const SESSION_SKIP_COUNT_KEY = "sessionSkipCount";
const RECORD_SKIP_MESSAGE = { kind: "yt-anti-repeat:record-skip" };

const locales = [
  {
    language: "pl",
    popup: {
      enabledLabel: "Pomijaj powtórki na YouTube",
      statusEnabled: "Włączone",
      statusDisabled: "Wyłączone",
    },
    description: "Polish",
  },
  { language: "en", popup: englishPopup, description: "English" },
  { language: "de", popup: englishPopup, description: "an unsupported language" },
];

const runtimeErrors = [];

const findBraveExecutable = () => {
  assert.ok(braveCandidates.length > 0, "Brave not found; set BRAVE_PATH");

  return braveCandidates[0];
};

const readManifest = async () => {
  const manifestPath = join(distDir, "manifest.json");
  assert.ok(existsSync(manifestPath), "Run `npm run build` first");

  return JSON.parse(await readFile(manifestPath, "utf8"));
};

const assertContentScripts = (manifest) => {
  const contentScripts = manifest.content_scripts ?? [];
  const mainScript = contentScripts.find((entry) => entry.world === "MAIN");
  const isolatedScript = contentScripts.find((entry) => entry.js?.includes("contentIsolated.js"));

  assert.ok(mainScript?.js?.includes("contentMain.js"), "The MAIN content script must load in the page world");
  assert.ok(isolatedScript?.js?.includes("contentIsolated.js"), "The isolated content script must load in the extension world");

  for (const script of [mainScript, isolatedScript]) {
    assert.ok(script.matches.includes("*://www.youtube.com/*"), "Content scripts must run on YouTube");
    assert.equal(script.run_at, "document_start", "Content scripts must start with the document");
  }
};

const assertLocalizedManifest = (manifest) => {
  assert.equal(manifest.default_locale, "en", "English must be the default locale");
  assertContentScripts(manifest);

  const placeholders = [manifest.name, manifest.description, manifest.action.default_title];

  for (const placeholder of placeholders) {
    assert.match(placeholder, /^__MSG_[A-Za-z0-9_]+__$/, "Manifest text must come from locale messages");
  }
};

const assertLocaleBundles = () => {
  for (const language of ["en", "pl"]) {
    assert.ok(existsSync(join(distDir, `_locales/${language}/messages.json`)), `Missing the ${language} locale bundle in dist`);
  }
};

const textOfElement = (markup, elementId) => new RegExp(`id="${elementId}"[^>]*>([^<]*)<`).exec(markup)?.[1] ?? "";

const textOfKey = (markup, messageKey) => new RegExp(`data-i18n="${messageKey}"[^>]*>([^<]*)<`).exec(markup)?.[1] ?? "";

const assertMarkupFallback = async () => {
  const markup = await readFile(join(distDir, "popup.html"), "utf8");
  const messageKeys = [...markup.matchAll(/data-i18n="([^"]+)"/g)].map((match) => match[1]);

  assert.ok(messageKeys.length > 0, "Popup markup must bind its text to locale keys");

  for (const language of ["en", "pl"]) {
    const messages = JSON.parse(await readFile(join(distDir, `_locales/${language}/messages.json`), "utf8"));

    for (const key of messageKeys) {
      assert.ok(key in messages, `Missing the ${key} key in the ${language} locale`);
    }
  }

  assert.equal(textOfKey(markup, "enabledToggleLabel"), englishPopup.enabledLabel, "The markup fallback must match the English locale");
  assert.equal(textOfElement(markup, "enabled-status"), englishPopup.statusLoading, "The markup fallback must match the English locale");
};

const launchBrave = (braveExecutablePath, profileDir, language) =>
  chromium.launchPersistentContext(profileDir, {
    executablePath: braveExecutablePath,
    headless: true,
    ignoreDefaultArgs: ["--disable-extensions"],
    args: [
      `--disable-extensions-except=${distDir}`,
      `--load-extension=${distDir}`,
      `--lang=${language}`,
      "--no-first-run",
      "--no-default-browser-check",
    ],
  });

const readExtensionId = async (browserContext) => {
  const worker = browserContext.serviceWorkers()[0] ?? (await browserContext.waitForEvent("serviceworker", { timeout: 20000 }));

  worker.on("console", (message) => {
    if (message.type() === "error") {
      runtimeErrors.push(`worker: ${message.text()}`);
    }
  });

  return new URL(worker.url()).host;
};

const openPopup = async (browserContext, extensionId) => {
  const page = await browserContext.newPage();
  await page.setViewportSize({ width: 320, height: 140 });
  page.on("pageerror", (error) => runtimeErrors.push(`popup: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") {
      runtimeErrors.push(`popup console: ${message.text()}`);
    }
  });

  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.waitForFunction(() => document.querySelector("#enabled-toggle")?.disabled === false);

  return page;
};

const captureScreenshot = async (page, fileName) => {
  await page.screenshot({ path: join(artifactsDir, fileName) });
  console.log(`screenshot ${fileName}`);
};

const assertLocalizedPopup = async (page, expectedPopup) => {
  assert.equal(await page.locator('[data-i18n="enabledToggleLabel"]').textContent(), expectedPopup.enabledLabel);
  assert.equal(await page.locator("#enabled-status").textContent(), expectedPopup.statusEnabled);
  assert.equal(await page.title(), "YT Anti-Repeat");
};

const assertDefaultSettings = async (page) => {
  const initialSettings = await page.evaluate(() => chrome.storage.local.get("settings"));

  assert.deepEqual(initialSettings.settings, {
    enabled: true,
    thresholdPercentage: 80,
    cooldownMs: 48 * 60 * 60 * 1000,
    windowCount: 1,
    windowMs: 14 * 24 * 60 * 60 * 1000,
    maxSkipAttempts: 3,
  });
};

const recordSkips = async (page, skipCount) => {
  await page.evaluate(
    async ({ message, count }) => {
      for (let index = 0; index < count; index += 1) {
        await chrome.runtime.sendMessage(message);
      }
    },
    { message: RECORD_SKIP_MESSAGE, count: skipCount },
  );

  await page.waitForFunction(async ({ key, expected }) => (await chrome.storage.session.get(key))[key] === expected, {
    key: SESSION_SKIP_COUNT_KEY,
    expected: skipCount,
  });
};

const readBadgeText = (page) => page.evaluate(() => chrome.action.getBadgeText({}));

const readStoredSkipCount = (page) => page.evaluate(async (key) => (await chrome.storage.session.get(key))[key] ?? 0, SESSION_SKIP_COUNT_KEY);

const assertBadgeShowsSkips = async (page) => {
  await recordSkips(page, 3);
  assert.equal(await readBadgeText(page), "3", "The badge must show the skips of the session");
};

const assertBadgeReset = async (page) => {
  assert.equal(await readStoredSkipCount(page), 0, "The skip counter must reset on browser restart");
  assert.equal(await readBadgeText(page), "", "The badge must be empty after a browser restart");
};

const disableThroughPopup = async (page, expectedPopup) => {
  await page.locator("#enabled-toggle").click();
  await page.waitForFunction(async () => {
    const storedData = await chrome.storage.local.get("settings");
    return storedData.settings?.enabled === false;
  });
  assert.equal(await page.locator("#enabled-status").textContent(), expectedPopup.statusDisabled);
};

const assertPopupDisabled = async (page, expectedPopup) => {
  assert.equal(await page.locator("#enabled-toggle").isChecked(), false);
  assert.equal(await page.locator("#enabled-status").textContent(), expectedPopup.statusDisabled);
  assert.equal(await page.locator('[data-i18n="enabledToggleLabel"]').textContent(), expectedPopup.enabledLabel);
};

const assertNoRuntimeErrors = () => {
  assert.deepEqual(runtimeErrors, [], `Runtime errors:\n${runtimeErrors.join("\n")}`);
};

const verifyLocale = async (braveExecutablePath, locale) => {
  const profileDir = await mkdtemp(join(tmpdir(), `yt-anti-repeat-verify-${locale.language}-`));
  let browserContext;

  try {
    browserContext = await launchBrave(braveExecutablePath, profileDir, locale.language);
    const extensionId = await readExtensionId(browserContext);
    let page = await openPopup(browserContext, extensionId);

    await assertLocalizedPopup(page, locale.popup);
    await assertDefaultSettings(page);
    await captureScreenshot(page, `popup-${locale.language}-enabled.png`);
    await assertBadgeShowsSkips(page);

    await disableThroughPopup(page, locale.popup);
    await captureScreenshot(page, `popup-${locale.language}-disabled.png`);

    await browserContext.close();
    browserContext = await launchBrave(braveExecutablePath, profileDir, locale.language);
    const restartedExtensionId = await readExtensionId(browserContext);
    assert.equal(restartedExtensionId, extensionId);

    page = await openPopup(browserContext, extensionId);
    await assertPopupDisabled(page, locale.popup);
    await assertBadgeReset(page);
    await captureScreenshot(page, `popup-${locale.language}-after-restart.png`);
    console.log(`${locale.description}: popup texts and settings survived a restart`);
  } finally {
    if (browserContext) {
      await browserContext.close().catch(() => {});
    }

    await rm(profileDir, { recursive: true, force: true });
  }
};

const verifyExtension = async () => {
  const braveExecutablePath = findBraveExecutable();
  const manifest = await readManifest();
  assertLocalizedManifest(manifest);
  assertLocaleBundles();
  await assertMarkupFallback();

  await mkdir(artifactsDir, { recursive: true });

  for (const locale of locales) {
    await verifyLocale(braveExecutablePath, locale);
  }

  assertNoRuntimeErrors();
  console.log("verify OK");
};

await verifyExtension();
