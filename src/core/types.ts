import type { Info, Reply } from "../native/NativeQwick";

/** scanUrl: where this ad's own QR code leads. Missing in answers of an older panel, which has one for the whole campaign. */
export type Video = { id: string; url: string; scanUrl?: string | null };
export type Campaign = { campaignId: string; name: string; endsAt: number; scanUrl: string | null; videos: Video[] };
export type Play = { campaignId: string; videoId: string; at: number; count: number };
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
  download(url: string, name: string): Promise<void>;
  removeVideo(name: string): Promise<void>;
}
