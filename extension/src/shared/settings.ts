export type Settings = {
  enabled: boolean;
  thresholdPercentage: number;
  cooldownMs: number;
  windowCount: number;
  windowMs: number;
  maxSkipAttempts: number;
};

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  thresholdPercentage: 80,
  cooldownMs: 48 * HOUR_MS,
  windowCount: 1,
  windowMs: 14 * DAY_MS,
  maxSkipAttempts: 3,
};

const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

const isPercent = (value: unknown): value is number => isNumber(value) && value >= 1 && value <= 100;

const isNonNegativeNumber = (value: unknown): value is number => isNumber(value) && value >= 0;

const isPositiveNumber = (value: unknown): value is number => isNumber(value) && value > 0;

const isCount = (value: unknown): value is number => isNumber(value) && Number.isInteger(value) && value >= 1;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const pick = <T>(value: unknown, accept: (candidate: unknown) => candidate is T, fallback: T): T => (accept(value) ? value : fallback);

export const validateSettings = (raw: unknown): Settings => {
  const fields = isRecord(raw) ? raw : {};

  return {
    enabled: pick(fields.enabled, isBoolean, DEFAULT_SETTINGS.enabled),
    thresholdPercentage: pick(fields.thresholdPercentage, isPercent, DEFAULT_SETTINGS.thresholdPercentage),
    cooldownMs: pick(fields.cooldownMs, isNonNegativeNumber, DEFAULT_SETTINGS.cooldownMs),
    windowCount: pick(fields.windowCount, isCount, DEFAULT_SETTINGS.windowCount),
    windowMs: pick(fields.windowMs, isPositiveNumber, DEFAULT_SETTINGS.windowMs),
    maxSkipAttempts: pick(fields.maxSkipAttempts, isCount, DEFAULT_SETTINGS.maxSkipAttempts),
  };
};
