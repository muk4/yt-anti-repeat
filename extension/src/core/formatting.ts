import type { MessageKey } from "../shared/i18n";
import { type DurationUnit, fromMilliseconds } from "./duration";
import { dayFromTimestamp } from "./statistics";

type SupportedLanguage = "en" | "pl";
type Locale = "en-GB" | "pl-PL";
export type Translate = (key: MessageKey, substitutions?: string | string[]) => string;
type PluralBase = "durationHour" | "durationDay" | "durationWeek" | "durationMonth" | "attemptCount" | "playCount";

type PluralCategory = "one" | "few" | "many" | "other";
type LocaleSettings = { language: SupportedLanguage; locale: Locale };

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;

const PLURAL_CATEGORY_BY_RULE: Record<string, PluralCategory> = {
  one: "one",
  few: "few",
  many: "many",
};

const PLURAL_KEYS: Record<PluralBase, Record<PluralCategory, MessageKey>> = {
  durationHour: { one: "durationHourOne", few: "durationHourFew", many: "durationHourMany", other: "durationHourOther" },
  durationDay: { one: "durationDayOne", few: "durationDayFew", many: "durationDayMany", other: "durationDayOther" },
  durationWeek: { one: "durationWeekOne", few: "durationWeekFew", many: "durationWeekMany", other: "durationWeekOther" },
  durationMonth: { one: "durationMonthOne", few: "durationMonthFew", many: "durationMonthMany", other: "durationMonthOther" },
  attemptCount: { one: "attemptCountOne", few: "attemptCountFew", many: "attemptCountMany", other: "attemptCountOther" },
  playCount: { one: "playCountOne", few: "playCountFew", many: "playCountMany", other: "playCountOther" },
};

const DURATION_PLURAL_BASE: Record<DurationUnit, PluralBase> = {
  h: "durationHour",
  d: "durationDay",
  w: "durationWeek",
  mo: "durationMonth",
};

export function resolveLocale(uiLanguage: string): LocaleSettings {
  if (uiLanguage.toLowerCase().startsWith("pl")) {
    return { language: "pl", locale: "pl-PL" };
  }

  return { language: "en", locale: "en-GB" };
}

export function joinLocalized(parts: readonly string[], translate: Translate): string {
  return parts.reduce((joined, part) => (joined === "" ? part : translate("listJoin", [joined, part])), "");
}

export function formatFullDate(timestamp: number, locale: Locale): string {
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" }).format(new Date(timestamp));
}

export function formatClockTime(timestamp: number, locale: Locale): string {
  return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(timestamp));
}

export function formatExpiryDate(timestamp: number, locale: Locale): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(timestamp));
}

export function formatPercentage(percentage: number, locale: Locale, translate: Translate): string {
  const formattedPercentage = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(percentage);

  return translate("percentValue", formattedPercentage);
}

export function formatListened(listenedSeconds: number, translate: Translate): string {
  const totalSeconds = Math.round(listenedSeconds);

  if (totalSeconds < SECONDS_PER_MINUTE) {
    return translate("listenedSeconds", String(totalSeconds));
  }

  const hours = Math.floor(totalSeconds / SECONDS_PER_HOUR);
  const minutes = Math.floor((totalSeconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  const seconds = totalSeconds % SECONDS_PER_MINUTE;

  if (hours > 0 && seconds > 0) {
    return translate("listenedHoursMinutesSeconds", [String(hours), String(minutes), String(seconds)]);
  }

  if (hours > 0) {
    return translate("listenedHoursMinutes", [String(hours), String(minutes)]);
  }

  if (seconds > 0) {
    return translate("listenedMinutesSeconds", [String(minutes), String(seconds)]);
  }

  return translate("listenedMinutes", String(minutes));
}

function dateFromDay(day: string): Date {
  return new Date(`${day}T12:00:00`);
}

export function formatDayDate(day: string, locale: Locale): string {
  return formatFullDate(dateFromDay(day).getTime(), locale);
}

export function formatDayList(days: readonly string[], locale: Locale, translate: Translate): string {
  if (days.length === 0) {
    return "";
  }

  const dates = days.map(dateFromDay);
  const firstDate = dates[0];

  if (firstDate === undefined) {
    return "";
  }

  const isSameMonthAndYear = dates.every((date) => date.getFullYear() === firstDate.getFullYear() && date.getMonth() === firstDate.getMonth());

  if (!isSameMonthAndYear) {
    return joinLocalized(
      dates.map((date) => formatFullDate(date.getTime(), locale)),
      translate,
    );
  }

  const monthYear = new Intl.DateTimeFormat(locale, { month: "short", year: "numeric" }).format(firstDate);
  const dayNumbers = joinLocalized(
    dates.map((date) => String(date.getDate())),
    translate,
  );

  return translate("dayListMonth", [dayNumbers, monthYear]);
}

export function formatDayLabel(timestamp: number, now: number, locale: Locale, translate: Translate): string {
  const dayKey = dayFromTimestamp(timestamp);
  const todayKey = dayFromTimestamp(now);
  const yesterdayDate = new Date(now);
  const formattedDate = formatFullDate(timestamp, locale);

  yesterdayDate.setDate(yesterdayDate.getDate() - 1);

  if (dayKey === todayKey) {
    return translate("dayLabelFormat", [translate("today"), formattedDate]);
  }

  if (dayKey === dayFromTimestamp(yesterdayDate.getTime())) {
    return translate("dayLabelFormat", [translate("yesterday"), formattedDate]);
  }

  return formattedDate;
}

function pluralKey(base: PluralBase, count: number, locale: Locale): MessageKey {
  const rule = new Intl.PluralRules(locale).select(count);
  const category = PLURAL_CATEGORY_BY_RULE[rule] ?? "other";

  return PLURAL_KEYS[base][category];
}

export function formatPlural(base: PluralBase, count: number, locale: Locale, translate: Translate): string {
  return translate(pluralKey(base, count, locale), String(count));
}

export function formatDuration(milliseconds: number, locale: Locale, translate: Translate): string {
  const duration = fromMilliseconds(milliseconds);

  return formatPlural(DURATION_PLURAL_BASE[duration.unit], duration.amount, locale, translate);
}

export function formatWindowLimit(windowCount: number, windowMs: number, locale: Locale, translate: Translate): string {
  return translate("factWindowValue", [String(windowCount), formatDuration(windowMs, locale, translate)]);
}

export function formatThreshold(thresholdPercentage: number, translate: Translate): string {
  return translate("factThresholdValue", String(thresholdPercentage));
}
