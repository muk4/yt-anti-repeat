import { isFiniteNumber, isRecord } from "./guards";

export type Settings = {
  enabled: boolean;
  thresholdPercentage: number;
  cooldownMs: number;
  windowCount: number;
  windowMs: number;
  maxSkipAttempts: number;
};

export type NumberSetting = Exclude<keyof Settings, "enabled">;

export type NumberRange = {
  min: number;
  max: number;
};

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const SETTINGS_LIMITS: Record<NumberSetting, NumberRange> = {
  thresholdPercentage: { min: 1, max: 100 },
  cooldownMs: { min: 0, max: Number.MAX_SAFE_INTEGER },
  windowCount: { min: 1, max: Number.MAX_SAFE_INTEGER },
  windowMs: { min: 1, max: Number.MAX_SAFE_INTEGER },
  maxSkipAttempts: { min: 1, max: Number.MAX_SAFE_INTEGER },
};

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  thresholdPercentage: 80,
  cooldownMs: 48 * HOUR_MS,
  windowCount: 1,
  windowMs: 14 * DAY_MS,
  maxSkipAttempts: 3,
};

const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";

const isPercent = (value: unknown): value is number =>
  isFiniteNumber(value) && value >= SETTINGS_LIMITS.thresholdPercentage.min && value <= SETTINGS_LIMITS.thresholdPercentage.max;

const isNonNegativeNumber = (value: unknown): value is number => isFiniteNumber(value) && value >= SETTINGS_LIMITS.cooldownMs.min;

const isPositiveNumber = (value: unknown): value is number => isFiniteNumber(value) && value >= SETTINGS_LIMITS.windowMs.min;

const isPositiveCount = (value: unknown): value is number =>
  isFiniteNumber(value) && Number.isInteger(value) && value >= SETTINGS_LIMITS.windowCount.min;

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

export const parseSettingsNumber = (rawValue: string, { min, max }: NumberRange): number | undefined => {
  const trimmedValue = rawValue.trim();
  const value = Number(trimmedValue);

  if (trimmedValue === "" || !Number.isInteger(value) || value < min || value > max) {
    return undefined;
  }

  return value;
};

export const settingsChange = <Field extends keyof Settings>(field: Field, value: Settings[Field]): Partial<Settings> => ({
  [field]: value,
});
