import { describe, expect, it } from "vitest";
import { parseVideoId } from "../src/shared/watchUrl";

describe("parseVideoId", () => {
  it.each([
    ["an absolute watch url", "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["a watch url with a playlist", "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RDAMVM", "dQw4w9WgXcQ"],
    ["a watch url with a time offset", "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s", "dQw4w9WgXcQ"],
    ["a relative watch path", "/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["a relative watch path with extra parameters", "/watch?list=RDAMVM&v=dQw4w9WgXcQ&index=3", "dQw4w9WgXcQ"],
  ])("reads the video id from %s", (_label, url, expectedVideoId) => {
    expect(parseVideoId(url)).toBe(expectedVideoId);
  });

  it.each([
    ["a watch page without a video id", "https://www.youtube.com/watch?list=RDAMVM"],
    ["an empty video id", "https://www.youtube.com/watch?v="],
    ["the home page", "https://www.youtube.com/"],
    ["the search page", "https://www.youtube.com/results?search_query=music"],
    ["a short", "https://www.youtube.com/shorts/dQw4w9WgXcQ"],
    ["a different origin", "https://music.youtube.com/watch?v=dQw4w9WgXcQ"],
    ["an invalid url", "http://[::1"],
  ])("returns nothing for %s", (_label, url) => {
    expect(parseVideoId(url)).toBeUndefined();
  });
});
