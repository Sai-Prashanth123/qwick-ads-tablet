import type { Info, Reply } from "../native/NativeQwick";

export type Video = { id: string; url: string };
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
  read(name: string): Promise<string>;
  write(name: string, text: string): Promise<void>;
  videos(): Promise<string[]>;
  download(url: string, name: string): Promise<void>;
  removeVideo(name: string): Promise<void>;
}
