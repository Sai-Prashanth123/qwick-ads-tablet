import type { Ad, Campaign } from "./types";

/** The link inside an ad's QR code. It names the ad and the tablet, so the panel can say which ad was scanned and in which cab. */
export const adLink = (ad: Ad, tablet: string | null) => ad.scanUrl && `${ad.scanUrl}?a=${ad.videoId}${tablet ? `&t=${encodeURIComponent(tablet)}` : ""}`;

/**
 * Takes turns between campaigns, and inside a campaign between its ads, so every business gets
 * the same number of turns however many ads it has. Ads that cannot play right now are passed over.
 */
export class Rotation {
  private last = "";
  private lastVideo = new Map<string, string>();
  /** Ads that arrived while others were playing. */
  private fresh: string[] = [];

  /** A new ad comes on right after the current one, instead of waiting for its turn. */
  add(videoId: string): void { if (!this.fresh.includes(videoId)) this.fresh.push(videoId); }

  next(list: Campaign[], canPlay: (c: Campaign, videoId: string) => boolean): Ad | null {
    for (const id of [...this.fresh]) {
      const c = list.find((x) => x.videos.some((v) => v.id === id));
      if (c && !canPlay(c, id)) continue;
      this.fresh = this.fresh.filter((x) => x !== id);
      if (c) return this.turn(c, c.videos.find((v) => v.id === id)!);
    }
    const start = list.findIndex((c) => c.campaignId === this.last);
    for (let i = 1; i <= list.length; i++) {
      const c = list[(start + i) % list.length];
      const from = c.videos.findIndex((v) => v.id === this.lastVideo.get(c.campaignId));
      for (let j = 1; j <= c.videos.length; j++) {
        const v = c.videos[(from + j) % c.videos.length];
        if (canPlay(c, v.id)) return this.turn(c, v);
      }
    }
    return null;
  }
  private turn(c: Campaign, v: Campaign["videos"][number]): Ad {
    this.fresh = this.fresh.filter((x) => x !== v.id);
    this.last = c.campaignId;
    this.lastVideo.set(c.campaignId, v.id);
    return { campaignId: c.campaignId, name: c.name, videoId: v.id, scanUrl: v.scanUrl === undefined ? c.scanUrl : v.scanUrl };
  }
}
