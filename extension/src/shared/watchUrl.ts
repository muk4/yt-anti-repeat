const YOUTUBE_ORIGIN = "https://www.youtube.com";
const WATCH_PATH = "/watch";
const VIDEO_ID_PARAM = "v";

export const parseVideoId = (url: string): string | undefined => {
  let parsedUrl: URL;

  try {
    parsedUrl = new URL(url, YOUTUBE_ORIGIN);
  } catch {
    return undefined;
  }

  if (parsedUrl.origin !== YOUTUBE_ORIGIN || parsedUrl.pathname !== WATCH_PATH) {
    return undefined;
  }

  const videoId = parsedUrl.searchParams.get(VIDEO_ID_PARAM);

  return videoId === null || videoId.length === 0 ? undefined : videoId;
};
