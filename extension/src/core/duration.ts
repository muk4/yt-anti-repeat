const HOUR_MS = 60 * 60 * 1000;
const DAY_HOURS = 24;
const WEEK_HOURS = 7 * DAY_HOURS;
const MONTH_HOURS = 30 * DAY_HOURS;

export type DurationUnit = "h" | "d" | "w" | "mo";

export type Duration = {
  amount: number;
  unit: DurationUnit;
};

const DURATION_UNITS: readonly DurationUnit[] = ["h", "d", "w", "mo"];

const HOURS_PER_UNIT: Record<DurationUnit, number> = {
  h: 1,
  d: DAY_HOURS,
  w: WEEK_HOURS,
  mo: MONTH_HOURS,
};

function unitMilliseconds(unit: DurationUnit): number {
  return HOURS_PER_UNIT[unit] * HOUR_MS;
}

function isWholeUnit(milliseconds: number, unit: DurationUnit): boolean {
  return milliseconds >= unitMilliseconds(unit) && milliseconds % unitMilliseconds(unit) === 0;
}

export function isDurationUnit(value: unknown): value is DurationUnit {
  return value === "h" || value === "d" || value === "w" || value === "mo";
}

export function toMilliseconds({ amount, unit }: Duration): number {
  return amount * unitMilliseconds(unit);
}

export function fromMilliseconds(milliseconds: number): Duration {
  const unit = [...DURATION_UNITS].reverse().find((candidate) => isWholeUnit(milliseconds, candidate));

  if (unit === undefined) {
    return { amount: milliseconds / HOUR_MS, unit: "h" };
  }

  return { amount: milliseconds / unitMilliseconds(unit), unit };
}
