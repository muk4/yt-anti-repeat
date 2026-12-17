import { isRecord } from "../core/guards";

export type CurrentTrack = {
  videoId: string;
  channelId: string;
  title: string;
};

export const CURRENT_TRACK_MESSAGE = "yt-anti-repeat:current-track";
export const CLEAR_CURRENT_TRACK_MESSAGE = "yt-anti-repeat:clear-current-track";

export function isCurrentTrack(value: unknown): value is CurrentTrack {
  return (
    isRecord(value) &&
    typeof value.videoId === "string" &&
    value.videoId !== "" &&
    typeof value.channelId === "string" &&
    typeof value.title === "string"
  );
}

export function isCurrentTrackMessage(value: unknown): value is { kind: typeof CURRENT_TRACK_MESSAGE; track: CurrentTrack } {
  return isRecord(value) && value.kind === CURRENT_TRACK_MESSAGE && isCurrentTrack(value.track);
}

export function isClearCurrentTrackMessage(value: unknown): value is { kind: typeof CLEAR_CURRENT_TRACK_MESSAGE } {
  return isRecord(value) && value.kind === CLEAR_CURRENT_TRACK_MESSAGE;
}
