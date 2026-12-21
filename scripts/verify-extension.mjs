import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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
const SEEDED_TRACK_COUNT = 55;
const STORAGE_WAIT_TIMEOUT_MS = 30000;
const STORAGE_WAIT_INTERVAL_MS = 50;
const ICON_SIZES = [16, 32, 48, 128];
const POPUP_WIDTH = 380;
const POPUP_HEIGHT = 600;

const EXPECTED_BADGE_BACKGROUND = [11, 107, 91, 255];
const EXPECTED_BADGE_TEXT = [255, 255, 255, 255];

const locales = [
  { language: "pl", bundle: "pl", description: "Polish" },
  { language: "en", bundle: "en", description: "English" },
  { language: "de", bundle: "en", description: "an unsupported language" },
];

const formattingByBundle = {
  en: {
    locale: "en-GB",
    valueOff: "Off",
    defaultFacts: { threshold: "80% heard", cooldown: "1 week", window: "2 per 1 month", attempts: "3" },
    statsMetrics: [
      { label: "Attempts", value: "3" },
      { label: "Skipped", value: "2" },
      { label: "Played", value: "1" },
      { label: "Heard", value: "92.5%" },
      { label: "Listened", value: "6m 8s" },
    ],
    statsDays: "Start days: 17 Dec 2026",
    dailyDate: "17 Dec 2026",
    dailyCounts: "3 attempts · 1 play",
    dailyDetails: "Skipped: 2 (Cooldown 2) · Heard 92.5% · Listened 6m 8s",
    decisionPlayed: "Played",
    decisionSkipped: "Skipped",
    reasonFresh: "Fresh",
    reasonCooldown: "Cooldown",
    reasonWindowLimit: "Window limit",
  },
  pl: {
    locale: "pl-PL",
    valueOff: "Wyłączony",
    defaultFacts: { threshold: "80% odsłuchania", cooldown: "1 tydzień", window: "2 na 1 miesiąc", attempts: "3" },
    statsMetrics: [
      { label: "Próby", value: "3" },
      { label: "Pominięte", value: "2" },
      { label: "Odtworzone", value: "1" },
      { label: "Odsłuchane", value: "92,5%" },
      { label: "Czas", value: "6m 8s" },
    ],
    statsDays: "Dni startu: 17 gru 2026",
    dailyDate: "17 gru 2026",
    dailyCounts: "3 próby · 1 odtworzenie",
    dailyDetails: "Pominięte: 2 (Odstęp 2) · Odsłuchane 92,5% · Czas 6m 8s",
    decisionPlayed: "Odtworzono",
    decisionSkipped: "Pominięto",
    reasonFresh: "Nowy",
    reasonCooldown: "Odstęp",
    reasonWindowLimit: "Limit okna",
  },
};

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

function assertManifestIcons(manifest) {
  assert.deepEqual(manifest.permissions, ["storage"], "The extension must keep only the storage permission");
  assert.equal(manifest.action.default_popup, "popup.html", "The action must open the popup");
  assert.ok(manifest.icons, "The manifest must register toolbar icons");
  assert.ok(manifest.action.default_icon, "The action must register its default icon");

  for (const size of ICON_SIZES) {
    const iconPath = `assets/icons/icon-${size}.png`;

    assert.equal(manifest.icons[String(size)], iconPath, `The ${size} px icon must be registered`);
    assert.equal(manifest.action.default_icon[String(size)], iconPath, `The action must use the ${size} px icon`);

    const iconFile = join(distDir, iconPath);

    assert.ok(existsSync(iconFile), `Missing the ${iconPath} file in dist`);

    const png = readFileSync(iconFile);

    assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], `${iconPath} must be a PNG`);
    assert.equal(png.readUInt32BE(16), size, `${iconPath} must be ${size} px wide`);
    assert.equal(png.readUInt32BE(20), size, `${iconPath} must be ${size} px high`);
  }
}

function assertLocalizedManifest(manifest) {
  assert.equal(manifest.default_locale, "en", "English must be the default locale");
  assertContentScripts(manifest);
  assertManifestIcons(manifest);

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

function markupBoundTexts(markup) {
  return [...markup.matchAll(/<([a-z0-9]+)[^>]*\bdata-i18n="([^"]+)"[^>]*>([^<]+)<\/\1>/g)].map((match) => ({
    key: match[2],
    text: match[3].trim(),
  }));
}

function markupAriaLabels(markup) {
  return [...markup.matchAll(/<[a-z0-9]+[^>]*\bdata-i18n-aria="[^"]+"[^>]*>/g)].map((match) => {
    const key = /data-i18n-aria="([^"]+)"/.exec(match[0])?.[1];
    const label = /aria-label="([^"]+)"/.exec(match[0])?.[1];

    return { key, label };
  });
}

async function assertMarkupFallback() {
  const markup = await readFile(join(distDir, "popup.html"), "utf8");
  const englishMessages = await readLocaleMessages("en");
  const boundTexts = markupBoundTexts(markup);
  const ariaLabels = markupAriaLabels(markup);

  assert.ok(boundTexts.length > 0, "Popup markup must bind its text to locale keys");
  assert.ok(ariaLabels.length > 0, "Popup markup must bind its aria labels to locale keys");

  for (const bundle of ["en", "pl"]) {
    const messages = await readLocaleMessages(bundle);

    for (const match of markup.matchAll(/data-i18n(?:-aria)?="([^"]+)"/g)) {
      assert.ok(match[1] in messages, `Missing the ${match[1]} key in the ${bundle} locale`);
    }
  }

  for (const boundText of boundTexts) {
    assert.equal(boundText.text, englishMessages[boundText.key]?.message, `The ${boundText.key} markup fallback must match the English locale`);
  }

  for (const ariaLabel of ariaLabels) {
    assert.ok(ariaLabel.key && ariaLabel.label, "aria fallbacks need both a key and label");
    assert.equal(ariaLabel.label, englishMessages[ariaLabel.key].message, `The ${ariaLabel.key} aria fallback must match English`);
  }

  assert.match(markup, /id="enabled-toggle"[^>]*\bdisabled\b/, "The switch must start disabled while loading");
  assert.match(markup, /id="repeat-fields"[^>]*\bdisabled\b/, "Rule fields must start disabled while loading");
  assert.match(markup, /id="tab-now"[^>]*\bdisabled\b/, "Tabs must start disabled while loading");
  assert.match(markup, /id="erase-history-button"[^>]*\bdisabled\b/, "Erase buttons must start disabled while loading");
  assert.match(markup, /id="ban-track-button"[^>]*\bdisabled\b/, "Ban buttons must start disabled while loading");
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

function attachPageErrorListeners(page, label) {
  page.on("pageerror", (error) => runtimeErrors.push(`${label}: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") {
      runtimeErrors.push(`${label} console: ${message.text()}`);
    }
  });
}

async function openPopup(browserContext, extensionId) {
  const page = await browserContext.newPage();

  await page.setViewportSize({ width: POPUP_WIDTH, height: POPUP_HEIGHT });
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  attachPageErrorListeners(page, "popup");
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await waitForPopupLoaded(page);

  return page;
}

function waitForPopupLoaded(page) {
  return page.waitForFunction(() => document.querySelector("#enabled-toggle")?.disabled === false);
}

function waitForText(page, selector, expectedText, timeout) {
  return page.waitForFunction(
    ({ selector: targetSelector, text }) => document.querySelector(targetSelector)?.textContent === text,
    { selector, text: expectedText },
    timeout === undefined ? undefined : { timeout },
  );
}

async function captureScreenshot(page, fileName) {
  await page.waitForTimeout(50);
  await page.screenshot({ path: join(artifactsDir, fileName) });
  console.log(`screenshot ${fileName}`);
}

async function assertLocalizedPopup(page, locale, messages) {
  assert.equal(await page.locator('[data-i18n="brand"]').textContent(), messages.brand.message);
  assert.equal(await page.title(), messages.extensionName.message);
  assert.equal(await page.evaluate(() => document.documentElement.lang), locale.bundle);
  assert.equal(await page.locator("#enabled-status").textContent(), messages.statusActive.message);
  assert.equal(await page.locator("#enabled-status").getAttribute("role"), "status");
  assert.equal(await page.locator("#switch-text").textContent(), messages.switchOn.message);
  assert.equal(await page.locator("#enabled-toggle").isChecked(), true);
  assert.equal(await page.locator("#enabled-toggle").getAttribute("aria-label"), messages.switchAria.message);

  for (const [tabId, messageKey] of [
    ["tab-now", "tabNow"],
    ["tab-rules", "tabRules"],
    ["tab-history", "tabHistory"],
    ["tab-data", "tabData"],
  ]) {
    assert.equal(await page.locator(`#${tabId}`).textContent(), messages[messageKey].message, `The ${messageKey} tab must be localized`);
  }

  assert.equal(await page.locator("#current-track-title").textContent(), messages.noTrack.message);
  assert.equal(await page.locator("#no-track-hint").isVisible(), true);
  assert.equal(await page.locator("#ban-track-button").isDisabled(), true);
  assert.equal(await page.locator("#ban-channel-button").isDisabled(), true);
}

async function assertBoundTexts(page, bundle) {
  const messages = await readLocaleMessages(bundle);
  const boundTexts = await page.evaluate(() =>
    [...document.querySelectorAll("[data-i18n]")].map((element) => ({
      id: element.id,
      messageKey: element.dataset.i18n,
      text: element.textContent,
    })),
  );
  const ariaLabels = await page.evaluate(() =>
    [...document.querySelectorAll("[data-i18n-aria]")].map((element) => ({
      messageKey: element.dataset.i18nAria,
      label: element.getAttribute("aria-label"),
    })),
  );

  for (const boundText of boundTexts) {
    if (boundText.id === "enabled-status" || boundText.id === "switch-text") {
      continue;
    }

    assert.equal(boundText.text, messages[boundText.messageKey].message, `The ${boundText.messageKey} text must follow the browser language`);
  }

  for (const ariaLabel of ariaLabels) {
    assert.equal(ariaLabel.label, messages[ariaLabel.messageKey].message, `The ${ariaLabel.messageKey} aria label must follow the browser language`);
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
    "#attempts-input": "6",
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

function thresholdText(bundle, value) {
  return bundle === "pl" ? `${value}% odsłuchania` : `${value}% heard`;
}

function durationText(bundle, englishText, polishText) {
  return bundle === "pl" ? polishText : englishText;
}

async function assertFacts(page, expected) {
  assert.equal(await page.locator("#fact-threshold").textContent(), expected.threshold, "The threshold fact must stay live");
  assert.equal(await page.locator("#fact-cooldown").textContent(), expected.cooldown, "The cooldown fact must stay live");
  assert.equal(await page.locator("#fact-window").textContent(), expected.window, "The window fact must stay live");
  assert.equal(await page.locator("#fact-attempts").textContent(), expected.attempts, "The attempts fact must stay live");
}

async function assertDefaultFacts(page, bundle) {
  await assertFacts(page, formattingByBundle[bundle].defaultFacts);
}

async function openTab(page, tabName) {
  await page.locator(`#tab-${tabName}`).click();
  await page.locator(`#panel-${tabName}`).waitFor({ state: "visible" });
  await page.waitForTimeout(50);
}

async function openHistoryView(page, view) {
  await openTab(page, "history");
  await page.locator(`#history-tab-${view}`).click();
  await page.locator(`#history-panel-${view}`).waitFor({ state: "visible" });
  await page.waitForTimeout(50);
}

async function assertLayout(page) {
  const metrics = await page.evaluate(() => {
    const bodyRect = document.body.getBoundingClientRect();
    const scrollContainers = [...document.querySelectorAll("*")]
      .filter((element) => {
        const style = getComputedStyle(element);

        return style.overflowY === "auto" || style.overflowY === "scroll";
      })
      .map((element) => element.id);

    function isListScrollBox(selector) {
      const style = getComputedStyle(document.querySelector(selector));

      return style.overflowY !== "visible";
    }

    return {
      bodyWidth: bodyRect.width,
      bodyHeight: bodyRect.height,
      documentScrollWidth: document.documentElement.scrollWidth,
      documentClientWidth: document.documentElement.clientWidth,
      bodyScrollWidth: document.body.scrollWidth,
      scrollContainers,
      visiblePanels: [...document.querySelectorAll("[data-panel]")].filter((panel) => !panel.hidden).length,
      visibleHistoryPanels: [...document.querySelectorAll("[data-history-panel]")].filter((panel) => !panel.hidden).length,
      listOverflow: isListScrollBox("#recent-decisions") || isListScrollBox("#track-statistics"),
    };
  });

  assert.ok(metrics.bodyWidth >= POPUP_WIDTH && metrics.bodyWidth <= 400, `Popup width ${metrics.bodyWidth} must stay within 380-400 px`);
  assert.ok(metrics.bodyHeight <= POPUP_HEIGHT, `Popup height ${metrics.bodyHeight} must not exceed 600 px`);
  assert.deepEqual(metrics.scrollContainers, ["tab-body"], "Only one pane may scroll");
  assert.ok(metrics.documentScrollWidth <= metrics.documentClientWidth, "The popup must not scroll horizontally");
  assert.ok(metrics.bodyScrollWidth <= metrics.documentClientWidth, "The popup body must not overflow horizontally");
  assert.equal(metrics.visiblePanels, 1, "Exactly one main panel is visible");
  assert.equal(metrics.visibleHistoryPanels, 1, "Exactly one history view is visible");
  assert.equal(metrics.listOverflow, false, "Lists must not be nested scroll boxes");
}

async function assertNoClippedText(page) {
  const clipped = await page.evaluate(() => {
    const selectors = [
      ".pa-tab",
      ".pa-seg-btn",
      ".pa-metric span",
      ".pa-metric b",
      ".pa-dec-action",
      ".pa-dec-reason",
      ".pa-dayrow-counts",
      ".pa-stat-days",
      ".pa-facts dd",
    ];

    return selectors.flatMap((selector) =>
      [...document.querySelectorAll(selector)]
        .filter((element) => element.scrollWidth > element.clientWidth + 1)
        .map((element) => `${selector}: ${element.textContent}`),
    );
  });

  assert.deepEqual(clipped, [], `Text must not be clipped: ${clipped.join("; ")}`);
}

async function readThemeColors(page) {
  return page.evaluate(() => {
    const style = getComputedStyle(document.body);
    const rootStyle = getComputedStyle(document.documentElement);

    function readToken(name) {
      return rootStyle.getPropertyValue(name).trim();
    }

    return {
      background: style.backgroundColor,
      text: style.color,
      muted: readToken("--a-muted"),
      accent: readToken("--a-accent"),
      accentSoft: readToken("--a-accent-soft"),
      danger: readToken("--a-danger"),
      warnText: readToken("--a-warn-text"),
      successText: readToken("--a-success-text"),
    };
  });
}

async function assertThemeSwitch(page, language) {
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.waitForFunction(() => getComputedStyle(document.body).backgroundColor === "rgb(14, 22, 20)");
  assert.deepEqual(
    await readThemeColors(page),
    {
      background: "rgb(14, 22, 20)",
      text: "rgb(232, 240, 238)",
      muted: "#9baca8",
      accent: "#63c7b2",
      accentSoft: "#14362f",
      danger: "#ff9a8e",
      warnText: "#f1c27a",
      successText: "#8dd7af",
    },
    "Dark theme tokens",
  );
  await captureScreenshot(page, `popup-${language}-dark.png`);
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.waitForFunction(() => getComputedStyle(document.body).backgroundColor === "rgb(241, 245, 243)");
  assert.deepEqual(
    await readThemeColors(page),
    {
      background: "rgb(241, 245, 243)",
      text: "rgb(19, 33, 30)",
      muted: "#52645f",
      accent: "#0b6b5b",
      accentSoft: "#dcefea",
      danger: "#b3261e",
      warnText: "#7a4b00",
      successText: "#17603f",
    },
    "Light theme tokens",
  );
}

async function openLoadingPopup(browserContext, extensionId) {
  const page = await browserContext.newPage();

  await page.setViewportSize({ width: POPUP_WIDTH, height: POPUP_HEIGHT });
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  attachPageErrorListeners(page, "loading popup");
  await page.addInitScript(() => {
    const originalGet = chrome.storage.local.get.bind(chrome.storage.local);
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });

    globalThis.__releasePopupStorage = release;
    chrome.storage.local.get = (...args) => gate.then(() => originalGet(...args));
  });
  await page.goto(`chrome-extension://${extensionId}/popup.html`);

  return page;
}

async function assertLoadingState(browserContext, extensionId, locale, messages) {
  const page = await openLoadingPopup(browserContext, extensionId);

  try {
    assert.equal(await page.locator("#enabled-status").textContent(), messages.statusLoading.message);
    assert.equal(await page.locator("#enabled-toggle").isDisabled(), true);
    assert.equal(await page.locator("#tab-now").isDisabled(), true);
    assert.equal(await page.locator("#history-tab-decisions").isDisabled(), true);
    assert.equal(await page.locator("#edit-rules-button").isDisabled(), true);
    assert.equal(await page.locator("#threshold-input").isDisabled(), true);
    assert.equal(await page.locator("#erase-history-button").isDisabled(), true);
    assert.equal(await page.locator("#ban-track-button").isDisabled(), true);
    await assertLayout(page);
    await captureScreenshot(page, `popup-${locale.language}-loading.png`);
    await page.evaluate(() => globalThis.__releasePopupStorage());
    await waitForPopupLoaded(page);
    assert.equal(await page.locator("#enabled-status").textContent(), messages.statusActive.message);
  } finally {
    await page.close();
  }
}

async function assertActiveTab(page, activeName) {
  for (const name of ["now", "rules", "history", "data"]) {
    const isActive = name === activeName;
    const tab = page.locator(`#tab-${name}`);

    assert.equal(await tab.getAttribute("role"), "tab");
    assert.equal(await tab.getAttribute("aria-selected"), String(isActive), `The ${name} tab selection`);
    assert.equal(await tab.getAttribute("tabindex"), isActive ? "0" : "-1", `The ${name} tab roving tabindex`);
    assert.equal(await tab.getAttribute("aria-controls"), `panel-${name}`);
    assert.equal(await page.locator(`#panel-${name}`).isVisible(), isActive, `The ${name} panel visibility`);
    assert.equal(await page.locator(`#panel-${name}`).getAttribute("role"), "tabpanel");
    assert.equal(await page.locator(`#panel-${name}`).getAttribute("aria-labelledby"), `tab-${name}`);
  }
}

async function assertActiveHistoryView(page, activeName) {
  for (const name of ["decisions", "stats"]) {
    const isActive = name === activeName;
    const tab = page.locator(`#history-tab-${name}`);

    assert.equal(await tab.getAttribute("role"), "tab");
    assert.equal(await tab.getAttribute("aria-selected"), String(isActive), `The ${name} history tab selection`);
    assert.equal(await tab.getAttribute("tabindex"), isActive ? "0" : "-1", `The ${name} history tab roving tabindex`);
    assert.equal(await tab.getAttribute("aria-controls"), `history-panel-${name}`);
    assert.equal(await page.locator(`#history-panel-${name}`).isVisible(), isActive, `The ${name} history panel visibility`);
    assert.equal(await page.locator(`#history-panel-${name}`).getAttribute("aria-labelledby"), `history-tab-${name}`);
  }
}

async function assertMainTabKeyboard(page) {
  await assertActiveTab(page, "now");
  assert.equal(await page.locator(".pa-tabs").getAttribute("role"), "tablist");
  assert.equal(
    await page.locator(".pa-tabs").getAttribute("aria-label"),
    await page.locator('[data-i18n-aria="sectionsLabel"]').getAttribute("aria-label"),
  );

  await page.locator("#tab-now").focus();
  await page.keyboard.press("ArrowRight");
  await assertActiveTab(page, "rules");
  assert.equal(await page.evaluate(() => document.activeElement?.id), "tab-rules");

  await page.keyboard.press("ArrowRight");
  await assertActiveTab(page, "history");

  await page.keyboard.press("ArrowLeft");
  await assertActiveTab(page, "rules");

  await page.keyboard.press("ArrowLeft");
  await assertActiveTab(page, "now");

  await page.keyboard.press("ArrowLeft");
  await assertActiveTab(page, "data");

  await page.locator("#tab-now").click();
  await page.locator("#edit-rules-button").click();
  await page.locator("#panel-rules").waitFor({ state: "visible" });
  await assertActiveTab(page, "rules");
  assert.equal(await page.evaluate(() => document.activeElement?.id), "tab-rules", "Edit rules must move focus to the Rules tab");
}

async function assertHistoryTabKeyboard(page) {
  await openTab(page, "history");
  await assertActiveHistoryView(page, "decisions");
  await page.locator("#history-tab-decisions").focus();
  await page.keyboard.press("ArrowRight");
  await assertActiveHistoryView(page, "stats");
  assert.equal(await page.evaluate(() => document.activeElement?.id), "history-tab-stats");
  await page.keyboard.press("ArrowLeft");
  await assertActiveHistoryView(page, "decisions");
}

async function changeSettingsThroughPopup(page, bundle) {
  await openTab(page, "rules");
  await assertNoClippedText(page);

  await setNumberField(page, "#threshold-input", 55);
  await waitForStoredSetting(page, "thresholdPercentage", 55);
  await waitForText(page, "#fact-threshold", thresholdText(bundle, 55));

  await page.locator("#cooldown-unit").selectOption("d");
  await waitForStoredSetting(page, "cooldownMs", DAY_MS);
  await waitForText(page, "#fact-cooldown", durationText(bundle, "1 day", "1 dzień"));

  await setNumberField(page, "#cooldown-input", 30);
  await waitForStoredSetting(page, "cooldownMs", 30 * DAY_MS);
  await waitForText(page, "#fact-cooldown", durationText(bundle, "1 month", "1 miesiąc"));

  await page.locator("#cooldown-unit").selectOption("h");
  await waitForStoredSetting(page, "cooldownMs", 30 * HOUR_MS);
  await waitForText(page, "#fact-cooldown", durationText(bundle, "30 hours", "30 godzin"));

  await setNumberField(page, "#cooldown-input", 0);
  await waitForStoredSetting(page, "cooldownMs", 0);
  await waitForText(page, "#fact-cooldown", formattingByBundle[bundle].valueOff);

  await setNumberField(page, "#cooldown-input", 30);
  await waitForStoredSetting(page, "cooldownMs", 30 * HOUR_MS);
  await waitForText(page, "#fact-cooldown", durationText(bundle, "30 hours", "30 godzin"));

  await setNumberField(page, "#window-count-input", 3);
  await waitForStoredSetting(page, "windowCount", 3);
  await waitForText(page, "#fact-window", durationText(bundle, "3 per 1 month", "3 na 1 miesiąc"));

  await setNumberField(page, "#attempts-input", 5);
  await waitForStoredSetting(page, "maxSkipAttempts", 5);
  await waitForText(page, "#fact-attempts", "5");
}

async function assertFieldErrorVisible(page, inputSelector, errorSelector, expectedMessage) {
  await page.locator(errorSelector).waitFor({ state: "visible" });
  assert.equal(await page.locator(inputSelector).getAttribute("aria-invalid"), "true", `${inputSelector} must be marked invalid`);
  assert.ok(
    (await page.locator(inputSelector).getAttribute("aria-describedby"))?.split(" ").includes(errorSelector.slice(1)),
    `${inputSelector} must describe its error`,
  );
  assert.equal(await page.locator(`${errorSelector} span`).textContent(), expectedMessage);
}

async function assertFieldErrorCleared(page, inputSelector, errorSelector) {
  await page.locator(errorSelector).waitFor({ state: "hidden" });
  assert.equal(await page.locator(inputSelector).getAttribute("aria-invalid"), "false", `${inputSelector} must clear its invalid state`);
}

async function assertValidation(page, bundle, messages) {
  await openTab(page, "rules");

  await setNumberField(page, "#threshold-input", 101);
  await assertFieldErrorVisible(page, "#threshold-input", "#threshold-error", messages.thresholdError.message);
  assert.equal((await readStoredSettings(page)).thresholdPercentage, 55, "An out-of-range value must not reach storage");
  assert.equal(await page.locator("#fact-threshold").textContent(), thresholdText(bundle, 55), "Invalid input must keep the previous fact");
  await setNumberField(page, "#threshold-input", 55);
  await assertFieldErrorCleared(page, "#threshold-input", "#threshold-error");

  await setNumberField(page, "#cooldown-input", -1);
  await assertFieldErrorVisible(page, "#cooldown-input", "#cooldown-error", messages.cooldownError.message);
  assert.equal((await readStoredSettings(page)).cooldownMs, 30 * HOUR_MS, "An invalid cooldown must not reach storage");
  await setNumberField(page, "#cooldown-input", 30);
  await assertFieldErrorCleared(page, "#cooldown-input", "#cooldown-error");

  await setNumberField(page, "#window-count-input", 0);
  await assertFieldErrorVisible(page, "#window-count-input", "#window-count-error", messages.positiveError.message);
  assert.equal((await readStoredSettings(page)).windowCount, 3, "A zero window count must not reach storage");
  await setNumberField(page, "#window-count-input", 3);
  await assertFieldErrorCleared(page, "#window-count-input", "#window-count-error");

  await setNumberField(page, "#window-length-input", 0);
  await assertFieldErrorVisible(page, "#window-length-input", "#window-length-error", messages.positiveError.message);
  assert.equal((await readStoredSettings(page)).windowMs, 30 * DAY_MS, "A zero window length must not reach storage");
  await setNumberField(page, "#window-length-input", 1);
  await assertFieldErrorCleared(page, "#window-length-input", "#window-length-error");

  await setNumberField(page, "#attempts-input", 0);
  await assertFieldErrorVisible(page, "#attempts-input", "#attempts-error", messages.positiveError.message);
  assert.equal((await readStoredSettings(page)).maxSkipAttempts, 5, "Zero skip attempts must not reach storage");
  await setNumberField(page, "#attempts-input", 5);
  await assertFieldErrorCleared(page, "#attempts-input", "#attempts-error");
}

async function assertCorruptedSettingsFallback(page) {
  await page.evaluate(() =>
    chrome.storage.local.set({
      settings: { enabled: false, thresholdPercentage: 500, cooldownMs: "two days", windowCount: 0, windowMs: -1, maxSkipAttempts: 2.5 },
    }),
  );
  await page.reload();
  await waitForPopupLoaded(page);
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

function readBadgeColors(page) {
  return page.evaluate(async () => ({
    background: await chrome.action.getBadgeBackgroundColor({}),
    text: await chrome.action.getBadgeTextColor({}),
  }));
}

function matchesBadgeColors(colors) {
  return (
    colors.background.length === 4 &&
    EXPECTED_BADGE_BACKGROUND.every((value, index) => colors.background[index] === value) &&
    colors.text.length === 4 &&
    EXPECTED_BADGE_TEXT.every((value, index) => colors.text[index] === value)
  );
}

async function assertBadgeAppearance(page) {
  const deadline = Date.now() + STORAGE_WAIT_TIMEOUT_MS;
  let colors = await readBadgeColors(page);

  while (Date.now() < deadline && !matchesBadgeColors(colors)) {
    await page.waitForTimeout(STORAGE_WAIT_INTERVAL_MS);
    colors = await readBadgeColors(page);
  }

  assert.deepEqual([...colors.background], EXPECTED_BADGE_BACKGROUND, "The badge background must be #0B6B5B");
  assert.deepEqual([...colors.text], EXPECTED_BADGE_TEXT, "The badge text must be white");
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
  await waitForPopupLoaded(page);
  await waitForText(page, "#current-track-title", track.title || track.videoId);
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

function shiftedNoon(noonTimestamp, offsetDays) {
  const date = new Date(noonTimestamp);

  date.setDate(date.getDate() + offsetDays);

  return date.getTime();
}

function seededDecisionEvents(todayNoon) {
  const events = [];

  for (let index = 0; index < 21; index += 1) {
    events.push({
      t: shiftedNoon(todayNoon, -(3 + index)),
      type: "decision",
      videoId: `videoOld${index}`,
      action: index % 2 === 0 ? "play" : "skip",
      reason: index % 2 === 0 ? "fresh" : "cooldown",
    });
  }

  events.push({
    t: shiftedNoon(todayNoon, -1),
    type: "decision",
    videoId: "videoUnknown",
    action: "skip",
    reason: "window-limit",
  });
  events.push({ t: todayNoon, type: "decision", videoId: "videoA", action: "skip", reason: "cooldown" });
  events.push({ t: todayNoon + HOUR_MS, type: "decision", videoId: "videoA", action: "play", reason: "fresh" });

  return events;
}

function seededStatistics() {
  const statistics = {
    videoA: {
      "2026-12-17": {
        videoId: "videoA",
        title: "Test track",
        day: "2026-12-17",
        attempts: 3,
        blocked: { cooldown: 2 },
        played: 1,
        listenedSeconds: 368,
        maxWatchedPercentage: 92.5,
      },
    },
  };

  for (let index = 0; index < SEEDED_TRACK_COUNT; index += 1) {
    const videoId = `track${String(index).padStart(2, "0")}`;

    statistics[videoId] = {
      "2026-12-18": {
        videoId,
        title: `Track ${index}`,
        day: "2026-12-18",
        attempts: 1,
        blocked: {},
        played: 1,
        listenedSeconds: 42,
        maxWatchedPercentage: 50,
      },
    };
  }

  return statistics;
}

function createSeedData(now) {
  const todayNoon = new Date(now);

  todayNoon.setHours(12, 0, 0, 0);

  return {
    todayNoon: todayNoon.getTime(),
    eventLog: [...seededAttemptEvents(SEEDED_EVENT_COUNT), ...seededDecisionEvents(todayNoon.getTime())],
    dailyStatistics: seededStatistics(),
  };
}

async function seedOversizedEventLog(page, seedData) {
  await page.evaluate(
    async ({ eventLogKey, dailyStatisticsKey, eventLog, dailyStatistics }) => {
      await chrome.storage.local.set({ [eventLogKey]: eventLog, [dailyStatisticsKey]: dailyStatistics });
    },
    {
      eventLogKey: EVENT_LOG_KEY,
      dailyStatisticsKey: DAILY_STATISTICS_KEY,
      eventLog: seedData.eventLog,
      dailyStatistics: seedData.dailyStatistics,
    },
  );

  await page.reload();
  await waitForPopupLoaded(page);
}

async function readTrackStatisticsText(page) {
  await page.waitForFunction(() => document.querySelectorAll("#track-statistics > li").length > 0);

  return (await page.locator("#track-statistics > li").first().textContent()) ?? "";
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

function blockedUntilText(messages, locale, expiresAt) {
  const formattedDate = new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(expiresAt));

  return messages.blockedUntil.message.replace("{date}", formattedDate);
}

async function assertBanFlow(page, bundle, messages) {
  const locale = formattingByBundle[bundle].locale;

  assert.equal(await page.locator("#ban-track-button").isDisabled(), true, "Ban buttons must wait for a playing track");

  await openPopupWithTrack(page, { videoId: "videoA", channelId: "channelA", title: "Test track" });
  assert.equal(await page.locator("#no-track-hint").isVisible(), false, "The no-track hint must hide with a playing track");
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
  assert.equal(await page.locator("#ban-channel-button").isDisabled(), false, "A track ban must leave the channel ban available");
  assert.equal(await page.locator("#ban-status").isVisible(), true, "The popup must show when the ban expires");
  assert.equal(await page.locator("#ban-status-text").textContent(), blockedUntilText(messages, locale, ban.expiresAt));

  await openPopupWithTrack(page, { videoId: "videoB", channelId: "channelB", title: "Test channel" });
  await page.locator("#ban-channel-button").click();
  await waitForBan(page, "channelB");
  await waitForBanEvent(page, "channelB");

  const channelBans = await page.evaluate(async (key) => chrome.storage.local.get(key), BANS_KEY);
  const channelBan = channelBans[BANS_KEY].channelB;

  assert.equal(channelBan.scope, "channel", "The channel ban must be scoped to the channel");
  assert.equal(channelBan.target, "channelB", "The channel ban must target the channel id");
  assert.equal(await page.locator("#ban-channel-button").isDisabled(), true, "The banned channel button must be disabled");
  assert.equal(await page.locator("#ban-track-button").isDisabled(), true, "A channel ban covers the track button");
  assert.equal(await page.locator("#ban-status-text").textContent(), blockedUntilText(messages, locale, channelBan.expiresAt));

  await openPopupWithTrack(page, { videoId: "videoC", channelId: "", title: "No channel" });
  assert.equal(await page.locator("#ban-track-button").isDisabled(), false, "A track without a channel can still be banned");
  assert.equal(await page.locator("#ban-channel-button").isDisabled(), true, "A missing channelId must disable the channel ban");
  assert.equal(await page.locator("#ban-status").isVisible(), false, "An unbanned track must not show a blocked notice");
}

async function assertLongTrackWraps(page) {
  await openPopupWithTrack(page, { videoId: "videoLongId", channelId: "", title: "A".repeat(140) });
  const titleMetrics = await page.evaluate(() => {
    const title = document.querySelector("#current-track-title");
    const rect = title.getBoundingClientRect();

    return {
      overflow: title.scrollWidth > title.clientWidth + 1,
      documentOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      height: rect.height,
    };
  });

  assert.equal(titleMetrics.overflow, false, "Long titles must wrap anywhere");
  assert.equal(titleMetrics.documentOverflow, false, "Long titles must not cause horizontal scroll");
  assert.ok(titleMetrics.height > 25, "A long title must wrap onto multiple lines");

  const longVideoId = "v".repeat(80);

  await openPopupWithTrack(page, { videoId: longVideoId, channelId: "", title: "" });
  const fallback = await page.evaluate(() => {
    const title = document.querySelector("#current-track-title");

    return {
      text: title.textContent,
      overflow: title.scrollWidth > title.clientWidth + 1,
      documentOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });

  assert.equal(fallback.text, longVideoId, "An empty title must fall back to the videoId");
  assert.equal(fallback.overflow, false, "Long video IDs must wrap instead of truncating");
  assert.equal(fallback.documentOverflow, false, "Long video IDs must not cause horizontal scroll");
  await openPopupWithTrack(page, { videoId: "videoC", channelId: "", title: "No channel" });
}

async function assertBadgeShowsSkips(page) {
  await recordSkips(page, 3);
  assert.equal(await readBadgeText(page), "3", "The badge must show the skips of the session");
}

async function assertBadgeReset(page) {
  assert.equal(await readStoredSkipCount(page), 0, "The skip counter must reset on browser restart");
  assert.equal(await readBadgeText(page), "", "The badge must be empty after a browser restart");
}

async function disableThroughPopup(page, messages) {
  await page.locator(".pa-switch").click();
  await waitForStoredSetting(page, "enabled", false);
  await waitForText(page, "#enabled-status", messages.statusPaused.message);
  assert.equal(await page.locator("#enabled-toggle").isChecked(), false);
  assert.equal(await page.locator("#switch-text").textContent(), messages.switchOff.message);
  assert.ok((await page.locator("body").getAttribute("class"))?.includes("is-paused"), "Paused state must be marked for styling");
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

async function assertPopupDisabled(page, messages) {
  assert.equal(await page.locator("#enabled-toggle").isChecked(), false);
  assert.equal(await page.locator("#enabled-status").textContent(), messages.statusPaused.message);
  assert.equal(await page.locator("#switch-text").textContent(), messages.switchOff.message);
  assert.equal(await page.locator("#enabled-toggle").getAttribute("aria-label"), messages.switchAria.message);
  assert.ok((await page.locator("body").getAttribute("class"))?.includes("is-paused"), "Paused state must survive a restart");
}

async function assertPausedEditing(page) {
  await openTab(page, "rules");
  assert.equal(await page.locator("#threshold-input").isDisabled(), false, "Rules must stay editable while paused");
  assert.equal(await page.locator("#attempts-input").isDisabled(), false, "All rule fields must stay editable while paused");

  await setNumberField(page, "#attempts-input", 6);
  await waitForStoredSetting(page, "maxSkipAttempts", 6);
  await waitForText(page, "#fact-attempts", "6");
  await page.waitForFunction(async () => {
    const eventLog = (await chrome.storage.local.get("eventLog")).eventLog ?? [];
    const lastEvent = eventLog.at(-1);

    return lastEvent?.type === "settings" && lastEvent.changed.maxSkipAttempts === 6;
  });

  await openTab(page, "data");
  assert.equal(await page.locator("#erase-history-button").isDisabled(), false, "Data actions must work while paused");
  assert.equal(await page.locator("#erase-all-button").isDisabled(), false, "All data actions must work while paused");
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

async function readLocaleMessages(bundle) {
  return JSON.parse(await readFile(join(distDir, `_locales/${bundle}/messages.json`), "utf8"));
}

function readEraseLabel(page, scope) {
  return page.locator(`#erase-${scope}-button [data-erase-text]`).textContent();
}

async function assertEraseArming(page, messages) {
  const historyLabel = messages.eraseHistory.message;
  const allLabel = messages.eraseAll.message;
  const confirmLabel = messages.eraseConfirm.message;
  const hintLabel = messages.eraseConfirmHint.message;

  assert.equal(await readEraseLabel(page, "history"), historyLabel);
  assert.equal(await readEraseLabel(page, "all"), allLabel);
  assert.equal(await page.locator("#erase-status").isVisible(), false, "The erase confirmation must start hidden");

  await page.locator("#erase-history-button").click();
  assert.equal(await readEraseLabel(page, "history"), confirmLabel, "The first click must arm the history erase");
  assert.equal(await page.locator("#erase-history-button").getAttribute("class"), "pa-btn pa-erase is-armed");
  assert.equal(await page.locator("#erase-history-hint").isVisible(), true);
  assert.equal(await page.locator("#erase-history-hint").textContent(), hintLabel);
  assert.equal(await page.locator("#erase-history-hint").getAttribute("role"), "status");
  assert.equal(await readEraseLabel(page, "all"), allLabel, "Arming one button must not arm the other");

  await page.locator("#erase-all-button").click();
  assert.equal(await readEraseLabel(page, "all"), confirmLabel);
  assert.equal(await readEraseLabel(page, "history"), historyLabel, "Arming the other button must disarm the first");
  assert.equal(await page.locator("#erase-history-hint").isVisible(), false);

  await page.locator("#erase-history-button").click();
  assert.equal(await readEraseLabel(page, "history"), confirmLabel);
  assert.equal(await readEraseLabel(page, "all"), allLabel);
  assert.equal(await page.locator("#erase-all-hint").isVisible(), false);
}

async function assertEraseArmingExpires(page, messages) {
  const historyLabel = messages.eraseHistory.message;
  const historyBeforeErase = await page.evaluate(async (key) => chrome.storage.local.get(key), LISTENING_HISTORY_KEY);

  assert.ok(historyBeforeErase[LISTENING_HISTORY_KEY]?.videoA, "Arming must not erase the history");
  await waitForText(page, "#erase-history-button [data-erase-text]", historyLabel, ERASE_CONFIRM_TIMEOUT_MS);
  assert.equal(await page.locator("#erase-history-hint").isVisible(), false, "The confirm hint must hide after 5 seconds");
  assert.equal(await page.locator("#erase-status").isVisible(), false, "Disarming must not show a done confirmation");
}

async function assertHistoryErased(page, messages, settingsBefore) {
  const afterHistory = await page.evaluate(
    async (keys) => chrome.storage.local.get(keys),
    [LISTENING_HISTORY_KEY, BANS_KEY, DAILY_STATISTICS_KEY, EVENT_LOG_KEY, "settings", SESSION_SKIP_COUNT_KEY],
  );

  assert.equal(afterHistory[LISTENING_HISTORY_KEY], undefined, "Erasing the history must remove its entries");
  assert.ok(Object.keys(afterHistory[BANS_KEY] ?? {}).length > 0, "Erasing the history must keep the bans");
  assert.ok(afterHistory[DAILY_STATISTICS_KEY]?.videoA, "Erasing the history must keep the statistics");
  assert.equal(afterHistory[EVENT_LOG_KEY].at(-1)?.type, "history-cleared", "Erasing the history must log the event");
  assert.deepEqual(afterHistory.settings, settingsBefore, "Erasing the history must not change the settings");
  assert.equal(await readBadgeText(page), "2", "Erasing the history must keep the session counter");
  assert.equal(await page.locator("#erase-status").isVisible(), true);
  assert.equal(await page.locator("#erase-status").getAttribute("role"), "status");
  assert.equal(await page.locator("#erase-status-text").textContent(), messages.eraseHistoryDone.message);
  assert.equal(await readEraseLabel(page, "history"), messages.eraseHistory.message, "The done state must reset the button label");
}

async function assertAllDataErased(page, messages, settingsBefore) {
  await waitForText(page, "#erase-status-text", messages.eraseAllDone.message);
  await page.waitForFunction(async ({ key }) => ((await chrome.storage.session.get(key))[key] ?? 0) === 0, { key: SESSION_SKIP_COUNT_KEY });

  assert.deepEqual(await readLocalKeys(page), ["settings"], "A full reset must keep only the settings");
  assert.deepEqual(await readStoredSettings(page), settingsBefore, "A full reset must not change the settings");
  assert.equal(await readBadgeText(page), "", "A full reset must clear the badge");
  assert.equal(await page.locator("#erase-status").getAttribute("role"), "status");
  assert.equal(await readEraseLabel(page, "all"), messages.eraseAll.message, "The done state must reset the all-data label");

  await page.reload();
  await waitForPopupLoaded(page);
  await openTab(page, "data");
  assert.equal(await page.locator("#erase-status").isVisible(), false, "The confirmation must disappear when the popup closes");
  assert.equal(await readEraseLabel(page, "history"), messages.eraseHistory.message, "The armed label must not survive the popup");
  assert.equal(await readEraseLabel(page, "all"), messages.eraseAll.message, "The armed label must not survive the popup");
  assert.equal(await page.locator("#erase-history-hint").isVisible(), false);
  assert.equal(await page.locator("#erase-all-hint").isVisible(), false);
}

async function assertEraseFlow(page, bundle) {
  const messages = await readLocaleMessages(bundle);

  await seedListeningData(page);
  await recordSkips(page, 2);
  await page.reload();
  await waitForPopupLoaded(page);
  assert.equal(await page.locator("#enabled-toggle").isChecked(), false, "Erasing must work with the master switch off");

  const settingsBefore = await readStoredSettings(page);

  await openTab(page, "data");
  await assertEraseArming(page, messages);
  await assertEraseArmingExpires(page, messages);

  await page.locator("#erase-history-button").click();
  await page.locator("#erase-history-button").click();
  await waitForText(page, "#erase-status-text", messages.eraseHistoryDone.message);
  await assertHistoryErased(page, messages, settingsBefore);

  await page.locator("#erase-all-button").click();
  assert.equal(await readEraseLabel(page, "all"), messages.eraseConfirm.message, "The first click must arm the full reset");
  assert.equal(await page.locator("#erase-status").isVisible(), true, "The done confirmation must stay visible until the popup closes");
  assert.equal(await page.locator("#erase-status-text").textContent(), messages.eraseHistoryDone.message);
  await page.locator("#erase-all-button").click();
  await assertAllDataErased(page, messages, settingsBefore);
}

function assertMetric(page, metricIndex, expectedMetric) {
  return page
    .locator("#track-statistics > li")
    .first()
    .locator(".pa-metric")
    .nth(metricIndex)
    .evaluate((element) => ({
      label: element.querySelector("span")?.textContent?.trim(),
      value: element.querySelector("b")?.textContent?.trim(),
    }))
    .then((metric) => assert.deepEqual(metric, expectedMetric));
}

async function readFixedRegions(page) {
  return page.evaluate(() => {
    function boundsOf(selector) {
      const bounds = document.querySelector(selector).getBoundingClientRect();

      return { top: bounds.top, left: bounds.left, width: bounds.width, height: bounds.height };
    }

    return { header: boundsOf(".pa-header"), tabs: boundsOf(".pa-tabs") };
  });
}

async function assertLongContentScroll(page) {
  const beforeScroll = await readFixedRegions(page);
  const scrollInfo = await page.evaluate(() => {
    const pane = document.querySelector("#tab-body");

    return { scrollHeight: pane.scrollHeight, clientHeight: pane.clientHeight, scrollWidth: pane.scrollWidth, clientWidth: pane.clientWidth };
  });

  assert.ok(scrollInfo.scrollHeight > scrollInfo.clientHeight, "Long lists must scroll inside the single pane");
  assert.ok(scrollInfo.scrollWidth <= scrollInfo.clientWidth, "The scrolling pane must not overflow horizontally");
  await page.evaluate(() => {
    const pane = document.querySelector("#tab-body");

    pane.scrollTop = pane.scrollHeight;
  });
  assert.deepEqual(await readFixedRegions(page), beforeScroll, "Header and tabs must stay fixed while the pane scrolls");
  assert.equal(await page.locator("#track-statistics > li").last().isVisible(), true, "The last track must be reachable by scrolling");
  await page.evaluate(() => {
    const pane = document.querySelector("#tab-body");

    pane.scrollTop = 0;
  });
}

function dayLabel(timestamp, now, locale, messages) {
  const formattedDate = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" }).format(new Date(timestamp));
  const todayKey = new Date(now).toDateString();

  if (new Date(timestamp).toDateString() === todayKey) {
    return `${messages.today.message} · ${formattedDate}`;
  }

  return formattedDate;
}

async function assertDecisionsView(page, bundle, messages, seedData) {
  const expected = formattingByBundle[bundle];
  const locale = expected.locale;

  await openHistoryView(page, "decisions");
  await assertNoClippedText(page);

  const rows = page.locator("#recent-decisions .pa-dec");

  assert.equal(await rows.count(), 20, "Recent decisions must show the last 20 decisions");
  await assertDecisionRow(rows.nth(0), {
    title: "Test track",
    id: "videoA",
    action: expected.decisionPlayed,
    href: "#i-play",
    reason: expected.reasonFresh,
    time: "13:00",
  });
  await assertDecisionRow(rows.nth(1), {
    title: "Test track",
    id: "videoA",
    action: expected.decisionSkipped,
    href: "#i-skip",
    reason: expected.reasonCooldown,
    time: "12:00",
  });
  await assertDecisionRow(rows.nth(2), {
    title: "videoUnknown",
    id: "",
    action: expected.decisionSkipped,
    href: "#i-skip",
    reason: expected.reasonWindowLimit,
    time: "12:00",
  });
  assert.equal((await rows.nth(19).locator(".pa-dec-title").textContent()).trim(), "videoOld4", "The oldest kept decision must be last");

  const headings = page.locator("#recent-decisions .pa-day");

  assert.equal(await headings.count(), 19, "Decisions must be grouped by day");
  assert.equal(await headings.nth(0).textContent(), dayLabel(seedData.todayNoon + HOUR_MS, Date.now(), locale, messages));
  assert.equal(await headings.nth(2).textContent(), dayLabel(shiftedNoon(seedData.todayNoon, -23), Date.now(), locale, messages));
}

async function assertDecisionRow(row, expectedRow) {
  assert.equal((await row.locator(".pa-dec-title").textContent()).trim(), expectedRow.title);
  assert.equal(await row.locator(".pa-dec-id").count(), expectedRow.id === "" ? 0 : 1);

  if (expectedRow.id !== "") {
    assert.equal((await row.locator(".pa-dec-id").textContent()).trim(), expectedRow.id);
  }

  assert.equal((await row.locator(".pa-dec-action").textContent()).trim(), expectedRow.action);
  assert.equal(await row.locator(".pa-dec-action use").getAttribute("href"), expectedRow.href);
  assert.equal((await row.locator(".pa-dec-reason").textContent()).trim(), expectedRow.reason);
  assert.equal((await row.locator(".pa-dec-time").textContent()).trim(), expectedRow.time);
}

async function assertStatsView(page, bundle) {
  const expected = formattingByBundle[bundle];

  await openHistoryView(page, "stats");
  await assertNoClippedText(page);

  const tracks = page.locator("#track-statistics > li");
  const firstTrack = tracks.first();

  assert.equal(await tracks.count(), SEEDED_TRACK_COUNT + 1, "The long statistics list must render every track");
  assert.equal(await firstTrack.locator("details.pa-stat").evaluate((element) => element.open), true, "The first track must start expanded");
  assert.equal(await page.locator("#track-statistics details[open]").count(), 1, "Only the first track starts expanded");
  assert.equal((await firstTrack.locator(".pa-stat-title").textContent()).trim(), "Test track");
  assert.equal((await firstTrack.locator(".pa-stat-id").textContent()).trim(), "videoA");

  for (const [metricIndex, metric] of expected.statsMetrics.entries()) {
    await assertMetric(page, metricIndex, metric);
  }

  assert.equal((await firstTrack.locator(".pa-stat-days").textContent()).trim(), expected.statsDays);

  const dayRow = firstTrack.locator(".pa-dayrow").first();

  assert.equal((await dayRow.locator(".pa-dayrow-date").textContent()).trim(), expected.dailyDate);
  assert.equal((await dayRow.locator(".pa-dayrow-counts").textContent()).trim(), expected.dailyCounts);
  assert.equal((await dayRow.locator(".pa-dayrow-sub").textContent()).trim(), expected.dailyDetails);

  await tracks.nth(1).locator("summary").click();
  assert.equal(await page.locator("#track-statistics details[open]").count(), 2, "A summary click must expand its track");
  await assertLongContentScroll(page);
}

async function assertHistoryViews(page, bundle, messages, seedData) {
  await assertDecisionsView(page, bundle, messages, seedData);
  await assertStatsView(page, bundle);
}

async function verifyFirstSession(browserContext, extensionId, page, locale, messages) {
  await assertBadgeAppearance(page);
  await assertLocalizedPopup(page, locale, messages);
  await assertBoundTexts(page, locale.bundle);
  await assertDefaultSettings(page);
  await assertDefaultPopupFields(page);
  await assertDefaultFacts(page, locale.bundle);
  await assertLayout(page);
  await captureScreenshot(page, `popup-${locale.language}-enabled.png`);
  await assertThemeSwitch(page, locale.language);
  await assertLoadingState(browserContext, extensionId, locale, messages);
  await assertMainTabKeyboard(page);
  await assertHistoryTabKeyboard(page);

  const seedData = createSeedData(Date.now());

  await seedOversizedEventLog(page, seedData);
  await assertHistoryViews(page, locale.bundle, messages, seedData);
  await captureScreenshot(page, `popup-${locale.language}-history.png`);

  const expectedStatisticsText = await readTrackStatisticsText(page);

  await assertBanFlow(page, locale.bundle, messages);
  await assertTrimmedEventLog(page, expectedStatisticsText);
  await captureScreenshot(page, `popup-${locale.language}-banned.png`);
  await assertBadgeShowsSkips(page);
  await assertLongTrackWraps(page);

  await changeSettingsThroughPopup(page, locale.bundle);
  await assertValidation(page, locale.bundle, messages);
  await captureScreenshot(page, `popup-${locale.language}-settings.png`);

  await disableThroughPopup(page, messages);
  await assertPausedEditing(page);
  await openTab(page, "now");
  await captureScreenshot(page, `popup-${locale.language}-paused.png`);
}

async function verifyRestartedSession(browserContext, extensionId, locale, messages) {
  const page = await openPopup(browserContext, extensionId);

  await assertBadgeAppearance(page);
  await assertPopupDisabled(page, messages);
  await assertChangedPopupFields(page);
  await assertBadgeReset(page);
  await assertSettingsLog(page);
  await captureScreenshot(page, `popup-${locale.language}-after-restart.png`);
  await assertCorruptedSettingsFallback(page);
  await assertEraseFlow(page, locale.bundle);
  await captureScreenshot(page, `popup-${locale.language}-erased.png`);
}

async function verifyLocale(braveExecutablePath, locale) {
  const profileDir = await mkdtemp(join(tmpdir(), `yt-anti-repeat-verify-${locale.language}-`));
  const messages = await readLocaleMessages(locale.bundle);
  let browserContext;

  try {
    browserContext = await launchBrave(braveExecutablePath, profileDir, locale.language);
    const extensionId = await readExtensionId(browserContext);
    const firstPage = await openPopup(browserContext, extensionId);

    await verifyFirstSession(browserContext, extensionId, firstPage, locale, messages);
    await browserContext.close();
    browserContext = await launchBrave(braveExecutablePath, profileDir, locale.language);

    const restartedExtensionId = await readExtensionId(browserContext);

    assert.equal(restartedExtensionId, extensionId);
    await verifyRestartedSession(browserContext, extensionId, locale, messages);
    console.log(`${locale.description}: popup texts, settings and erasing survived a restart`);
  } finally {
    if (browserContext) {
      await browserContext.close().catch(() => {});
    }

    await rm(profileDir, { recursive: true, force: true });
  }
}

async function assertSettingsLog(page) {
  const eventLog = await page.evaluate(async () => (await chrome.storage.local.get("eventLog")).eventLog ?? []);
  const changes = eventLog.filter((event) => event.type === "settings").map((event) => event.changed);

  assert.deepEqual(
    changes,
    [
      { thresholdPercentage: 55 },
      { cooldownMs: DAY_MS },
      { cooldownMs: 30 * DAY_MS },
      { cooldownMs: 30 * HOUR_MS },
      { cooldownMs: 0 },
      { cooldownMs: 30 * HOUR_MS },
      { windowCount: 3 },
      { maxSkipAttempts: 5 },
      { enabled: false },
      { maxSkipAttempts: 6 },
    ],
    "Every settings change must reach the log with only the changed fields",
  );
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
