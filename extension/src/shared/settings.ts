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

const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

const isPercent = (value: unknown): value is number => isFiniteNumber(value) && value >= 1 && value <= 100;

const isNonNegativeNumber = (value: unknown): value is number => isFiniteNumber(value) && value >= 0;

const isPositiveNumber = (value: unknown): value is number => isFiniteNumber(value) && value > 0;

const isPositiveCount = (value: unknown): value is number => isFiniteNumber(value) && Number.isInteger(value) && value >= 1;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const pickValid = <T>(value: unknown, isValid: (candidate: unknown) => candidate is T, defaultValue: T): T => (isValid(value) ? value : defaultValue);

export const validateSettings = (rawSettings: unknown): Settings => {
  const fields = isRecord(rawSettings) ? rawSettings : {};

  return {
    enabled: pickValid(fields.enabled, isBoolean, DEFAULT_SETTINGS.enabled),
    thresholdPercentage: pickValid(fields.thresholdPercentage, isPercent, DEFAULT_SETTINGS.thresholdPercentage),
    cooldownMs: pickValid(fields.cooldownMs, isNonNegativeNumber, DEFAULT_SETTINGS.cooldownMs),
    windowCount: pickValid(fields.windowCount, isPositiveCount, DEFAULT_SETTINGS.windowCount),
    windowMs: pickValid(fields.windowMs, isPositiveNumber, DEFAULT_SETTINGS.windowMs),
    maxSkipAttempts: pickValid(fields.maxSkipAttempts, isPositiveCount, DEFAULT_SETTINGS.maxSkipAttempts),
  };
};
