import type { EntrySource } from "./core/decision";
import type { QueueRow, RelatedCandidate } from "./core/skip";
import { type CommandResult, type IsolatedToMain, postToIsolatedWorld, readIsolatedToMain } from "./shared/bridge";
import { parseVideoId } from "./shared/watchUrl";

type PlayerVideoData = {
  // biome-ignore lint/style/useNamingConvention: the YouTube player API returns snake_case fields
  video_id?: string;
  isLive?: boolean;
  title?: string;
};

type PlayerResponse = {
  videoDetails?: {
    channelId?: string;
  };
};

type MoviePlayer = HTMLElement & {
  getVideoData?: () => PlayerVideoData | undefined;
  getPlayerResponse?: () => PlayerResponse | undefined;
  pauseVideo?: () => void;
};

const NAVIGATION_POLL_MS = 250;
const USER_GESTURE_WINDOW_MS = 60000;
const WATCH_LINK_SELECTOR = "a[href*='/watch']";
const PLAY_BUTTON_SELECTOR = ".ytp-play-button, .ytp-large-play-button";
const QUEUE_ROW_SELECTOR = "ytd-playlist-panel-video-renderer";
const QUEUE_ROW_LINK_SELECTOR = "a#wc-endpoint, a[href*='v=']";
const NEXT_BUTTON_SELECTOR = ".ytp-next-button";
const RELATED_LINK_SELECTOR = "#related a[href*='/watch'], ytd-watch-next-secondary-results-renderer a[href*='/watch']";

const startedAtDocumentStart = document.readyState === "loading";
let clickedVideoId: string | undefined;
let clickedAt = 0;
let observedVideoId: string | undefined;
let emittedVideoId: string | undefined;
let pendingStartVideoId: string | undefined;
let pendingStartSeconds = 0;
let entryCount = 0;

function findPlayer(): MoviePlayer | null {
  return document.querySelector<MoviePlayer>("#movie_player");
}

function readVideoElement(): HTMLVideoElement | null {
  return document.querySelector<HTMLVideoElement>("video");
}

function readPlayerVideoId(player: MoviePlayer | null): string | undefined {
  return player?.getVideoData?.()?.video_id;
}

function isLivePlayback(player: MoviePlayer | null, video: HTMLVideoElement): boolean {
  return player?.getVideoData?.()?.isLive === true || video.duration === Number.POSITIVE_INFINITY;
}

function readChannelId(player: MoviePlayer | null): string {
  const channelId = player?.getPlayerResponse?.()?.videoDetails?.channelId;

  if (channelId) {
    return channelId;
  }

  return document.querySelector<HTMLMetaElement>('meta[itemprop="channelId"]')?.content ?? "";
}

function readVideoTitle(player: MoviePlayer | null): string {
  const playerTitle = player?.getVideoData?.()?.title?.trim();

  if (playerTitle) {
    return playerTitle;
  }

  return document.title.replace(/ - YouTube$/, "").trim();
}

type EntrySourceInput = {
  isClicked: boolean;
  startSeconds: number;
  isFirstEntry: boolean;
};

function resolveEntrySource({ isClicked, startSeconds, isFirstEntry }: EntrySourceInput): EntrySource {
  if (isClicked) {
    return "click";
  }

  if (startSeconds > 0) {
    return "resumed";
  }

  if (!isFirstEntry) {
    return "autoplay";
  }

  return startedAtDocumentStart ? "restore" : "unknown";
}

function captureStartSeconds(urlVideoId: string) {
  if (pendingStartVideoId === urlVideoId) {
    return;
  }

  const video = readVideoElement();

  if (!video || video.readyState < HTMLMediaElement.HAVE_METADATA) {
    return;
  }

  pendingStartVideoId = urlVideoId;
  pendingStartSeconds = Number.isFinite(video.currentTime) ? video.currentTime : 0;
}

function emitWatchEntered() {
  const urlVideoId = parseVideoId(location.href);

  if (urlVideoId !== observedVideoId) {
    observedVideoId = urlVideoId;
    emittedVideoId = undefined;
  }

  if (urlVideoId === undefined || urlVideoId === emittedVideoId) {
    return;
  }

  const player = findPlayer();
  const playerVideoId = readPlayerVideoId(player);

  if (player === null || playerVideoId !== urlVideoId) {
    return;
  }

  const video = readVideoElement();

  if (!video || video.readyState < HTMLMediaElement.HAVE_METADATA) {
    return;
  }

  const startSeconds = pendingStartVideoId === urlVideoId ? pendingStartSeconds : 0;
  const isClicked = clickedVideoId === urlVideoId && Date.now() - clickedAt < USER_GESTURE_WINDOW_MS;
  const source = resolveEntrySource({ isClicked, startSeconds, isFirstEntry: entryCount === 0 });
  const isLive = isLivePlayback(player, video);

  postToIsolatedWorld({
    kind: "watchEntered",
    videoId: urlVideoId,
    channelId: readChannelId(player),
    title: readVideoTitle(player),
    source,
    startSeconds,
    isLive,
  });
  emittedVideoId = urlVideoId;
  entryCount += 1;

  if (source === "click") {
    clickedVideoId = undefined;
    clickedAt = 0;
  }
}

function handleDocumentClick(event: MouseEvent) {
  if (!event.isTrusted || !(event.target instanceof Element)) {
    return;
  }

  const watchLink = event.target.closest<HTMLAnchorElement>(WATCH_LINK_SELECTOR);

  if (watchLink) {
    clickedVideoId = parseVideoId(watchLink.href);
    clickedAt = Date.now();
  }

  const videoId = parseVideoId(location.href);
  const video = readVideoElement();

  if (videoId !== undefined && video?.paused === true && event.target.closest(PLAY_BUTTON_SELECTOR)) {
    postToIsolatedWorld({ kind: "userGesture", videoId });
  }
}

function readIndexValue(value: string | null): number | undefined {
  if (value === null) {
    return undefined;
  }

  const index = Number(value);

  return Number.isInteger(index) ? index : undefined;
}

function readRowIndex(row: HTMLElement, link: HTMLAnchorElement): number | undefined {
  const attributeIndex = readIndexValue(row.getAttribute("index"));

  if (attributeIndex !== undefined) {
    return attributeIndex;
  }

  return readIndexValue(new URL(link.href).searchParams.get("index"));
}

function readQueueRows(): QueueRow[] {
  return [...document.querySelectorAll<HTMLElement>(QUEUE_ROW_SELECTOR)].flatMap((row) => {
    const link = row.querySelector<HTMLAnchorElement>(QUEUE_ROW_LINK_SELECTOR);
    const videoId = parseVideoId(link?.href ?? "");
    const index = link === null ? undefined : readRowIndex(row, link);

    if (videoId === undefined || index === undefined) {
      return [];
    }

    return [{ index, videoId }];
  });
}

function readRelatedLinks(): HTMLAnchorElement[] {
  return [...document.querySelectorAll<HTMLAnchorElement>(RELATED_LINK_SELECTOR)];
}

function readRelatedCandidates(): RelatedCandidate[] {
  const currentVideoId = parseVideoId(location.href);
  const seenVideoIds = new Set<string>();

  return readRelatedLinks().flatMap((link) => {
    const videoId = parseVideoId(link.href);

    if (videoId === undefined || videoId === currentVideoId || seenVideoIds.has(videoId)) {
      return [];
    }

    seenVideoIds.add(videoId);

    return [{ videoId }];
  });
}

function clickRelatedCandidate(videoId: string): boolean {
  const link = readRelatedLinks().find((candidateLink) => parseVideoId(candidateLink.href) === videoId);

  if (!link) {
    return false;
  }

  link.click();

  return true;
}

function pausePlayback(): boolean {
  const player = findPlayer();

  if (player?.pauseVideo) {
    player.pauseVideo();

    return true;
  }

  const video = readVideoElement();

  if (!video) {
    return false;
  }

  video.pause();

  return true;
}

function findQueueRowLink(index: number): HTMLAnchorElement | undefined {
  return [...document.querySelectorAll<HTMLAnchorElement>(`${QUEUE_ROW_SELECTOR} ${QUEUE_ROW_LINK_SELECTOR}`)].find((link) => {
    const row = link.closest<HTMLElement>(QUEUE_ROW_SELECTOR);

    return row !== null && readRowIndex(row, link) === index;
  });
}

function clickQueueRow(index: number): boolean {
  const link = findQueueRowLink(index);

  if (!link) {
    return false;
  }

  link.click();

  return true;
}

function clickNextTrack(): boolean {
  const nextButton = document.querySelector<HTMLElement>(NEXT_BUTTON_SELECTOR);

  if (!nextButton) {
    return false;
  }

  nextButton.click();

  return true;
}

function runPlayerCommand(message: IsolatedToMain): CommandResult {
  switch (message.command) {
    case "pause":
      return { command: "pause", isPaused: pausePlayback() };
    case "readQueue":
      return { command: "readQueue", rows: readQueueRows() };
    case "clickQueueRow":
      return { command: "clickQueueRow", isClicked: clickQueueRow(message.index) };
    case "clickNext":
      return { command: "clickNext", isClicked: clickNextTrack() };
    case "readRelated":
      return { command: "readRelated", candidates: readRelatedCandidates() };
    case "clickRelated":
      return { command: "clickRelated", isClicked: clickRelatedCandidate(message.videoId) };
  }
}

window.addEventListener("message", (event) => {
  const message = readIsolatedToMain(event.data);

  if (!message) {
    return;
  }

  const result = runPlayerCommand(message);

  postToIsolatedWorld({ kind: "commandResult", requestId: message.requestId, result });
});

function handleLoadedMetadata() {
  const urlVideoId = parseVideoId(location.href);

  if (urlVideoId !== undefined) {
    captureStartSeconds(urlVideoId);
  }

  emitWatchEntered();
}

document.addEventListener("click", handleDocumentClick, true);
document.addEventListener("loadedmetadata", handleLoadedMetadata, true);
document.addEventListener("yt-navigate-finish", emitWatchEntered);
window.setInterval(emitWatchEntered, NAVIGATION_POLL_MS);
emitWatchEntered();
