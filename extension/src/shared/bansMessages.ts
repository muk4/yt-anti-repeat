import { type Ban, type BansByTarget, isBan, validateBans } from "../core/bans";
import { isRecord } from "../core/guards";

export const LOAD_BANS_MESSAGE = "yt-anti-repeat:load-bans";
export const SAVE_BAN_MESSAGE = "yt-anti-repeat:save-ban";

export type BansRequest = { kind: typeof LOAD_BANS_MESSAGE } | { kind: typeof SAVE_BAN_MESSAGE; ban: Ban };

export type BansResponse = { bansByTarget: BansByTarget };

export const isBansRequest = (value: unknown): value is BansRequest => {
  if (!isRecord(value)) {
    return false;
  }

  if (value.kind === LOAD_BANS_MESSAGE) {
    return true;
  }

  return value.kind === SAVE_BAN_MESSAGE && isBan(value.ban);
};

const isBansResponse = (value: unknown): value is BansResponse => isRecord(value) && isRecord(value.bansByTarget);

const requestBansByTarget = async (request: BansRequest): Promise<BansByTarget> => {
  const response: unknown = await chrome.runtime.sendMessage(request).catch(() => undefined);

  return isBansResponse(response) ? validateBans(response.bansByTarget) : {};
};

export const requestBans = (): Promise<BansByTarget> => requestBansByTarget({ kind: LOAD_BANS_MESSAGE });

export const requestBan = (ban: Ban): Promise<BansByTarget> => requestBansByTarget({ kind: SAVE_BAN_MESSAGE, ban });
