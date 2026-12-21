import { describe, expect, it } from "vitest";
import englishMessages from "../_locales/en/messages.json";
import polishMessages from "../_locales/pl/messages.json";
import { toMilliseconds } from "../src/core/duration";
import {
  formatClockTime,
  formatDayDate,
  formatDayLabel,
  formatDayList,
  formatDuration,
  formatExpiryDate,
  formatFullDate,
  formatListened,
  formatPercentage,
  formatPlural,
  formatThreshold,
  formatWindowLimit,
  joinLocalized,
  resolveLocale,
  type Translate,
} from "../src/core/formatting";

function toSubstitutions(substitutions: string | string[] | undefined): string[] {
  if (substitutions === undefined) {
    return [];
  }

  if (typeof substitutions === "string") {
    return [substitutions];
  }

  return substitutions;
}

function createTranslate(messages: Record<string, { message: string }>): Translate {
  return (key, substitutions) => {
    const template = messages[key]?.message ?? "";

    return toSubstitutions(substitutions).reduce((text, value, index) => text.replaceAll(`$${index + 1}`, value), template);
  };
}

const english = createTranslate(englishMessages);
const polish = createTranslate(polishMessages);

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

    expect(formatDayList(days, "en-GB", english)).toBe("17, 19, 20 Dec 2026");
    expect(formatDayList(days, "pl-PL", polish)).toBe("17, 19, 20 gru 2026");
  });

  it("lists full dates when months or years differ", () => {
    const days = ["2026-12-30", "2027-01-02"];

    expect(formatDayList(days, "en-GB", english)).toBe("30 Dec 2026, 2 Jan 2027");
    expect(formatDayList(days, "pl-PL", polish)).toBe("30 gru 2026, 2 sty 2027");
  });

  it("returns an empty string for no days", () => {
    expect(formatDayList([], "en-GB", english)).toBe("");
  });

  it("joins lists with the locale separator", () => {
    expect(joinLocalized(["17", "19", "20"], english)).toBe("17, 19, 20");
    expect(joinLocalized(["Odstęp 2", "Limit okna 1"], polish)).toBe("Odstęp 2, Limit okna 1");
    expect(joinLocalized([], english)).toBe("");
  });
});

describe("formatDayLabel", () => {
  const now = new Date(2026, 11, 20, 22, 0).getTime();

  it("prefixes today and yesterday in the active language", () => {
    const today = new Date(2026, 11, 20, 21, 14).getTime();
    const yesterday = new Date(2026, 11, 19, 23, 58).getTime();

    expect(formatDayLabel(today, now, "en-GB", english)).toBe("Today · 20 Dec 2026");
    expect(formatDayLabel(yesterday, now, "en-GB", english)).toBe("Yesterday · 19 Dec 2026");
    expect(formatDayLabel(today, now, "pl-PL", polish)).toBe("Dziś · 20 gru 2026");
    expect(formatDayLabel(yesterday, now, "pl-PL", polish)).toBe("Wczoraj · 19 gru 2026");
  });

  it("shows only the date for older days", () => {
    const older = new Date(2026, 11, 17, 9, 0).getTime();

    expect(formatDayLabel(older, now, "en-GB", english)).toBe("17 Dec 2026");
    expect(formatDayLabel(older, now, "pl-PL", polish)).toBe("17 gru 2026");
  });
});

describe("formatPercentage", () => {
  it("keeps at most one decimal and follows the locale", () => {
    expect(formatPercentage(92.5, "en-GB", english)).toBe("92.5%");
    expect(formatPercentage(92.46, "en-GB", english)).toBe("92.5%");
    expect(formatPercentage(100, "en-GB", english)).toBe("100%");
    expect(formatPercentage(18, "pl-PL", polish)).toBe("18%");
    expect(formatPercentage(92.5, "pl-PL", polish)).toBe("92,5%");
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
    expect(formatListened(seconds, english)).toBe(expectedText);
    expect(formatListened(seconds, polish)).toBe(expectedText);
  });
});

describe("formatPlural", () => {
  it("uses English singular and plural forms", () => {
    expect(formatPlural("attemptCount", 1, "en-GB", english)).toBe("1 attempt");
    expect(formatPlural("attemptCount", 2, "en-GB", english)).toBe("2 attempts");
    expect(formatPlural("playCount", 1, "en-GB", english)).toBe("1 play");
    expect(formatPlural("playCount", 0, "en-GB", english)).toBe("0 plays");
  });

  it("uses Polish plural forms", () => {
    expect(formatPlural("attemptCount", 1, "pl-PL", polish)).toBe("1 próba");
    expect(formatPlural("attemptCount", 2, "pl-PL", polish)).toBe("2 próby");
    expect(formatPlural("attemptCount", 5, "pl-PL", polish)).toBe("5 prób");
    expect(formatPlural("playCount", 1, "pl-PL", polish)).toBe("1 odtworzenie");
    expect(formatPlural("playCount", 2, "pl-PL", polish)).toBe("2 odtworzenia");
    expect(formatPlural("playCount", 5, "pl-PL", polish)).toBe("5 odtworzeń");
  });

  it("pluralizes duration units in both languages", () => {
    expect(formatDuration(toMilliseconds({ amount: 1, unit: "w" }), "en-GB", english)).toBe("1 week");
    expect(formatDuration(toMilliseconds({ amount: 2, unit: "w" }), "en-GB", english)).toBe("2 weeks");
    expect(formatDuration(toMilliseconds({ amount: 1, unit: "w" }), "pl-PL", polish)).toBe("1 tydzień");
    expect(formatDuration(toMilliseconds({ amount: 2, unit: "w" }), "pl-PL", polish)).toBe("2 tygodnie");
    expect(formatDuration(toMilliseconds({ amount: 5, unit: "w" }), "pl-PL", polish)).toBe("5 tygodni");
    expect(formatDuration(toMilliseconds({ amount: 1, unit: "mo" }), "pl-PL", polish)).toBe("1 miesiąc");
    expect(formatDuration(toMilliseconds({ amount: 3, unit: "mo" }), "pl-PL", polish)).toBe("3 miesiące");
    expect(formatDuration(toMilliseconds({ amount: 6, unit: "mo" }), "pl-PL", polish)).toBe("6 miesięcy");
    expect(formatDuration(toMilliseconds({ amount: 1, unit: "d" }), "pl-PL", polish)).toBe("1 dzień");
    expect(formatDuration(toMilliseconds({ amount: 2, unit: "d" }), "pl-PL", polish)).toBe("2 dni");
    expect(formatDuration(toMilliseconds({ amount: 1, unit: "h" }), "pl-PL", polish)).toBe("1 godzina");
    expect(formatDuration(toMilliseconds({ amount: 4, unit: "h" }), "pl-PL", polish)).toBe("4 godziny");
    expect(formatDuration(toMilliseconds({ amount: 8, unit: "h" }), "pl-PL", polish)).toBe("8 godzin");
  });
});

describe("rule summaries", () => {
  it("formats the threshold and window limit by locale", () => {
    expect(formatThreshold(80, english)).toBe("80% heard");
    expect(formatThreshold(80, polish)).toBe("80% odsłuchania");
    expect(formatWindowLimit(2, toMilliseconds({ amount: 1, unit: "mo" }), "en-GB", english)).toBe("2 per 1 month");
    expect(formatWindowLimit(2, toMilliseconds({ amount: 1, unit: "mo" }), "pl-PL", polish)).toBe("2 na 1 miesiąc");
    expect(formatWindowLimit(1, toMilliseconds({ amount: 2, unit: "w" }), "en-GB", english)).toBe("1 per 2 weeks");
    expect(formatWindowLimit(1, toMilliseconds({ amount: 2, unit: "w" }), "pl-PL", polish)).toBe("1 na 2 tygodnie");
  });
});
