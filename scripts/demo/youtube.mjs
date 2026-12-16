const consentRejectLabels = ["Reject all", "Odrzuć wszystko"];
const adProbeIntervalMs = 500;

export const dismissYoutubeConsent = async (page) => {
  await page.evaluate((labels) => {
    const rejectButton = [...document.querySelectorAll("button")].find((button) => labels.some((label) => button.textContent?.includes(label)));
    rejectButton?.click();
  }, consentRejectLabels);
};

export const waitForPlayback = async (page, { timeoutMs = 30000 } = {}) => {
  await page.waitForFunction(
    () => {
      const video = document.querySelector("video");
      const player = document.querySelector("#movie_player");
      const isAdShowing = player?.classList.contains("ad-showing") ?? false;

      return video !== null && !video.paused && video.currentTime > 0.5 && !isAdShowing;
    },
    undefined,
    { timeout: timeoutMs },
  );
};

export const createAdProbe = (page, { intervalMs = adProbeIntervalMs } = {}) => {
  let isAdSeen = false;

  const timer = setInterval(() => {
    page
      .evaluate(() => document.querySelector("#movie_player")?.classList.contains("ad-showing") ?? false)
      .then((isAdShowing) => {
        isAdSeen = isAdSeen || isAdShowing;
      })
      .catch(() => undefined);
  }, intervalMs);

  return { isAdSeen: () => isAdSeen, stop: () => clearInterval(timer) };
};
