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
const CURRENT_TRACK_KEY = "currentTrack";
const BANS_KEY = "bans";
const EVENT_LOG_KEY = "eventLog";
const RECORD_SKIP_MESSAGE = { kind: "yt-anti-repeat:record-skip" };
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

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
  await page.setViewportSize({ width: 360, height: 560 });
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

const assertBoundTexts = async (page, language) => {
  const messages = JSON.parse(await readFile(join(distDir, `_locales/${language === "pl" ? "pl" : "en"}/messages.json`), "utf8"));
  const boundTexts = await page.evaluate(() =>
    [...document.querySelectorAll("[data-i18n]")].map((element) => ({
      id: element.id,
      messageKey: element.dataset.i18n,
      text: element.textContent,
    })),
  );

  for (const boundText of boundTexts) {
    if (boundText.id === "enabled-status") {
      continue;
    }

    assert.equal(boundText.text, messages[boundText.messageKey].message, `The ${boundText.messageKey} text must follow the browser language`);
  }
};

const assertDefaultSettings = async (page) => {
  const initialSettings = await page.evaluate(() => chrome.storage.local.get("settings"));

  assert.deepEqual(initialSettings.settings, {
    enabled: true,
    thresholdPercentage: 80,
    cooldownMs: 48 * HOUR_MS,
    windowCount: 1,
    windowMs: 14 * DAY_MS,
    maxSkipAttempts: 3,
  });
};

const assertPopupFields = async (page, expectedFields) => {
  for (const [selector, expectedValue] of Object.entries(expectedFields)) {
    assert.equal(await page.locator(selector).inputValue(), expectedValue, `The ${selector} value must follow the settings`);
  }
};

const assertDefaultPopupFields = (page) =>
  assertPopupFields(page, {
    "#threshold-input": "80",
    "#cooldown-input": "2",
    "#cooldown-unit": "d",
    "#window-count-input": "1",
    "#window-length-input": "2",
    "#window-length-unit": "w",
    "#attempts-input": "3",
  });

const assertChangedPopupFields = (page) =>
  assertPopupFields(page, {
    "#threshold-input": "55",
    "#cooldown-input": "30",
    "#cooldown-unit": "h",
    "#window-count-input": "2",
    "#window-length-input": "2",
    "#window-length-unit": "w",
    "#attempts-input": "5",
  });

const readStoredSettings = async (page) => (await page.evaluate(() => chrome.storage.local.get("settings"))).settings;

const waitForStoredSetting = (page, fieldName, expectedValue) =>
  page.waitForFunction(async ({ field, expected }) => (await chrome.storage.local.get("settings")).settings?.[field] === expected, {
    field: fieldName,
    expected: expectedValue,
  });

const setNumberField = async (page, selector, value) => {
  await page.locator(selector).fill(String(value));
  await page.locator(selector).dispatchEvent("change");
};

const changeSettingsThroughPopup = async (page) => {
  await setNumberField(page, "#threshold-input", 55);
  await waitForStoredSetting(page, "thresholdPercentage", 55);

  await setNumberField(page, "#cooldown-input", 30);
  await waitForStoredSetting(page, "cooldownMs", 30 * DAY_MS);

  await page.locator("#cooldown-unit").selectOption("h");
  await waitForStoredSetting(page, "cooldownMs", 30 * HOUR_MS);

  await setNumberField(page, "#window-count-input", 2);
  await waitForStoredSetting(page, "windowCount", 2);

  await setNumberField(page, "#attempts-input", 5);
  await waitForStoredSetting(page, "maxSkipAttempts", 5);
};

const assertOutOfRangeThresholdIsRejected = async (page) => {
  await setNumberField(page, "#threshold-input", 101);
  await page.locator("#threshold-error").waitFor({ state: "visible" });

  const storedSettings = await readStoredSettings(page);

  assert.equal(storedSettings.thresholdPercentage, 55, "An out-of-range value must not reach storage");
};

const readSettingsChanges = async (page) => {
  const eventLog = await page.evaluate(async () => (await chrome.storage.local.get("eventLog")).eventLog ?? []);

  return eventLog.filter((event) => event.type === "settings").map((event) => event.changed);
};

const assertSettingsLog = async (page) => {
  assert.deepEqual(
    await readSettingsChanges(page),
    [
      { thresholdPercentage: 55 },
      { cooldownMs: 30 * DAY_MS },
      { cooldownMs: 30 * HOUR_MS },
      { windowCount: 2 },
      { maxSkipAttempts: 5 },
      { enabled: false },
    ],
    "Every settings change must reach the log with only the changed fields",
  );
};

const assertCorruptedSettingsFallback = async (page) => {
  await page.evaluate(() =>
    chrome.storage.local.set({
      settings: { enabled: false, thresholdPercentage: 500, cooldownMs: "two days", windowCount: 0, windowMs: -1, maxSkipAttempts: 2.5 },
    }),
  );
  await page.reload();
  await page.waitForFunction(() => document.querySelector("#settings-fields")?.disabled === false);
  await assertDefaultPopupFields(page);

  const storedSettings = await readStoredSettings(page);

  assert.equal(storedSettings.thresholdPercentage, 500, "Reading corrupted settings must not rewrite them");
  assert.equal(storedSettings.enabled, false, "The valid fields of corrupted settings must survive");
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

const openPopupWithTrack = async (page, track) => {
  await page.evaluate(
    async ({ key, currentTrack }) => {
      await chrome.storage.session.set({ [key]: currentTrack });
    },
    { key: CURRENT_TRACK_KEY, currentTrack: track },
  );
  await page.reload();
  await page.waitForFunction(() => document.querySelector("#settings-fields")?.disabled === false);
  await page.waitForFunction((title) => document.querySelector("#current-track-title")?.textContent === title, track.title);
};

const waitForBan = (page, target) =>
  page.waitForFunction(async ({ key, banTarget }) => Boolean((await chrome.storage.local.get(key))[key]?.[banTarget]), {
    key: BANS_KEY,
    banTarget: target,
  });

const waitForBanEvent = (page, target) =>
  page.waitForFunction(
    async ({ key, banTarget }) => {
      const log = (await chrome.storage.local.get(key))[key];

      return Array.isArray(log) && log.at(-1)?.type === "ban" && log.at(-1)?.target === banTarget;
    },
    { key: EVENT_LOG_KEY, banTarget: target },
  );

const assertBanFlow = async (page) => {
  assert.equal(await page.locator("#ban-track-button").isDisabled(), true, "Ban buttons must wait for a playing track");

  await openPopupWithTrack(page, { videoId: "videoA", channelId: "channelA", title: "Test track" });
  assert.equal(await page.locator("#ban-track-button").isDisabled(), false, "A playing track can be banned");
  assert.equal(await page.locator("#ban-channel-button").isDisabled(), false, "The channel of a playing track can be banned");

  await page.locator("#ban-track-button").click();
  await waitForBan(page, "videoA");
  await waitForBanEvent(page, "videoA");

  const stored = await page.evaluate(async (keys) => chrome.storage.local.get(keys), [BANS_KEY, EVENT_LOG_KEY]);
  const ban = stored[BANS_KEY].videoA;

  assert.equal(ban.scope, "track", "The track ban must be scoped to the track");
  assert.equal(ban.target, "videoA", "The track ban must target the video id");
  assert.ok(ban.expiresAt > ban.createdAt, "The ban must have an expiry after creation");
  assert.deepEqual(stored[EVENT_LOG_KEY].at(-1), {
    t: ban.createdAt,
    type: "ban",
    scope: "track",
    target: "videoA",
    expiresAt: ban.expiresAt,
  });
  assert.equal(await page.locator("#ban-track-button").isDisabled(), true, "The banned track button must be disabled");
  assert.notEqual(await page.locator("#ban-status").textContent(), "", "The popup must show when the ban expires");

  await openPopupWithTrack(page, { videoId: "videoB", channelId: "channelB", title: "Test channel" });
  await page.locator("#ban-channel-button").click();
  await waitForBan(page, "channelB");
  await waitForBanEvent(page, "channelB");

  const channelBans = await page.evaluate(async (key) => chrome.storage.local.get(key), BANS_KEY);

  assert.equal(channelBans[BANS_KEY].channelB.scope, "channel", "The channel ban must be scoped to the channel");
  assert.equal(channelBans[BANS_KEY].channelB.target, "channelB", "The channel ban must target the channel id");
  assert.equal(await page.locator("#ban-channel-button").isDisabled(), true, "The banned channel button must be disabled");
  assert.equal(await page.locator("#ban-track-button").isDisabled(), true, "A channel ban covers the track button");
  assert.notEqual(await page.locator("#ban-status").textContent(), "", "The popup must show the channel ban expiry");
};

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
    await assertBoundTexts(page, locale.language);
    await assertDefaultSettings(page);
    await assertDefaultPopupFields(page);
    await captureScreenshot(page, `popup-${locale.language}-enabled.png`);
    await assertBanFlow(page);
    await captureScreenshot(page, `popup-${locale.language}-banned.png`);
    await assertBadgeShowsSkips(page);

    await changeSettingsThroughPopup(page);
    await assertOutOfRangeThresholdIsRejected(page);
    await captureScreenshot(page, `popup-${locale.language}-settings.png`);

    await disableThroughPopup(page, locale.popup);
    await captureScreenshot(page, `popup-${locale.language}-disabled.png`);

    await browserContext.close();
    browserContext = await launchBrave(braveExecutablePath, profileDir, locale.language);
    const restartedExtensionId = await readExtensionId(browserContext);
    assert.equal(restartedExtensionId, extensionId);

    page = await openPopup(browserContext, extensionId);
    await assertPopupDisabled(page, locale.popup);
    await assertChangedPopupFields(page);
    await assertBadgeReset(page);
    await assertSettingsLog(page);
    await captureScreenshot(page, `popup-${locale.language}-after-restart.png`);
    await assertCorruptedSettingsFallback(page);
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
