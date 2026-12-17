import { describe, expect, it } from "vitest";
import {
  activeBanForTarget,
  type Ban,
  type BansByTarget,
  banExpiresAt,
  createBan,
  findActiveBan,
  isBanActive,
  pruneExpiredBans,
  validateBans,
} from "../src/core/bans";

type ExpiryCase = {
  label: string;
  createdAt: Date;
  expected: Date;
};

const expiryCases: ExpiryCase[] = [
  { label: "mid-year", createdAt: new Date(2026, 0, 15, 12, 30, 45, 123), expected: new Date(2026, 6, 15, 12, 30, 45, 123) },
  { label: "a year rollover", createdAt: new Date(2026, 11, 15, 8), expected: new Date(2027, 5, 15, 8) },
  { label: "a short target month clamps the day", createdAt: new Date(2026, 7, 31, 8), expected: new Date(2027, 1, 28, 8) },
  { label: "a leap-year February keeps the clamped day", createdAt: new Date(2023, 7, 31, 8), expected: new Date(2024, 1, 29, 8) },
  { label: "a sixty-day source month", createdAt: new Date(2026, 10, 30, 23, 59, 59, 999), expected: new Date(2027, 4, 30, 23, 59, 59, 999) },
  { label: "a leap day", createdAt: new Date(2024, 1, 29, 10), expected: new Date(2024, 7, 29, 10) },
];

describe("banExpiresAt", () => {
  it.each(expiryCases)("adds six calendar months: $label", ({ createdAt, expected }) => {
    expect(banExpiresAt(createdAt.getTime())).toBe(expected.getTime());
  });

  it("is not a fixed hundred and eighty days", () => {
    const createdAt = new Date(2026, 0, 15, 12).getTime();
    const isFixedDays = banExpiresAt(createdAt) === createdAt + 180 * 24 * 60 * 60 * 1000;

    expect(isFixedDays).toBe(false);
  });
});

describe("createBan", () => {
  it("stamps the scope, target and expiry from the click time", () => {
    const createdAt = new Date(2026, 0, 15, 12).getTime();

    expect(createBan({ scope: "track", target: "videoA", createdAt })).toEqual({
      scope: "track",
      target: "videoA",
      createdAt,
      expiresAt: new Date(2026, 6, 15, 12).getTime(),
    });
  });
});

describe("isBanActive", () => {
  const ban = createBan({ scope: "track", target: "videoA", createdAt: 1000 });

  it.each([
    { label: "no ban", candidate: undefined, now: 1500, expected: false },
    { label: "a millisecond before expiry", candidate: ban, now: ban.expiresAt - 1, expected: true },
    { label: "the expiry moment itself", candidate: ban, now: ban.expiresAt, expected: false },
    { label: "after expiry", candidate: ban, now: ban.expiresAt + 1, expected: false },
  ])("handles $label", ({ candidate, now, expected }) => {
    expect(isBanActive(candidate, now)).toBe(expected);
  });
});

describe("findActiveBan", () => {
  const createdAt = Date.parse("2026-01-15T12:00:00.000Z");
  const trackBan = createBan({ scope: "track", target: "videoA", createdAt });
  const channelBan = createBan({ scope: "channel", target: "channelA", createdAt });
  const bansByTarget: BansByTarget = { videoA: trackBan, channelA: channelBan };
  const activeAt = createdAt + 1000;

  it("finds a track ban", () => {
    expect(findActiveBan({ bansByTarget, videoId: "videoA", channelId: "channelB", now: activeAt })).toEqual(trackBan);
  });

  it("finds a channel ban by channel id", () => {
    expect(findActiveBan({ bansByTarget, videoId: "videoB", channelId: "channelA", now: activeAt })).toEqual(channelBan);
  });

  it("prefers the track ban when both apply", () => {
    expect(findActiveBan({ bansByTarget, videoId: "videoA", channelId: "channelA", now: activeAt })).toEqual(trackBan);
  });

  it("does not match a channel ban by channel name", () => {
    const byNameOnly: BansByTarget = { channelA: channelBan };

    expect(findActiveBan({ bansByTarget: byNameOnly, videoId: "videoB", channelId: "channelB", now: activeAt })).toBeUndefined();
  });

  it("ignores expired bans", () => {
    expect(findActiveBan({ bansByTarget, videoId: "videoA", channelId: "channelA", now: trackBan.expiresAt })).toBeUndefined();
  });

  it("does not match an empty channel id", () => {
    const emptyKeyBans: BansByTarget = { "": channelBan };

    expect(findActiveBan({ bansByTarget: emptyKeyBans, videoId: "videoB", channelId: "", now: activeAt })).toBeUndefined();
  });

  it("looks a single target up only while active", () => {
    expect(activeBanForTarget(bansByTarget, "videoA", activeAt)).toEqual(trackBan);
    expect(activeBanForTarget(bansByTarget, "videoA", trackBan.expiresAt)).toBeUndefined();
    expect(activeBanForTarget(bansByTarget, "missing", activeAt)).toBeUndefined();
  });
});

describe("pruneExpiredBans", () => {
  it("removes expired entries and keeps active ones", () => {
    const activeTrack = createBan({ scope: "track", target: "videoA", createdAt: 1000 });
    const activeChannel = createBan({ scope: "channel", target: "channelA", createdAt: 1000 });
    const expiredTrack = createBan({ scope: "track", target: "videoB", createdAt: 1 });
    const bansByTarget: BansByTarget = { videoA: activeTrack, channelA: activeChannel, videoB: expiredTrack };

    expect(pruneExpiredBans(bansByTarget, activeTrack.expiresAt - 1)).toEqual({ videoA: activeTrack, channelA: activeChannel });
    expect(pruneExpiredBans(bansByTarget, activeTrack.expiresAt)).toEqual({});
  });
});

describe("validateBans", () => {
  const validBan: Ban = { scope: "track", target: "videoA", createdAt: 1000, expiresAt: 2000 };

  it("keeps well-formed bans and drops malformed entries", () => {
    const stored = {
      videoA: validBan,
      missingScope: { target: "missingScope", createdAt: 1000, expiresAt: 2000 },
      unknownScope: { scope: "playlist", target: "unknownScope", createdAt: 1000, expiresAt: 2000 },
      mismatchedTarget: { ...validBan, target: "other" },
      textTime: { ...validBan, target: "textTime", createdAt: "1000" },
      stringEntry: "videoA",
    };

    expect(validateBans(stored)).toEqual({ videoA: validBan });
  });

  it.each([
    { label: "null", value: null },
    { label: "an array", value: [] },
    { label: "a string", value: "bans" },
  ])("falls back to an empty map for $label", ({ value }) => {
    expect(validateBans(value)).toEqual({});
  });
});
