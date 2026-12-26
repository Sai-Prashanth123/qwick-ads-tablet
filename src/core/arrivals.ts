import type { AdTime, Campaign } from "./types";

type Row = AdTime & { sent?: boolean };
const key = (c: string, v: string) => `${c}/${v}`;
const blank = (campaignId: string, videoId: string): Row => ({ campaignId, videoId, startedAt: 0, gotAt: 0, shownAt: 0, bytes: 0, tries: 0, problem: "", failing: false, busy: false, before: false, sent: true });

/**
 * When each ad on this tablet was downloaded and first shown, and what went wrong on the way.
 * A change stays marked as not sent until the panel has confirmed it, so nothing is lost without internet or over a restart.
 */
export class Arrivals {
  private rows: Record<string, Row> = {};
  /** False until the first list since the update to app 2.1.3: the times of ads already here are not known. */
  private known = false;

  load(saved: unknown): void { if (saved && typeof saved === "object") { this.rows = saved as Record<string, Row>; this.known = true; } }
  save(): Record<string, Row> | undefined { return this.known ? this.rows : undefined; }
  /** Another connection starts afresh. */
  clear(): void { this.rows = {}; this.known = true; }

  /** The panel sent the list, or it was read from the disk. New ads get a row, and ads that are gone lose theirs. */
  follow(list: Campaign[], have: ReadonlySet<string>, now: number): void {
    const next: Record<string, Row> = {};
    for (const c of list) for (const v of c.videos) {
      const k = key(c.campaignId, v.id);
      next[k] = this.rows[k] ?? (!have.has(v.id) ? blank(c.campaignId, v.id)
        : { ...blank(c.campaignId, v.id), ...(this.known ? { gotAt: now } : { before: true }), sent: false });
    }
    this.rows = next; this.known = true;
  }
  private change(videoId: string, f: (r: Row) => Partial<Row> | null): void {
    for (const [k, r] of Object.entries(this.rows)) if (r.videoId === videoId) { const p = f(r); if (p) this.rows[k] = { ...r, ...p }; }
  }
  started(v: string, now: number): void { this.change(v, (r) => (r.gotAt || r.before ? null : { startedAt: r.startedAt || now, tries: r.tries + 1 })); }
  got(v: string, now: number, bytes: number, busy: boolean): void { this.change(v, (r) => (r.gotAt || r.before ? null : { gotAt: now, bytes, busy, failing: false, sent: false })); }
  failed(v: string, problem: string): void { this.change(v, () => ({ problem, failing: true, sent: false })); }
  /** It plays, or loads again after a fault. */
  fine(v: string): void { this.change(v, (r) => (r.failing ? { failing: false, sent: false } : null)); }
  /** True when this is the first time this ad is on the screen for this campaign. */
  shown(c: string, v: string, now: number): boolean {
    const k = key(c, v), r = this.rows[k];
    if (!r || r.shownAt || r.before) return false;
    this.rows[k] = { ...r, shownAt: now, sent: false };
    return true;
  }
  /** What the panel does not know yet. */
  waiting(): Row[] { return Object.values(this.rows).filter((r) => !r.sent); }
  /** Marks as sent what has not changed since it was sent. */
  confirm(sent: Row[]): void { for (const r of sent) { const k = key(r.campaignId, r.videoId); if (this.rows[k] === r) this.rows[k] = { ...r, sent: true }; } }
}
