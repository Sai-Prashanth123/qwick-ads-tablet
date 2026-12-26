import type { Info, Reply } from "../native/NativeQwick";

/** scanUrl: where this ad's own QR code leads. Missing in answers of an older panel, which has one for the whole campaign. */
export type Video = { id: string; url: string; scanUrl?: string | null };
export type Campaign = { campaignId: string; name: string; endsAt: number; scanUrl: string | null; videos: Video[] };
export type Play = { campaignId: string; videoId: string; at: number; count: number };
/** How one ad arrived on this tablet. Times are the server's; 0 means not yet. */
export type AdTime = {
  campaignId: string; videoId: string;
  /** The download began, was complete, and the ad was first on the screen. startedAt stays 0 when the video was already here for another campaign. */
  startedAt: number; gotAt: number; shownAt: number;
  bytes: number; tries: number;
  /** The last thing that went wrong, one of the codes in PROBLEMS, and whether it still does. */
  problem: string; failing: boolean;
  /** Another ad was on the screen when this one was ready, so it had to wait for its end. */
  busy: boolean;
  /** It was here before the app kept these times. */
  before: boolean;
};
export type Ad = { campaignId: string; name: string; videoId: string; scanUrl: string | null };

/** What the engine needs from the tablet. The tests use a made-up tablet. */
export interface Device {
  readonly about: { apiUrl: string; appVersion: string; model: string; androidVersion: string };
  now(): number;
  uuid(): string;
  random(): number;
  info(): Promise<Info>;
  post(url: string, body: string, key: string): Promise<Reply>;
  get(url: string): Promise<Reply>;
  read(name: string): Promise<string>;
  write(name: string, text: string): Promise<void>;
  videos(): Promise<string[]>;
  /** Gives the size of the file in bytes. */
  download(url: string, name: string): Promise<number | void>;
  removeVideo(name: string): Promise<void>;
}
