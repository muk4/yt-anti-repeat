import { isFiniteNumber, isRecord } from "./guards";

export type BanScope = "track" | "channel";

export type Ban = {
  scope: BanScope;
  target: string;
  createdAt: number;
  expiresAt: number;
};

export type BansByTarget = Record<string, Ban>;

type NewBan = {
  scope: BanScope;
  target: string;
  createdAt: number;
};

type BanLookup = {
  bansByTarget: BansByTarget;
  videoId: string;
  channelId: string;
  now: number;
};

const BAN_DURATION_MONTHS = 6;

const daysInMonth = (year: number, month: number): number => new Date(year, month + 1, 0).getDate();

const addCalendarMonths = (timestamp: number, months: number): number => {
  const sourceDate = new Date(timestamp);
  const targetYear = sourceDate.getFullYear();
  const targetMonth = sourceDate.getMonth() + months;
  const targetDay = Math.min(sourceDate.getDate(), daysInMonth(targetYear, targetMonth));

  return new Date(
    targetYear,
    targetMonth,
    targetDay,
    sourceDate.getHours(),
    sourceDate.getMinutes(),
    sourceDate.getSeconds(),
    sourceDate.getMilliseconds(),
  ).getTime();
};

export const banExpiresAt = (createdAt: number): number => addCalendarMonths(createdAt, BAN_DURATION_MONTHS);

export const createBan = ({ scope, target, createdAt }: NewBan): Ban => ({ scope, target, createdAt, expiresAt: banExpiresAt(createdAt) });

export const isBanActive = (ban: Ban | undefined, now: number): ban is Ban => ban !== undefined && now < ban.expiresAt;

export const activeBanForTarget = (bansByTarget: BansByTarget, target: string, now: number): Ban | undefined => {
  const ban = bansByTarget[target];

  return isBanActive(ban, now) ? ban : undefined;
};

export const findActiveBan = ({ bansByTarget, videoId, channelId, now }: BanLookup): Ban | undefined => {
  const trackBan = activeBanForTarget(bansByTarget, videoId, now);

  if (trackBan !== undefined) {
    return trackBan;
  }

  if (channelId === "") {
    return undefined;
  }

  return activeBanForTarget(bansByTarget, channelId, now);
};

export const pruneExpiredBans = (bansByTarget: BansByTarget, now: number): BansByTarget => {
  const activeBans: BansByTarget = {};

  for (const [target, ban] of Object.entries(bansByTarget)) {
    if (isBanActive(ban, now)) {
      activeBans[target] = ban;
    }
  }

  return activeBans;
};

const isBanScope = (value: unknown): value is BanScope => value === "track" || value === "channel";

export const isBan = (value: unknown): value is Ban => {
  if (!isRecord(value)) {
    return false;
  }

  const { scope, target, createdAt, expiresAt } = value;

  return isBanScope(scope) && typeof target === "string" && target !== "" && isFiniteNumber(createdAt) && isFiniteNumber(expiresAt);
};

const readBan = (target: string, value: unknown): Ban | undefined => (isBan(value) && value.target === target ? value : undefined);

export const validateBans = (value: unknown): BansByTarget => {
  if (!isRecord(value)) {
    return {};
  }

  const bansByTarget: BansByTarget = {};

  for (const [target, storedBan] of Object.entries(value)) {
    const ban = readBan(target, storedBan);

    if (ban !== undefined) {
      bansByTarget[target] = ban;
    }
  }

  return bansByTarget;
};
