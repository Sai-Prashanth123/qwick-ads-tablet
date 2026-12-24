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

  next(list: Campaign[], canPlay: (c: Campaign, videoId: string) => boolean): Ad | null {
    const start = list.findIndex((c) => c.campaignId === this.last);
    for (let i = 1; i <= list.length; i++) {
      const c = list[(start + i) % list.length];
      const from = c.videos.findIndex((v) => v.id === this.lastVideo.get(c.campaignId));
      for (let j = 1; j <= c.videos.length; j++) {
        const v = c.videos[(from + j) % c.videos.length];
        if (!canPlay(c, v.id)) continue;
        this.last = c.campaignId;
        this.lastVideo.set(c.campaignId, v.id);
        return { campaignId: c.campaignId, name: c.name, videoId: v.id, scanUrl: v.scanUrl === undefined ? c.scanUrl : v.scanUrl };
      }
    }
    return null;
  }
}
