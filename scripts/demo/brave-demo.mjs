import { existsSync } from "node:fs";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const defaultExtensionDistDir = fileURLToPath(new URL("../../extension/dist/", import.meta.url));
const braveCandidates = [
  process.env.BRAVE_PATH,
  "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
  "C:\\Program Files (x86)\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
  `${process.env.LOCALAPPDATA}\\BraveSoftware\\Brave-Browser\\Application\\brave.exe`,
];
const playwrightDefaultArgs = [
  "--disable-extensions",
  "--no-sandbox",
  "--mute-audio",
  "--disable-component-update",
  "--disable-background-networking",
];
const aggressiveShieldsPatterns = ["youtube.com,*", "www.youtube.com,*", "https://[*.]youtube.com,*"];
const chromeEpochOffsetMs = 11644473600000;
const chromeKey = {
  contentSettings: "content_settings",
  lastModified: "last_modified",
  noticeAcknowledged: "notice_acknowledged",
  pinnedByDefault: "pinned_by_default",
  pinnedExtensions: "pinned_extensions",
  restoreOnStartup: "restore_on_startup",
};

export function findBraveExecutable() {
  const executablePath = braveCandidates.find((candidate) => candidate && existsSync(candidate));

  if (!executablePath) {
    throw new Error("Brave not found; set BRAVE_PATH");
  }

  return executablePath;
}

export function createDemoProfile() {
  return mkdtemp(join(tmpdir(), "yt-anti-repeat-demo-"));
}

export function launchDemoBrave({ profileDir, extensionDistDir = defaultExtensionDistDir, language = "en", headless = false }) {
  return chromium.launchPersistentContext(profileDir, {
    executablePath: findBraveExecutable(),
    headless,
    viewport: null,
    ignoreDefaultArgs: playwrightDefaultArgs,
    args: [
      `--disable-extensions-except=${extensionDistDir}`,
      `--load-extension=${extensionDistDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--autoplay-policy=no-user-gesture-required",
      `--lang=${language}`,
      "--window-position=0,0",
      "--window-size=1600,1000",
      "--force-device-scale-factor=1",
    ],
  });
}

export async function readExtensionId(browserContext) {
  const worker = browserContext.serviceWorkers()[0] ?? (await browserContext.waitForEvent("serviceworker", { timeout: 20000 }));

  return new URL(worker.url()).host;
}

async function downloadAdBlockComponents(browserContext) {
  const page = await browserContext.newPage();

  await page.goto("brave://components", { waitUntil: "domcontentloaded", timeout: 30000 });
  await page
    .getByText("Check for updates", { exact: false })
    .click({ timeout: 5000 })
    .catch(() => undefined);
  await page.waitForTimeout(5000);

  const pageText = await page.evaluate(() => document.body.textContent ?? "");
  const adBlockText = /Ad Block[\s\S]{0,300}/.exec(pageText)?.[0] ?? "";
  const hasLists = /Ad Block[\s\S]*Version:\s+(?!0\.0\.0\.0)\d/.test(pageText);

  if (!hasLists) {
    throw new Error(`Brave ad block components are missing: ${adBlockText}`);
  }

  await page.close();
}

async function warmUpYoutube(browserContext) {
  const page = await browserContext.newPage();

  await page.goto("https://www.youtube.com/", { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(5000);
  await page.close();
}

function nowAsChromeTimestamp() {
  return String((Date.now() + chromeEpochOffsetMs) * 1000);
}

async function updateStateFile(profileDir, relativePath, update) {
  const statePath = join(profileDir, relativePath);
  const state = JSON.parse(await readFile(statePath, "utf8"));

  await writeFile(statePath, JSON.stringify(update(state)), "utf8");
}

function withPinnedExtension(preferences, extensionId) {
  return {
    ...preferences,
    extensions: { ...(preferences.extensions ?? {}), [chromeKey.pinnedByDefault]: true, [chromeKey.pinnedExtensions]: [extensionId] },
    session: { ...(preferences.session ?? {}), [chromeKey.restoreOnStartup]: 5 },
  };
}

function withAggressiveYoutubeShields(preferences) {
  const contentSettings = preferences.profile?.[chromeKey.contentSettings] ?? {};
  const exceptions = contentSettings.exceptions ?? {};
  const modifiedAt = nowAsChromeTimestamp();

  for (const pattern of aggressiveShieldsPatterns) {
    exceptions.shieldsAds = { ...(exceptions.shieldsAds ?? {}), [pattern]: { [chromeKey.lastModified]: modifiedAt, setting: 2 } };
    exceptions.trackers = { ...(exceptions.trackers ?? {}), [pattern]: { [chromeKey.lastModified]: modifiedAt, setting: 2 } };
    exceptions.cosmeticFilteringV2 = {
      ...(exceptions.cosmeticFilteringV2 ?? {}),
      [pattern]: { [chromeKey.lastModified]: modifiedAt, setting: { cosmeticFilteringV2: 1 } },
    };
    exceptions.braveShields = { ...(exceptions.braveShields ?? {}), [pattern]: { [chromeKey.lastModified]: modifiedAt, setting: 1 } };
  }

  return { ...preferences, profile: { ...(preferences.profile ?? {}), [chromeKey.contentSettings]: { ...contentSettings, exceptions } } };
}

function withProductAnalyticsDisabled(localState) {
  return {
    ...localState,
    brave: { ...(localState.brave ?? {}), p3a: { ...(localState.brave?.p3a ?? {}), enabled: false, [chromeKey.noticeAcknowledged]: true } },
  };
}

export async function prepareDemoProfile({ profileDir, extensionDistDir = defaultExtensionDistDir, language = "en" }) {
  const browserContext = await launchDemoBrave({ profileDir, extensionDistDir, language, headless: true });
  let extensionId;

  try {
    extensionId = await readExtensionId(browserContext);
    await downloadAdBlockComponents(browserContext);
    await warmUpYoutube(browserContext);
  } finally {
    await browserContext.close();
  }

  await updateStateFile(profileDir, join("Default", "Preferences"), (preferences) => withPinnedExtension(preferences, extensionId));
  await updateStateFile(profileDir, join("Default", "Preferences"), withAggressiveYoutubeShields);
  await updateStateFile(profileDir, "Local State", withProductAnalyticsDisabled);

  return extensionId;
}
