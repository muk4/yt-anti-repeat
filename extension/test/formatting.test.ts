import { describe, expect, it } from "vitest";
import englishMessages from "../_locales/en/messages.json";
import polishMessages from "../_locales/pl/messages.json";
import { toMilliseconds } from "../src/core/duration";
import {
  createMessageFormatter,
  formatClockTime,
  formatDayDate,
  formatDayLabel,
  formatDayList,
  formatDuration,
  formatExpiryDate,
  formatFullDate,
  formatListened,
  formatPercentage,
  formatThreshold,
  formatWindowLimit,
  joinLocalized,
  resolveLocale,
} from "../src/core/formatting";
import type { MessageKey } from "../src/shared/i18n";

function messageTemplate(messages: Record<string, { message: string }>): (key: MessageKey) => string {
  return (key) => messages[key]?.message ?? "";
}

const englishFormat = createMessageFormatter("en-GB", messageTemplate(englishMessages));
const polishFormat = createMessageFormatter("pl-PL", messageTemplate(polishMessages));

describe("resolveLocale", () => {
  it.each([
    ["pl", "pl", "pl-PL"],
    ["pl-PL", "pl", "pl-PL"],
    ["PL", "pl", "pl-PL"],
    ["en", "en", "en-GB"],
    ["en-US", "en", "en-GB"],
    ["de", "en", "en-GB"],
    ["", "en", "en-GB"],
  ])("maps %s to %s / %s", (uiLanguage, language, locale) => {
    expect(resolveLocale(uiLanguage)).toEqual({ language, locale });
  });
});

describe("date and time formatting", () => {
  const timestamp = new Date(2026, 11, 20, 21, 9).getTime();

  it("formats full dates by locale", () => {
    expect(formatFullDate(timestamp, "en-GB")).toBe("20 Dec 2026");
    expect(formatFullDate(timestamp, "pl-PL")).toBe("20 gru 2026");
  });

  it("formats clock times as HH:mm", () => {
    expect(formatClockTime(timestamp, "en-GB")).toBe("21:09");
    expect(formatClockTime(timestamp, "pl-PL")).toBe("21:09");
    expect(formatClockTime(new Date(2026, 11, 20, 0, 5).getTime(), "en-GB")).toBe("00:05");
  });

  it("formats expiry dates in medium style", () => {
    const expiry = new Date(2027, 5, 20, 12).getTime();

    expect(formatExpiryDate(expiry, "en-GB")).toBe("20 Jun 2027");
    expect(formatExpiryDate(expiry, "pl-PL")).toBe("20 cze 2027");
  });

  it("formats a day key as a full date", () => {
    expect(formatDayDate("2026-12-17", "en-GB")).toBe("17 Dec 2026");
    expect(formatDayDate("2026-12-17", "pl-PL")).toBe("17 gru 2026");
  });
});

describe("formatDayList", () => {
  it("collapses days in the same month and year", () => {
    const days = ["2026-12-17", "2026-12-19", "2026-12-20"];

    expect(formatDayList(days, "en-GB", englishFormat)).toBe("17, 19, 20 Dec 2026");
    expect(formatDayList(days, "pl-PL", polishFormat)).toBe("17, 19, 20 gru 2026");
  });

  it("lists full dates when months or years differ", () => {
    const days = ["2026-12-30", "2027-01-02"];

    expect(formatDayList(days, "en-GB", englishFormat)).toBe("30 Dec 2026, 2 Jan 2027");
    expect(formatDayList(days, "pl-PL", polishFormat)).toBe("30 gru 2026, 2 sty 2027");
  });

  it("returns an empty string for no days", () => {
    expect(formatDayList([], "en-GB", englishFormat)).toBe("");
  });

  it("joins lists with the locale separator", () => {
    expect(joinLocalized(["17", "19", "20"], englishFormat)).toBe("17, 19, 20");
    expect(joinLocalized(["Odstęp 2", "Limit okna 1"], polishFormat)).toBe("Odstęp 2, Limit okna 1");
    expect(joinLocalized([], englishFormat)).toBe("");
  });
});

describe("formatDayLabel", () => {
  const now = new Date(2026, 11, 20, 22, 0).getTime();

  it("prefixes today and yesterday in the active language", () => {
    const today = new Date(2026, 11, 20, 21, 14).getTime();
    const yesterday = new Date(2026, 11, 19, 23, 58).getTime();

    expect(formatDayLabel(today, now, "en-GB", englishFormat)).toBe("Today · 20 Dec 2026");
    expect(formatDayLabel(yesterday, now, "en-GB", englishFormat)).toBe("Yesterday · 19 Dec 2026");
    expect(formatDayLabel(today, now, "pl-PL", polishFormat)).toBe("Dziś · 20 gru 2026");
    expect(formatDayLabel(yesterday, now, "pl-PL", polishFormat)).toBe("Wczoraj · 19 gru 2026");
  });

  it("shows only the date for older days", () => {
    const older = new Date(2026, 11, 17, 9, 0).getTime();

    expect(formatDayLabel(older, now, "en-GB", englishFormat)).toBe("17 Dec 2026");
    expect(formatDayLabel(older, now, "pl-PL", polishFormat)).toBe("17 gru 2026");
  });
});

describe("formatPercentage", () => {
  it("keeps at most one decimal and follows the locale", () => {
    expect(formatPercentage(92.5, "en-GB", englishFormat)).toBe("92.5%");
    expect(formatPercentage(92.46, "en-GB", englishFormat)).toBe("92.5%");
    expect(formatPercentage(100, "en-GB", englishFormat)).toBe("100%");
    expect(formatPercentage(18, "pl-PL", polishFormat)).toBe("18%");
    expect(formatPercentage(92.5, "pl-PL", polishFormat)).toBe("92,5%");
  });
});

describe("formatListened", () => {
  it.each([
    [0, "0s"],
    [42, "42s"],
    [59.4, "59s"],
    [120, "2m"],
    [368, "6m 8s"],
    [3600, "1h 0m"],
    [3662, "1h 1m 2s"],
  ])("formats %s seconds as %s", (seconds, expectedText) => {
    expect(formatListened(seconds, englishFormat)).toBe(expectedText);
    expect(formatListened(seconds, polishFormat)).toBe(expectedText);
  });
});

describe("ICU message formatting", () => {
  it("interpolates named arguments", () => {
    expect(englishFormat("blockedUntil", { date: "20 Jun 2027" })).toBe("Blocked until 20 Jun 2027");
    expect(polishFormat("blockedUntil", { date: "20 cze 2027" })).toBe("Zablokowane do 20 cze 2027");
  });

  it("pluralizes daily attempt and play counts in English", () => {
    expect(englishFormat("dailyCounts", { attempts: 1, plays: 2 })).toBe("1 attempt · 2 plays");
    expect(englishFormat("dailyCounts", { attempts: 2, plays: 1 })).toBe("2 attempts · 1 play");
    expect(englishFormat("dailyCounts", { attempts: 0, plays: 0 })).toBe("0 attempts · 0 plays");
  });

  it("uses Polish plural forms for daily counts", () => {
    expect(polishFormat("dailyCounts", { attempts: 1, plays: 1 })).toBe("1 próba · 1 odtworzenie");
    expect(polishFormat("dailyCounts", { attempts: 2, plays: 2 })).toBe("2 próby · 2 odtworzenia");
    expect(polishFormat("dailyCounts", { attempts: 5, plays: 5 })).toBe("5 prób · 5 odtworzeń");
    expect(polishFormat("dailyCounts", { attempts: 22, plays: 0 })).toBe("22 próby · 0 odtworzeń");
  });

  it("pluralizes duration units in both languages", () => {
    expect(formatDuration(toMilliseconds({ amount: 1, unit: "w" }), englishFormat)).toBe("1 week");
    expect(formatDuration(toMilliseconds({ amount: 2, unit: "w" }), englishFormat)).toBe("2 weeks");
    expect(formatDuration(toMilliseconds({ amount: 1, unit: "w" }), polishFormat)).toBe("1 tydzień");
    expect(formatDuration(toMilliseconds({ amount: 2, unit: "w" }), polishFormat)).toBe("2 tygodnie");
    expect(formatDuration(toMilliseconds({ amount: 5, unit: "w" }), polishFormat)).toBe("5 tygodni");
    expect(formatDuration(toMilliseconds({ amount: 1, unit: "mo" }), polishFormat)).toBe("1 miesiąc");
    expect(formatDuration(toMilliseconds({ amount: 3, unit: "mo" }), polishFormat)).toBe("3 miesiące");
    expect(formatDuration(toMilliseconds({ amount: 6, unit: "mo" }), polishFormat)).toBe("6 miesięcy");
    expect(formatDuration(toMilliseconds({ amount: 1, unit: "d" }), polishFormat)).toBe("1 dzień");
    expect(formatDuration(toMilliseconds({ amount: 2, unit: "d" }), polishFormat)).toBe("2 dni");
    expect(formatDuration(toMilliseconds({ amount: 1, unit: "h" }), polishFormat)).toBe("1 godzina");
    expect(formatDuration(toMilliseconds({ amount: 4, unit: "h" }), polishFormat)).toBe("4 godziny");
    expect(formatDuration(toMilliseconds({ amount: 8, unit: "h" }), polishFormat)).toBe("8 godzin");
  });
});

describe("rule summaries", () => {
  it("formats the threshold and window limit by locale", () => {
    expect(formatThreshold(80, englishFormat)).toBe("80% heard");
    expect(formatThreshold(80, polishFormat)).toBe("80% odsłuchania");
    expect(formatWindowLimit(2, toMilliseconds({ amount: 1, unit: "mo" }), englishFormat)).toBe("2 per 1 month");
    expect(formatWindowLimit(2, toMilliseconds({ amount: 1, unit: "mo" }), polishFormat)).toBe("2 na 1 miesiąc");
    expect(formatWindowLimit(1, toMilliseconds({ amount: 2, unit: "w" }), englishFormat)).toBe("1 per 2 weeks");
    expect(formatWindowLimit(1, toMilliseconds({ amount: 2, unit: "w" }), polishFormat)).toBe("1 na 2 tygodnie");
  });
});
