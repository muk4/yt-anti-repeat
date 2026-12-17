import { isRecord } from "../core/guards";

export type CurrentTrack = {
  videoId: string;
  channelId: string;
  title: string;
};

export const CURRENT_TRACK_MESSAGE = "yt-anti-repeat:current-track";
export const CLEAR_CURRENT_TRACK_MESSAGE = "yt-anti-repeat:clear-current-track";

export const isCurrentTrack = (value: unknown): value is CurrentTrack =>
  isRecord(value) &&
  typeof value.videoId === "string" &&
  value.videoId !== "" &&
  typeof value.channelId === "string" &&
  typeof value.title === "string";

export const isCurrentTrackMessage = (value: unknown): value is { kind: typeof CURRENT_TRACK_MESSAGE; track: CurrentTrack } =>
  isRecord(value) && value.kind === CURRENT_TRACK_MESSAGE && isCurrentTrack(value.track);

export const isClearCurrentTrackMessage = (value: unknown): value is { kind: typeof CLEAR_CURRENT_TRACK_MESSAGE } =>
  isRecord(value) && value.kind === CLEAR_CURRENT_TRACK_MESSAGE;
