import { IntlMessageFormat } from "intl-messageformat";
import type { MessageKey } from "../shared/i18n";
import { type DurationUnit, fromMilliseconds } from "./duration";
import { dayFromTimestamp } from "./statistics";

type SupportedLanguage = "en" | "pl";
type Locale = "en-GB" | "pl-PL";
type LocaleSettings = { language: SupportedLanguage; locale: Locale };
type MessageValue = string | number;
type MessageValues = Record<string, MessageValue>;
type FormatMessage = (key: MessageKey, values?: MessageValues) => string;
type MessageTemplate = (key: MessageKey) => string;

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;

const DURATION_MESSAGE_KEYS: Record<DurationUnit, MessageKey> = {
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

export function createMessageFormatter(locale: Locale, template: MessageTemplate): FormatMessage {
  const formatters = new Map<MessageKey, IntlMessageFormat>();

  return (key, values) => {
    let formatter = formatters.get(key);

    if (formatter === undefined) {
      formatter = new IntlMessageFormat(template(key), locale);
      formatters.set(key, formatter);
    }

    const formatted = formatter.format(values);

    if (typeof formatted === "string") {
      return formatted;
    }

    if (Array.isArray(formatted)) {
      return formatted.join("");
    }

    return "";
  };
}

export function joinLocalized(parts: readonly string[], format: FormatMessage): string {
  return parts.reduce((joined, part) => (joined === "" ? part : format("listJoin", { first: joined, rest: part })), "");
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

export function formatPercentage(percentage: number, locale: Locale, format: FormatMessage): string {
  const formattedPercentage = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(percentage);

  return format("percentValue", { value: formattedPercentage });
}

export function formatListened(listenedSeconds: number, format: FormatMessage): string {
  const totalSeconds = Math.round(listenedSeconds);

  if (totalSeconds < SECONDS_PER_MINUTE) {
    return format("listenedSeconds", { seconds: totalSeconds });
  }

  const hours = Math.floor(totalSeconds / SECONDS_PER_HOUR);
  const minutes = Math.floor((totalSeconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  const seconds = totalSeconds % SECONDS_PER_MINUTE;

  if (hours > 0 && seconds > 0) {
    return format("listenedHoursMinutesSeconds", { hours, minutes, seconds });
  }

  if (hours > 0) {
    return format("listenedHoursMinutes", { hours, minutes });
  }

  if (seconds > 0) {
    return format("listenedMinutesSeconds", { minutes, seconds });
  }

  return format("listenedMinutes", { minutes });
}

function dateFromDay(day: string): Date {
  return new Date(`${day}T12:00:00`);
}

export function formatDayDate(day: string, locale: Locale): string {
  return formatFullDate(dateFromDay(day).getTime(), locale);
}

export function formatDayList(days: readonly string[], locale: Locale, format: FormatMessage): string {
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
      format,
    );
  }

  const monthYear = new Intl.DateTimeFormat(locale, { month: "short", year: "numeric" }).format(firstDate);
  const dayNumbers = joinLocalized(
    dates.map((date) => String(date.getDate())),
    format,
  );

  return format("dayListMonth", { days: dayNumbers, monthYear });
}

export function formatDayLabel(timestamp: number, now: number, locale: Locale, format: FormatMessage): string {
  const dayKey = dayFromTimestamp(timestamp);
  const todayKey = dayFromTimestamp(now);
  const yesterdayDate = new Date(now);
  const formattedDate = formatFullDate(timestamp, locale);

  yesterdayDate.setDate(yesterdayDate.getDate() - 1);

  if (dayKey === todayKey) {
    return format("dayLabelFormat", { relative: format("today"), date: formattedDate });
  }

  if (dayKey === dayFromTimestamp(yesterdayDate.getTime())) {
    return format("dayLabelFormat", { relative: format("yesterday"), date: formattedDate });
  }

  return formattedDate;
}

export function formatDuration(milliseconds: number, format: FormatMessage): string {
  const duration = fromMilliseconds(milliseconds);

  return format(DURATION_MESSAGE_KEYS[duration.unit], { count: duration.amount });
}

export function formatWindowLimit(windowCount: number, windowMs: number, format: FormatMessage): string {
  return format("factWindowValue", { count: windowCount, duration: formatDuration(windowMs, format) });
}

export function formatThreshold(thresholdPercentage: number, format: FormatMessage): string {
  return format("factThresholdValue", { value: thresholdPercentage });
}
