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
const LISTENING_HISTORY_KEY = "listeningHistory";
const DAILY_STATISTICS_KEY = "dailyStats";
const RECORD_SKIP_MESSAGE = { kind: "yt-anti-repeat:record-skip" };
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const ERASE_CONFIRM_TIMEOUT_MS = 7000;
const EVENT_LOG_LIMIT_BYTES = 512 * 1024;
const SEEDED_EVENT_COUNT = 12000;
const STORAGE_WAIT_TIMEOUT_MS = 30000;
const STORAGE_WAIT_INTERVAL_MS = 50;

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

function findBraveExecutable() {
  assert.ok(braveCandidates.length > 0, "Brave not found; set BRAVE_PATH");

  return braveCandidates[0];
}

async function readManifest() {
  const manifestPath = join(distDir, "manifest.json");

  assert.ok(existsSync(manifestPath), "Run `npm run build` first");

  return JSON.parse(await readFile(manifestPath, "utf8"));
}

function assertContentScripts(manifest) {
  const contentScripts = manifest.content_scripts ?? [];
  const mainScript = contentScripts.find((entry) => entry.world === "MAIN");
  const isolatedScript = contentScripts.find((entry) => entry.js?.includes("contentIsolated.js"));

  assert.ok(mainScript?.js?.includes("contentMain.js"), "The MAIN content script must load in the page world");
  assert.ok(isolatedScript?.js?.includes("contentIsolated.js"), "The isolated content script must load in the extension world");

  for (const script of [mainScript, isolatedScript]) {
    assert.ok(script.matches.includes("*://www.youtube.com/*"), "Content scripts must run on YouTube");
    assert.equal(script.run_at, "document_start", "Content scripts must start with the document");
  }
}

function assertLocalizedManifest(manifest) {
  assert.equal(manifest.default_locale, "en", "English must be the default locale");
  assertContentScripts(manifest);

  const placeholders = [manifest.name, manifest.description, manifest.action.default_title];

  for (const placeholder of placeholders) {
    assert.match(placeholder, /^__MSG_[A-Za-z0-9_]+__$/, "Manifest text must come from locale messages");
  }
}

function assertLocaleBundles() {
  for (const language of ["en", "pl"]) {
    assert.ok(existsSync(join(distDir, `_locales/${language}/messages.json`)), `Missing the ${language} locale bundle in dist`);
  }
}

function textOfElement(markup, elementId) {
  return new RegExp(`id="${elementId}"[^>]*>([^<]*)<`).exec(markup)?.[1] ?? "";
}

function textOfKey(markup, messageKey) {
  return new RegExp(`data-i18n="${messageKey}"[^>]*>([^<]*)<`).exec(markup)?.[1] ?? "";
}

async function assertMarkupFallback() {
  const markup = await readFile(join(distDir, "popup.html"), "utf8");
  const messageKeys = [...markup.matchAll(/data-i18n="([^"]+)"/g)].map((match) => match[1]);

  assert.ok(messageKeys.length > 0, "Popup markup must bind its text to locale keys");

  for (const language of ["en", "pl"]) {
    const messages = await readLocaleMessages(language);

    for (const key of messageKeys) {
      assert.ok(key in messages, `Missing the ${key} key in the ${language} locale`);
    }
  }

  assert.equal(textOfKey(markup, "enabledToggleLabel"), englishPopup.enabledLabel, "The markup fallback must match the English locale");
  assert.equal(textOfElement(markup, "enabled-status"), englishPopup.statusLoading, "The markup fallback must match the English locale");
}

function launchBrave(braveExecutablePath, profileDir, language) {
  return chromium.launchPersistentContext(profileDir, {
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
}

async function readExtensionId(browserContext) {
  const worker = browserContext.serviceWorkers()[0] ?? (await browserContext.waitForEvent("serviceworker", { timeout: 20000 }));

  worker.on("console", (message) => {
    if (message.type() === "error") {
      runtimeErrors.push(`worker: ${message.text()}`);
    }
  });

  return new URL(worker.url()).host;
}

async function openPopup(browserContext, extensionId) {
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
}

async function captureScreenshot(page, fileName) {
  await page.screenshot({ path: join(artifactsDir, fileName) });
  console.log(`screenshot ${fileName}`);
}

async function assertLocalizedPopup(page, expectedPopup) {
  assert.equal(await page.locator('[data-i18n="enabledToggleLabel"]').textContent(), expectedPopup.enabledLabel);
  assert.equal(await page.locator("#enabled-status").textContent(), expectedPopup.statusEnabled);
  assert.equal(await page.title(), "YT Anti-Repeat");
}

async function assertBoundTexts(page, language) {
  const messages = await readLocaleMessages(language);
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
}

async function assertDefaultSettings(page) {
  const initialSettings = await page.evaluate(() => chrome.storage.local.get("settings"));

  assert.deepEqual(initialSettings.settings, {
    enabled: true,
    thresholdPercentage: 80,
    cooldownMs: 7 * DAY_MS,
    windowCount: 2,
    windowMs: 30 * DAY_MS,
    maxSkipAttempts: 3,
  });
}

async function assertPopupFields(page, expectedFields) {
  for (const [selector, expectedValue] of Object.entries(expectedFields)) {
    assert.equal(await page.locator(selector).inputValue(), expectedValue, `The ${selector} value must follow the settings`);
  }
}

function assertDefaultPopupFields(page) {
  return assertPopupFields(page, {
    "#threshold-input": "80",
    "#cooldown-input": "1",
    "#cooldown-unit": "w",
    "#window-count-input": "2",
    "#window-length-input": "1",
    "#window-length-unit": "mo",
    "#attempts-input": "3",
  });
}

function assertChangedPopupFields(page) {
  return assertPopupFields(page, {
    "#threshold-input": "55",
    "#cooldown-input": "30",
    "#cooldown-unit": "h",
    "#window-count-input": "3",
    "#window-length-input": "1",
    "#window-length-unit": "mo",
    "#attempts-input": "5",
  });
}

async function readStoredSettings(page) {
  return (await page.evaluate(() => chrome.storage.local.get("settings"))).settings;
}

function waitForStoredSetting(page, fieldName, expectedValue) {
  return page.waitForFunction(async ({ field, expected }) => (await chrome.storage.local.get("settings")).settings?.[field] === expected, {
    field: fieldName,
    expected: expectedValue,
  });
}

async function setNumberField(page, selector, value) {
  await page.locator(selector).fill(String(value));
  await page.locator(selector).dispatchEvent("change");
}

async function changeSettingsThroughPopup(page) {
  await setNumberField(page, "#threshold-input", 55);
  await waitForStoredSetting(page, "thresholdPercentage", 55);

  await page.locator("#cooldown-unit").selectOption("d");
  await waitForStoredSetting(page, "cooldownMs", DAY_MS);

  await setNumberField(page, "#cooldown-input", 30);
  await waitForStoredSetting(page, "cooldownMs", 30 * DAY_MS);

  await page.locator("#cooldown-unit").selectOption("h");
  await waitForStoredSetting(page, "cooldownMs", 30 * HOUR_MS);

  await setNumberField(page, "#window-count-input", 3);
  await waitForStoredSetting(page, "windowCount", 3);

  await setNumberField(page, "#attempts-input", 5);
  await waitForStoredSetting(page, "maxSkipAttempts", 5);
}

async function assertOutOfRangeThresholdIsRejected(page) {
  await setNumberField(page, "#threshold-input", 101);
  await page.locator("#threshold-error").waitFor({ state: "visible" });

  const storedSettings = await readStoredSettings(page);

  assert.equal(storedSettings.thresholdPercentage, 55, "An out-of-range value must not reach storage");
}

async function readSettingsChanges(page) {
  const eventLog = await page.evaluate(async () => (await chrome.storage.local.get("eventLog")).eventLog ?? []);

  return eventLog.filter((event) => event.type === "settings").map((event) => event.changed);
}

async function assertSettingsLog(page) {
  assert.deepEqual(
    await readSettingsChanges(page),
    [
      { thresholdPercentage: 55 },
      { cooldownMs: DAY_MS },
      { cooldownMs: 30 * DAY_MS },
      { cooldownMs: 30 * HOUR_MS },
      { windowCount: 3 },
      { maxSkipAttempts: 5 },
      { enabled: false },
    ],
    "Every settings change must reach the log with only the changed fields",
  );
}

async function assertCorruptedSettingsFallback(page) {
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
}

async function recordSkips(page, skipCount) {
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
}

function readBadgeText(page) {
  return page.evaluate(() => chrome.action.getBadgeText({}));
}

function readStoredSkipCount(page) {
  return page.evaluate(async (key) => (await chrome.storage.session.get(key))[key] ?? 0, SESSION_SKIP_COUNT_KEY);
}

async function openPopupWithTrack(page, track) {
  await page.evaluate(
    async ({ key, currentTrack }) => {
      await chrome.storage.session.set({ [key]: currentTrack });
    },
    { key: CURRENT_TRACK_KEY, currentTrack: track },
  );
  await page.reload();
  await page.waitForFunction(() => document.querySelector("#settings-fields")?.disabled === false);
  await page.waitForFunction((title) => document.querySelector("#current-track-title")?.textContent === title, track.title);
}

function readStoredValue(page, key) {
  return page.evaluate(async (storageKey) => (await chrome.storage.local.get(storageKey))[storageKey] ?? null, key);
}

async function waitForStoredValue(page, key, isExpected, failureMessage) {
  const deadline = Date.now() + STORAGE_WAIT_TIMEOUT_MS;

  while (Date.now() < deadline) {
    if (isExpected(await readStoredValue(page, key))) {
      return;
    }

    await page.waitForTimeout(STORAGE_WAIT_INTERVAL_MS);
  }

  assert.fail(failureMessage);
}

function waitForBan(page, target) {
  return waitForStoredValue(page, BANS_KEY, (bans) => Boolean(bans?.[target]), `The ${target} ban must reach storage`);
}

function isLastEventBanFor(eventLog, target) {
  const lastEvent = eventLog?.at(-1);

  return lastEvent?.type === "ban" && lastEvent.target === target;
}

function waitForBanEvent(page, target) {
  return waitForStoredValue(page, EVENT_LOG_KEY, (eventLog) => isLastEventBanFor(eventLog, target), `The log must record the ${target} ban`);
}

function seededAttemptEvents(eventCount) {
  return Array.from({ length: eventCount }, (_, index) => ({
    t: 1_700_000_000_000 + index,
    type: "attempt",
    videoId: `video${String(index).padStart(8, "0")}`,
    source: "autoplay",
  }));
}

function seededStatistics() {
  return {
    videoA: {
      "2026-12-17": {
        videoId: "videoA",
        title: "Test track",
        day: "2026-12-17",
        attempts: 3,
        blocked: { cooldown: 2 },
        played: 1,
        listenedSeconds: 42,
        maxWatchedPercentage: 80,
      },
    },
  };
}

async function seedOversizedEventLog(page) {
  await page.evaluate(
    async ({ eventLogKey, dailyStatisticsKey, eventLog, dailyStatistics }) => {
      await chrome.storage.local.set({ [eventLogKey]: eventLog, [dailyStatisticsKey]: dailyStatistics });
    },
    {
      eventLogKey: EVENT_LOG_KEY,
      dailyStatisticsKey: DAILY_STATISTICS_KEY,
      eventLog: seededAttemptEvents(SEEDED_EVENT_COUNT),
      dailyStatistics: seededStatistics(),
    },
  );

  await page.reload();
  await page.waitForFunction(() => document.querySelector("#settings-fields")?.disabled === false);
}

async function readTrackStatisticsText(page) {
  await page.waitForFunction(() => document.querySelectorAll("#track-statistics li").length > 0);

  return (await page.locator("#track-statistics li").first().textContent()) ?? "";
}

async function assertTrimmedEventLog(page, expectedStatisticsText) {
  const stored = await page.evaluate(async (keys) => chrome.storage.local.get(keys), [EVENT_LOG_KEY, DAILY_STATISTICS_KEY]);
  const eventLog = stored[EVENT_LOG_KEY];
  const eventLogBytes = new TextEncoder().encode(JSON.stringify(eventLog)).length;

  assert.ok(eventLogBytes <= EVENT_LOG_LIMIT_BYTES, `The stored log must stay within the limit, got ${eventLogBytes} bytes`);
  assert.ok(eventLog.length < SEEDED_EVENT_COUNT, "The oldest events must be dropped");
  assert.equal(eventLog.at(-1)?.type, "ban", "The newest event must survive trimming");
  assert.deepEqual(stored[DAILY_STATISTICS_KEY], seededStatistics(), "Trimming must not touch the daily statistics");
  assert.equal(await readTrackStatisticsText(page), expectedStatisticsText, "Trimming must keep the per-track aggregates");
}

async function assertBanFlow(page) {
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
}

async function assertBadgeShowsSkips(page) {
  await recordSkips(page, 3);
  assert.equal(await readBadgeText(page), "3", "The badge must show the skips of the session");
}

async function assertBadgeReset(page) {
  assert.equal(await readStoredSkipCount(page), 0, "The skip counter must reset on browser restart");
  assert.equal(await readBadgeText(page), "", "The badge must be empty after a browser restart");
}

async function disableThroughPopup(page, expectedPopup) {
  await page.locator("#enabled-toggle").click();
  await page.waitForFunction(async () => {
    const storedData = await chrome.storage.local.get("settings");

    return storedData.settings?.enabled === false;
  });
  assert.equal(await page.locator("#enabled-status").textContent(), expectedPopup.statusDisabled);
  await waitForStoredValue(
    page,
    EVENT_LOG_KEY,
    (eventLog) => {
      const lastEvent = eventLog?.at(-1);

      return lastEvent?.type === "settings" && lastEvent.changed?.enabled === false;
    },
    "The log must record disabling the extension",
  );
}

async function assertPopupDisabled(page, expectedPopup) {
  assert.equal(await page.locator("#enabled-toggle").isChecked(), false);
  assert.equal(await page.locator("#enabled-status").textContent(), expectedPopup.statusDisabled);
  assert.equal(await page.locator('[data-i18n="enabledToggleLabel"]').textContent(), expectedPopup.enabledLabel);
}

function assertNoRuntimeErrors() {
  assert.deepEqual(runtimeErrors, [], `Runtime errors:\n${runtimeErrors.join("\n")}`);
}

function readLocalKeys(page) {
  return page.evaluate(async () => Object.keys(await chrome.storage.local.get(null)).sort());
}

function seedListeningData(page) {
  return page.evaluate(
    async ({ historyKey, statisticsKey, now }) => {
      await chrome.storage.local.set({
        [historyKey]: { videoA: { listenTimesMs: [now], maxWatchedPercentage: 100 } },
        [statisticsKey]: {
          videoA: {
            "2026-01-01": {
              videoId: "videoA",
              title: "Seeded track",
              day: "2026-01-01",
              attempts: 1,
              blocked: {},
              played: 1,
              listenedSeconds: 42,
              maxWatchedPercentage: 100,
            },
          },
        },
      });
    },
    { historyKey: LISTENING_HISTORY_KEY, statisticsKey: DAILY_STATISTICS_KEY, now: Date.now() },
  );
}

async function readLocaleMessages(language) {
  return JSON.parse(await readFile(join(distDir, `_locales/${language === "pl" ? "pl" : "en"}/messages.json`), "utf8"));
}

async function assertEraseFlow(page, language) {
  const messages = await readLocaleMessages(language);
  const historyLabel = messages.eraseHistoryButton.message;
  const allLabel = messages.eraseAllButton.message;
  const confirmLabel = messages.eraseConfirmButton.message;

  await seedListeningData(page);
  await recordSkips(page, 2);
  await page.reload();
  await page.waitForFunction(() => document.querySelector("#settings-fields")?.disabled === false);
  assert.equal(await page.locator("#enabled-toggle").isChecked(), false, "Erasing must work with the master switch off");

  const settingsBefore = await readStoredSettings(page);

  await page.locator("#erase-history-button").click();
  assert.equal(await page.locator("#erase-history-button").textContent(), confirmLabel, "The first click must arm the history erase");

  const historyBeforeErase = await page.evaluate(async (key) => chrome.storage.local.get(key), LISTENING_HISTORY_KEY);

  assert.ok(historyBeforeErase[LISTENING_HISTORY_KEY]?.videoA, "The first click must not erase the history");
  await page.waitForFunction((label) => document.querySelector("#erase-history-button")?.textContent === label, historyLabel, {
    timeout: ERASE_CONFIRM_TIMEOUT_MS,
  });

  await page.locator("#erase-history-button").click();
  await page.locator("#erase-history-button").click();
  await page.waitForFunction((label) => document.querySelector("#erase-status")?.textContent === label, messages.eraseHistoryDone.message);

  const afterHistory = await page.evaluate(
    async (keys) => chrome.storage.local.get(keys),
    [LISTENING_HISTORY_KEY, BANS_KEY, DAILY_STATISTICS_KEY, EVENT_LOG_KEY, "settings"],
  );

  assert.equal(afterHistory[LISTENING_HISTORY_KEY], undefined, "Erasing the history must remove its entries");
  assert.ok(Object.keys(afterHistory[BANS_KEY] ?? {}).length > 0, "Erasing the history must keep the bans");
  assert.ok(afterHistory[DAILY_STATISTICS_KEY]?.videoA, "Erasing the history must keep the statistics");
  assert.equal(afterHistory[EVENT_LOG_KEY].at(-1)?.type, "history-cleared", "Erasing the history must log the event");
  assert.deepEqual(afterHistory.settings, settingsBefore, "Erasing the history must not change the settings");
  assert.equal(await readBadgeText(page), "2", "Erasing the history must keep the session counter");

  await page.locator("#erase-all-button").click();
  assert.equal(await page.locator("#erase-all-button").textContent(), confirmLabel, "The first click must arm the full reset");
  await page.locator("#erase-all-button").click();
  await page.waitForFunction((label) => document.querySelector("#erase-status")?.textContent === label, messages.eraseAllDone.message);
  await page.waitForFunction(async ({ key }) => ((await chrome.storage.session.get(key))[key] ?? 0) === 0, { key: SESSION_SKIP_COUNT_KEY });

  assert.deepEqual(await readLocalKeys(page), ["settings"], "A full reset must keep only the settings");
  assert.deepEqual(await readStoredSettings(page), settingsBefore, "A full reset must not change the settings");
  assert.equal(await readBadgeText(page), "", "A full reset must clear the badge");

  await page.reload();
  await page.waitForFunction(() => document.querySelector("#settings-fields")?.disabled === false);
  assert.equal(await page.locator("#erase-status").isVisible(), false, "The confirmation must disappear when the popup closes");
  assert.equal(await page.locator("#erase-history-button").textContent(), historyLabel, "The armed label must not survive the popup");
  assert.equal(await page.locator("#erase-all-button").textContent(), allLabel, "The armed label must not survive the popup");
}

async function verifyLocale(braveExecutablePath, locale) {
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
    await seedOversizedEventLog(page);
    const trackStatisticsText = await readTrackStatisticsText(page);

    await assertBanFlow(page);
    await assertTrimmedEventLog(page, trackStatisticsText);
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
    await assertEraseFlow(page, locale.language);
    await captureScreenshot(page, `popup-${locale.language}-erased.png`);
    console.log(`${locale.description}: popup texts, settings and erasing survived a restart`);
  } finally {
    if (browserContext) {
      await browserContext.close().catch(() => {});
    }

    await rm(profileDir, { recursive: true, force: true });
  }
}

async function verifyExtension() {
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
}

await verifyExtension();
