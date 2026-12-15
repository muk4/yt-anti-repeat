const SETTINGS_KEY = "enabled";
const VIDEO_LINK_SELECTOR = "a#thumbnail[href*='watch?v=']";
const REPEAT_ATTRIBUTE = "data-yt-anti-repeat";

const watchedVideoIds = new Set();

const isEnabled = async () => {
  const stored = await chrome.storage.sync.get(SETTINGS_KEY);
  return stored[SETTINGS_KEY] !== false;
};

const videoIdFrom = (link) => {
  try {
    return new URL(link.href).searchParams.get("v");
  } catch {
    return null;
  }
};

const visibleRecommendations = () =>
  [...document.querySelectorAll(VIDEO_LINK_SELECTOR)]
    .map((link) => ({ link, videoId: videoIdFrom(link) }))
    .filter(({ videoId }) => videoId !== null);

const markRepeats = () => {
  let repeats = 0;

  for (const { link, videoId } of visibleRecommendations()) {
    if (watchedVideoIds.has(videoId)) {
      repeats += 1;
      link.setAttribute(REPEAT_ATTRIBUTE, "true");
    } else {
      watchedVideoIds.add(videoId);
      link.removeAttribute(REPEAT_ATTRIBUTE);
    }
  }

  return repeats;
};

const refresh = async () => {
  if (await isEnabled()) {
    markRepeats();
  }
};

document.addEventListener("yt-navigate-finish", refresh);
chrome.storage.onChanged.addListener((changes) => {
  if (SETTINGS_KEY in changes) refresh();
});

refresh();
