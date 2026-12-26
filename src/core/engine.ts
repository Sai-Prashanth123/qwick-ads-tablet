import { Arrivals } from "./arrivals";
import { Ledger } from "./ledger";
import { Rotation } from "./rotation";
import type { Ad, Campaign, Device, Video } from "./types";

const MINUTE = 60_000, RETRY = [30_000, MINUTE, 2 * MINUTE, 5 * MINUTE];
const TOGETHER = 3;
/** How long to leave a video alone after each failed try. */
const AGAIN = [MINUTE, 5 * MINUTE, 30 * MINUTE, 6 * 60 * MINUTE];

export type VideoState = { state: "ready" | "waiting" | "downloading" | "failed"; share: number; problem: string | null };
export type View = {
  loaded: boolean; tabletId: string | null; pin: string | null; setUp: boolean;
  /** The server no longer knows this tablet. */
  removed: boolean;
  campaigns: Campaign[]; videos: Record<string, VideoState>;
  lastSyncAt: number; syncing: boolean; problem: string | null; waitingPlays: number;
};
type Saved = { tabletId: string; key: string; pin: string; setUp: boolean; removed: boolean; version: string; list: Campaign[]; clock: number; lastSyncAt: number; /** The panel's change mark this list was read with. */ pulse?: string; /** When each ad arrived and was first shown. */ times?: unknown };
type Fault = { tries: number; until: number; problem: string };
type Answer = { now?: number; version?: string; playlist?: Campaign[] | null; nextSyncSeconds?: number; /** How long finished plays may wait before they are sent. */ playsSeconds?: number };

export const PROBLEMS: Record<string, string> = {
  OFFLINE: "The internet stopped during the download.",
  NOT_VIDEO: "This link does not open a video file.",
  NO_SPACE: "There is not enough free space on this tablet.",
  HTTP: "The website refused the download.",
  PLAY: "This tablet cannot play this video.",
};

/**
 * Keeps this tablet in step with the panel: sends plays and status, receives the list of ads,
 * downloads each video once and deletes what is no longer wanted. It has no timers of its own.
 * The tablet calls tick() every 10 seconds, also when the screen is off or another app is open.
 */
export class Engine {
  private s: Saved = { tabletId: "", key: "", pin: "", setUp: false, removed: false, version: "", list: [], clock: 0, lastSyncAt: 0 };
  private ledger = new Ledger();
  private rotation = new Rotation();
  private arrivals = new Arrivals();
  /** When an ad last moved on the screen. */
  private movedAt = 0;
  private have = new Set<string>();
  private faults = new Map<string, Fault>();
  /** Ads that stood still, and how many plays the tablet had made by then. */
  private stalls = new Map<string, { times: number; plays: number }>();
  private playsMade = 0;
  private share = new Map<string, number>();
  private loading = new Set<string>();
  private loaded = false;
  private syncing: Promise<void> | null = null;
  private looking = false;
  private nextSyncAt = 0;
  private playsAt = 0;
  private misses = 0;
  private refused = 0;
  private problem: string | null = null;
  private listeners = new Set<() => void>();
  private writes: Promise<unknown> = Promise.resolve();
  view: View;

  constructor(private readonly d: Device) { this.view = this.look(); }

  /* ---- what the screens read ---- */
  subscribe = (cb: () => void): (() => void) => { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; };
  snapshot = (): View => this.view;
  /** The server's time. A tablet with a flat battery can wake up in 1970. */
  now(): number { return this.d.now() + this.s.clock; }

  private look(): View {
    const videos: View["videos"] = {};
    for (const v of this.s.list.flatMap((c) => c.videos)) {
      const f = this.faults.get(v.id);
      videos[v.id] = {
        state: this.loading.has(v.id) ? "downloading" : f ? "failed" : this.have.has(v.id) ? "ready" : "waiting",
        share: this.share.get(v.id) ?? 0, problem: f?.problem ?? null,
      };
    }
    return {
      loaded: this.loaded, tabletId: this.s.key ? this.s.tabletId : null, pin: this.s.pin || null, setUp: this.s.setUp, removed: this.s.removed,
      campaigns: this.s.list, videos, lastSyncAt: this.s.lastSyncAt, syncing: !!this.syncing, problem: this.problem, waitingPlays: this.ledger.waiting,
    };
  }
  private changed(): void { this.view = this.look(); this.listeners.forEach((cb) => cb()); }
  /** One write after another, so an older state can never land on top of a newer one. */
  private write(name: string, text: () => string): Promise<void> {
    const p = this.writes.then(() => this.d.write(name, text()));
    this.writes = p.catch(() => {});
    return p;
  }
  private save = () => this.write("state", () => JSON.stringify({ ...this.s, times: this.arrivals.save() }));
  private saveLedger = () => this.write("plays", () => this.ledger.toString());

  /* ---- start ---- */
  async start(): Promise<void> {
    const [state, plays, files] = await Promise.all([this.d.read("state"), this.d.read("plays"), this.d.videos()]);
    try { this.s = { ...this.s, ...(JSON.parse(state) as Partial<Saved>) }; } catch { /* a new tablet */ }
    this.ledger.load(plays);
    this.have = new Set(files);
    this.arrivals.load(this.s.times);
    this.arrivals.follow(this.s.list, this.have, this.now());
    this.loaded = true;
    this.changed();
    this.tick();
  }
  async pair(id: string, code: string): Promise<string | null> {
    let r;
    try { r = await this.d.post(`${this.d.about.apiUrl}/api/tablet/pair`, JSON.stringify({ id: id.trim(), code, status: await this.status() }), ""); }
    catch { return (await this.d.info()).online ? "The control panel did not answer. Try again in a minute." : "No internet. Connect this tablet to Wi-Fi or mobile data and try again."; }
    const a = parse<{ tabletId?: string; key?: string; error?: string }>(r.body);
    if (r.status !== 200 || !a?.key || !a.tabletId) return a?.error ?? "The server did not answer correctly. Try again in a minute.";
    this.s = { ...this.s, tabletId: a.tabletId, key: a.key, removed: false, version: "", list: [] };
    this.arrivals.clear();
    this.misses = 0; this.problem = null; this.nextSyncAt = 0;
    await this.save();
    this.changed();
    void this.sync();
    return null;
  }
  async setPin(pin: string): Promise<void> { this.s.pin = pin; await this.save(); this.changed(); void this.sync(); }
  async finishSetup(): Promise<void> { this.s.setUp = true; await this.save(); this.changed(); }
  /** Forgets this tablet's connection and deletes its ads. Plays that were not sent yet are kept for the next connection. */
  async disconnect(removed = false): Promise<void> {
    this.s = { ...this.s, key: "", tabletId: "", version: "", list: [], removed, setUp: removed ? this.s.setUp : false, pin: removed ? this.s.pin : "" };
    this.arrivals.clear();
    this.problem = null;
    await this.save();
    this.changed();
    await this.clean();
  }

  /* ---- in step with the panel ---- */
  tick(): void {
    if (!this.loaded || !this.s.key) return;
    if (this.d.now() >= this.nextSyncAt || this.nextSyncAt - this.d.now() > 60 * MINUTE || this.playsDue()) void this.sync();
    else void this.peek().then(() => { if (this.newsDue()) void this.sync(); }); // a sync for a change in the panel already took the news along
    this.fill();
  }
  /**
   * The panel changes one small file whenever ads, areas or tablets change. Looking at it costs almost no data,
   * so a change arrives within seconds while full syncs stay rare.
   */
  private async peek(): Promise<void> {
    if (this.looking || this.misses) return; // after a failed sync its own retries come first
    this.looking = true;
    try {
      const key = this.s.key, r = await this.d.get(`${this.d.about.apiUrl}/pulse.txt`), mark = r.status === 200 ? r.body.trim() : "";
      if (!/^[0-9a-f]{16}$/.test(mark) || mark === this.s.pulse) return;
      await this.syncing; // that one may have asked just before the change
      await this.sync();
      if (this.misses || this.s.key !== key) return;
      this.s.pulse = mark;
      await this.save();
    } catch { /* no internet: the next tick looks again */ } finally { this.looking = false; }
  }
  online(): void {
    // Everything that failed for lack of internet may work now.
    for (const [k, f] of this.faults) if (f.problem === PROBLEMS.OFFLINE) this.faults.delete(k);
    this.nextSyncAt = Math.min(this.nextSyncAt, this.misses ? 0 : this.nextSyncAt);
    this.tick();
  }
  /** Plays reach the panel within seconds. Without internet they wait here, and the retries send them. */
  private playsDue = () => !!this.s.key && !this.misses && this.ledger.waiting > 0 && (this.d.now() >= this.playsAt || this.playsAt - this.d.now() > 60 * MINUTE);
  /** An ad arrived, was first shown or has a problem: the panel hears it with the next tick, so several go together. */
  private newsDue = () => !!this.s.key && !this.misses && this.arrivals.waiting().length > 0;
  /** The tablet found its position, moved, or knows why it cannot: the panel should not wait minutes for that. */
  async place(): Promise<void> {
    if (!this.loaded || !this.s.key || this.misses) return;
    await this.syncing; // that one may have read the position just before
    await this.sync();
  }
  sync(): Promise<void> {
    return (this.syncing ??= this.syncOnce().catch(() => {}).finally(() => { this.syncing = null; this.changed(); this.fill(); }));
  }
  private async status() {
    const i = await this.d.info(), { model, androidVersion, appVersion } = this.d.about;
    return {
      model, androidVersion, appVersion, network: i.network, battery: i.battery, charging: i.charging,
      // Signed-in admins can look it up in the panel when it is forgotten.
      ...(this.s.pin ? { pin: this.s.pin } : {}),
      locationState: i.locationState,
      ...(i.locationAt ? { lat: i.lat, lng: i.lng, locationAt: i.locationAt, accuracy: i.accuracy } : {}),
    };
  }
  private async syncOnce(): Promise<void> {
    if (!this.s.key) return;
    const key = this.s.key, batch = this.refused === 1 ? null : this.ledger.take(() => this.d.uuid()), news = this.arrivals.waiting().slice(0, 500);
    if (batch) await this.saveLedger();
    this.changed();
    let r;
    try {
      r = await this.d.post(`${this.d.about.apiUrl}/api/tablet/sync`,
        JSON.stringify({ version: this.s.version, status: await this.status(), ...(batch ? { batchId: batch.batchId, plays: batch.plays } : {}), ...(news.length ? { ads: news.map(({ sent: _, ...x }) => x) } : {}) }), key);
    } catch { return this.missed((await this.d.info()).online ? "The control panel did not answer. The ads keep playing." : "No internet. The ads on this tablet keep playing."); }
    if (this.s.key !== key) return; // connected again or disconnected meanwhile
    if (r.status === 401) return this.disconnect(true);
    const a = parse<Answer>(r.body);
    if (r.status !== 200 || !a?.version) {
      // The server read the request and refused it: go on without this batch once, and give it up if it is refused again.
      if (r.status === 422 && batch && ++this.refused > 2) { this.ledger.confirm(batch.batchId); this.refused = 0; await this.saveLedger(); }
      return this.missed("The server did not answer correctly. Trying again soon.");
    }
    if (batch) { this.ledger.confirm(batch.batchId); this.refused = 0; await this.saveLedger(); } else if (this.refused) this.refused++;
    this.arrivals.confirm(news);
    if (typeof a.now === "number") this.s.clock = a.now - this.d.now();
    if (Array.isArray(a.playlist)) this.s.list = a.playlist.filter((c) => c?.campaignId && Array.isArray(c.videos));
    this.arrivals.follow(this.s.list, this.have, this.now());
    this.s.version = a.version;
    this.s.lastSyncAt = this.now();
    this.misses = 0; this.problem = null;
    // Spread out a little, so a whole fleet does not call at the same second.
    this.nextSyncAt = this.d.now() + Math.min(3600, Math.max(30, a.nextSyncSeconds ?? 300)) * 1000 * (0.9 + this.d.random() * 0.1);
    this.playsAt = this.d.now() + Math.min(3600, Math.max(10, a.playsSeconds ?? 120)) * 1000;
    await this.save();
    this.changed();
    await this.clean();
  }
  private missed(problem: string): void {
    this.problem = problem;
    this.nextSyncAt = this.d.now() + RETRY[Math.min(this.misses++, RETRY.length - 1)];
  }

  /* ---- videos ---- */
  /** Deletes every video that is no longer in the list, half downloaded ones ("<id>.part") too. */
  private async clean(): Promise<void> {
    const want = new Set(this.s.list.flatMap((c) => c.videos.map((v) => v.id)));
    for (const id of [...this.faults.keys()]) if (!want.has(id)) this.faults.delete(id);
    for (const id of (await this.d.videos()).map((f) => f.replace(/\.part$/, ""))) if (!want.has(id)) { this.have.delete(id); await this.d.removeVideo(id).catch(() => {}); }
  }
  private missing() {
    return this.s.list.flatMap((c) => c.videos).find((v) => !this.have.has(v.id) && !this.loading.has(v.id) && !((this.faults.get(v.id)?.until ?? 0) > this.d.now()));
  }
  /** Downloads what is missing, three videos at a time. A slow one does not hold up the others, nor ads that are added meanwhile. */
  fill(): void {
    while (this.loading.size < TOGETHER) { const v = this.missing(); if (!v) return; this.loading.add(v.id); this.changed(); void this.fetch(v); }
  }
  private async fetch(v: Video): Promise<void> {
    this.arrivals.started(v.id, this.now());
    try {
      const bytes = await this.d.download(v.url, v.id);
      this.have.add(v.id);
      this.arrivals.got(v.id, this.now(), Number(bytes) || 0, this.d.now() - this.movedAt < 3000);
      this.rotation.add(v.id);
      // A video that downloads but will not play keeps its count, so it is not fetched again and again.
      if (this.faults.get(v.id)?.problem !== PROBLEMS.PLAY) { this.faults.delete(v.id); this.arrivals.fine(v.id); }
      else this.faults.get(v.id)!.until = 0;
    } catch (e) { this.fault(v.id, (e as { code?: string }).code ?? ""); }
    this.share.delete(v.id);
    this.loading.delete(v.id);
    this.changed();
    await this.save().catch(() => {});
    await this.clean().catch(() => {}); // the list may have changed during a long download
    if (this.faults.get(v.id)?.problem !== PROBLEMS.OFFLINE) this.fill();
  }
  progress(id: string, share: number): void { this.share.set(id, share); this.changed(); }
  private fault(id: string, code: string): void {
    const known = PROBLEMS[code] ? code : "HTTP", problem = PROBLEMS[known];
    this.arrivals.failed(id, known);
    const tries = (this.faults.get(id)?.tries ?? 0) + 1;
    this.faults.set(id, { tries, problem, until: this.d.now() + AGAIN[Math.min(tries, AGAIN.length) - 1] });
  }

  /* ---- playing ---- */
  private live = (c: Campaign) => c.endsAt === 0 || c.endsAt > this.now();
  next(): Ad | null {
    return this.rotation.next(this.s.list, (c, id) => this.live(c) && this.have.has(id) && !((this.faults.get(id)?.until ?? 0) > this.d.now()));
  }
  /** Whether an ad that is on the screen may stay there. */
  allowed(ad: Ad): boolean {
    const c = this.s.list.find((x) => x.campaignId === ad.campaignId);
    return !!c && this.live(c) && c.videos.some((v) => v.id === ad.videoId);
  }
  /** An ad is moving on the screen. The first time is what the panel shows as its start. */
  showing(ad: Ad): void {
    this.movedAt = this.d.now();
    if (this.arrivals.shown(ad.campaignId, ad.videoId, this.now())) void this.save().catch(() => {});
  }
  /** An ad played to its end. */
  async played(ad: Ad): Promise<void> {
    if (this.faults.get(ad.videoId)?.problem === PROBLEMS.PLAY) { this.faults.delete(ad.videoId); this.arrivals.fine(ad.videoId); }
    this.stalls.delete(ad.videoId); this.playsMade++;
    this.ledger.add(ad.campaignId, ad.videoId, this.now());
    this.changed();
    await this.saveLedger();
    if (this.playsDue()) void this.sync();
  }
  /** An ad stood still. That is often the tablet, not the file: a call, or a busy moment. The file goes only when it stands still time after time while other ads play. */
  async stalled(ad: Ad): Promise<void> {
    const s = this.stalls.get(ad.videoId) ?? { times: 0, plays: this.playsMade };
    this.stalls.set(ad.videoId, { ...s, times: s.times + 1 });
    if (s.times + 1 < 3 || this.playsMade === s.plays) return;
    this.stalls.delete(ad.videoId);
    await this.broken(ad);
  }
  /** An ad would not play: get a fresh copy later, and show the others meanwhile. */
  async broken(ad: Ad): Promise<void> {
    this.fault(ad.videoId, "PLAY");
    this.have.delete(ad.videoId);
    this.changed();
    await this.d.removeVideo(ad.videoId).catch(() => {});
  }
}

function parse<T>(s: string): T | null { try { return JSON.parse(s) as T; } catch { return null; } }
