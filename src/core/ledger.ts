import type { Play } from "./types";

const HOUR = 3_600_000, MOST = 5000;
type Saved = { open: Play[]; sending: { batchId: string; plays: Play[] } | null };

/**
 * Plays wait here until the server has confirmed them. A batch keeps its id until then, so a lost
 * answer never counts a play twice, and a restart never loses one.
 */
export class Ledger {
  private open: Play[] = [];
  private sending: Saved["sending"] = null;

  load(text: string): void {
    try {
      const s = JSON.parse(text) as Saved;
      if (Array.isArray(s.open)) this.open = s.open;
      if (s.sending?.batchId && Array.isArray(s.sending.plays)) this.sending = s.sending;
    } catch { /* nothing saved yet */ }
  }
  toString(): string { return JSON.stringify({ open: this.open, sending: this.sending } satisfies Saved); }

  /** One entry for each ad and hour, so weeks without internet still stay small. */
  add(campaignId: string, videoId: string, at: number): void {
    const same = this.open.find((p) => p.campaignId === campaignId && p.videoId === videoId && Math.floor(p.at / HOUR) === Math.floor(at / HOUR) && p.count < 10_000);
    if (same) same.count++;
    else this.open.push({ campaignId, videoId, at, count: 1 });
  }
  /** The batch to send now: the unconfirmed one first. Save the ledger before sending it. */
  take(newId: () => string): NonNullable<Saved["sending"]> | null {
    if (!this.sending && this.open.length) this.sending = { batchId: newId(), plays: this.open.splice(0, MOST) };
    return this.sending;
  }
  confirm(batchId: string): void { if (this.sending?.batchId === batchId) this.sending = null; }
  get waiting(): number { return [...this.open, ...(this.sending?.plays ?? [])].reduce((n, p) => n + p.count, 0); }
}
