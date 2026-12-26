import { Engine, PROBLEMS } from "./engine";
import { adLink, Rotation } from "./rotation";
import type { Ad, Campaign, Device, Play } from "./types";

const camp = (id: string, videos: string[], more: Partial<Campaign> = {}): Campaign =>
  ({ campaignId: id, name: id, endsAt: 0, scanUrl: null, videos: videos.map((v) => ({ id: v, url: `https://x.test/${v}.mp4` })), ...more });

/** A made-up tablet and a made-up server that behaves like the real one. */
function world() {
  const w = {
    t: 1_800_000_000_000, clock: 0, online: true, loseAnswer: false, status: 200, list: [] as Campaign[], known: true,
    files: new Map<string, string>(), videos: new Set<string>(), downloads: [] as string[], fail: new Map<string, string>(),
    counted: new Map<string, number>(), batches: new Set<string>(), sent: [] as { plays?: Play[]; batchId?: string; version: string; status: object }[], ids: 0, gate: null as Promise<void> | null, pulse: "", looks: 0, found: true, playsSeconds: undefined as number | undefined, gates: new Map<string, Promise<void>>(), at: 0, most: 0,
  };
  const device: Device = {
    about: { apiUrl: "https://p.test", appVersion: "1", model: "M", androidVersion: "11" },
    now: () => w.t, uuid: () => `b${++w.ids}`, random: () => 1,
    info: async () => ({ battery: 80, charging: true, network: "4G", online: w.online, lat: 17.4, lng: 78.3, locationAt: w.found ? w.t : 0, accuracy: 12, locationState: w.found ? "ok" : "searching", freeBytes: 1e9 }),
    read: async (n) => w.files.get(n) ?? "", write: async (n, s) => { w.files.set(n, s); },
    videos: async () => [...w.videos], removeVideo: async (n) => { w.videos.delete(n); },
    download: async (_u, n) => {
      w.downloads.push(n);
      w.most = Math.max(w.most, ++w.at);
      if (w.gate) await w.gate;
      await w.gates.get(n);
      w.at--;
      const code = w.online ? w.fail.get(n) : "OFFLINE";
      if (code) throw Object.assign(new Error(code), { code });
      w.videos.add(n);
    },
    get: async () => { w.looks++; if (!w.online) throw new Error("offline"); return w.pulse ? { status: 200, body: w.pulse } : { status: 200, body: "<!doctype html>" }; },
    post: async (url, body) => {
      if (!w.online) throw new Error("offline");
      const b = JSON.parse(body);
      if (url.endsWith("/pair")) return b.code === "GOOD2345" ? { status: 200, body: JSON.stringify({ tabletId: b.id, key: "k" }) } : { status: 403, body: JSON.stringify({ error: "Wrong code" }) };
      if (!w.known) return { status: 401, body: "{}" };
      if (w.status !== 200) return { status: w.status, body: "{}" };
      w.sent.push(b);
      if (b.batchId && !w.batches.has(b.batchId)) { w.batches.add(b.batchId); for (const p of b.plays as Play[]) w.counted.set(p.videoId, (w.counted.get(p.videoId) ?? 0) + p.count); }
      if (w.loseAnswer) throw new Error("lost");
      const version = JSON.stringify(w.list);
      return { status: 200, body: JSON.stringify({ now: w.t + w.clock, version, playlist: b.version === version ? null : w.list, nextSyncSeconds: 300, playsSeconds: w.playsSeconds }) };
    },
  };
  return { w, device, open: async () => { const e = new Engine(device); await e.start(); await settle(); return e; } };
}
const settle = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
async function paired(list: Campaign[]) {
  const x = world(); x.w.list = list;
  const e = await x.open();
  expect(await e.pair("cab-1", "GOOD2345")).toBeNull();
  await settle();
  return { ...x, e };
}
const later = async (x: { w: { t: number } }, e: Engine, ms: number) => { x.w.t += ms; e.tick(); await settle(); };

test("pairs, downloads each ad once, and plays only finished downloads", async () => {
  const x = await paired([camp("a", ["v1", "v2"]), camp("b", ["v1"])]);
  expect(x.e.view.tabletId).toBe("cab-1");
  expect(x.w.downloads).toEqual(["v1", "v2"]);
  await later(x, x.e, 301_000);
  expect(x.w.sent).toHaveLength(2);
  expect(x.w.downloads).toHaveLength(2);
  expect(x.w.sent[1].status).toMatchObject({ battery: 80, lat: 17.4, network: "4G" });
});

const mark = (n: number) => String(n).padStart(16, "0");
test("a change in the panel arrives with the next look, without extra syncs", async () => {
  const x = world(); x.w.pulse = mark(1); x.w.list = [camp("a", ["v1"])];
  const e = await x.open(); await e.pair("cab-1", "GOOD2345"); await settle();
  await later(x, e, 10_000); await later(x, e, 10_000); // the first tells the panel that the ad arrived
  const n = x.w.sent.length;
  for (let i = 0; i < 12; i++) await later(x, e, 10_000); // two quiet minutes
  expect(x.w.sent).toHaveLength(n); expect(x.w.looks).toBeGreaterThan(10);
  x.w.list = [camp("a", ["v1", "v2"])]; x.w.pulse = mark(2);
  await later(x, e, 10_000);
  expect(x.w.sent).toHaveLength(n + 2); /* one for the list, one to say that the ad arrived */ expect(e.view.videos.v2.state).toBe("ready");
  x.w.list = []; x.w.pulse = mark(3); await later(x, e, 10_000);
  expect(e.view.campaigns).toEqual([]); expect(x.w.videos.size).toBe(0);
  const again = await x.open(), m = x.w.sent.length; // the mark is remembered over a restart: one sync at the start, not two
  await later(x, again, 10_000); expect(x.w.sent.length).toBe(m);
});
test("a change during a server fault is not lost, and an older panel without the mark still works", async () => {
  const x = world(); x.w.pulse = mark(1); const e = await x.open(); await e.pair("cab-1", "GOOD2345"); await settle(); await later(x, e, 10_000);
  x.w.status = 500; x.w.pulse = mark(2); x.w.list = [camp("a", ["v1"])];
  for (let i = 0; i < 6; i++) await later(x, e, 10_000);
  x.w.status = 200;
  for (let i = 0; i < 12; i++) await later(x, e, 10_000);
  expect(e.view.videos.v1.state).toBe("ready");
  x.w.pulse = ""; x.w.list = []; await later(x, e, 301_000); expect(e.view.campaigns).toEqual([]);
});
test("ten new ads load three at a time, and a slow one holds up nothing", async () => {
  const x = world(), all = Array.from({ length: 10 }, (_, i) => `v${i}`); let go!: () => void; x.w.gates.set("v0", new Promise((r) => { go = r; }));
  x.w.list = [camp("a", all)]; const e = await x.open(); await e.pair("cab-1", "GOOD2345"); for (let i = 0; i < 6; i++) await settle();
  expect([...x.w.videos].sort()).toEqual(all.slice(1)); expect(x.w.most).toBe(3); expect(e.view.videos.v0.state).toBe("downloading");
  x.w.list = [camp("a", [...all, "late"])]; await later(x, e, 301_000); expect(e.view.videos.late.state).toBe("ready");
  go(); await settle(); expect(e.view.videos.v0.state).toBe("ready"); expect(x.w.downloads).toHaveLength(11);
});
test("each ad shows its own code, or none", () => {
  const c: Campaign = { ...camp("a", []), scanUrl: "https://p.in/q/a", videos: [{ id: "v1", url: "x", scanUrl: "https://p.in/q/a" }, { id: "v2", url: "y", scanUrl: null }, { id: "v3", url: "z" }] }, r = new Rotation();
  expect([1, 2, 3].map(() => r.next([c], () => true)!.scanUrl)).toEqual(["https://p.in/q/a", null, "https://p.in/q/a"]);
});

test("a wrong code and no internet are explained", async () => {
  const x = world(), e = await x.open();
  expect(await e.pair("cab-1", "BAD")).toBe("Wrong code");
  x.w.online = false;
  expect(await e.pair("cab-1", "GOOD2345")).toMatch(/No internet/);
  expect(e.view.tabletId).toBeNull();
});

test("every campaign gets the same number of turns", () => {
  const r = new Rotation(), list = [camp("a", ["a1", "a2", "a3"]), camp("b", ["b1"]), camp("c", ["c1", "c2"])];
  expect(Array.from({ length: 9 }, () => r.next(list, () => true)!.videoId)).toEqual(["a1", "b1", "c1", "a2", "b1", "c2", "a3", "b1", "c1"]);
  expect(r.next(list, (_c, v) => v === "b1")!.videoId).toBe("b1");
  expect(r.next(list, (_c, v) => v === "b1")!.videoId).toBe("b1");
  expect(r.next(list, () => false)).toBeNull();
  expect(r.next([], () => true)).toBeNull();
});

test("a deleted ad leaves the tablet and may not stay on the screen", async () => {
  const x = await paired([camp("a", ["v1", "v2"])]), ad = x.e.next()!;
  expect(ad.videoId).toBe("v1");
  x.w.list = [camp("a", ["v2"])];
  await later(x, x.e, 301_000);
  expect(x.e.allowed(ad)).toBe(false);
  expect([...x.w.videos]).toEqual(["v2"]);
  x.w.list = [];
  await later(x, x.e, 301_000);
  expect(x.w.videos.size).toBe(0);
  expect(x.e.next()).toBeNull();
});

test("an ad deleted during its download does not stay behind", async () => {
  const x = world(); x.w.list = [camp("a", ["v1"])];
  let go!: () => void; x.w.gate = new Promise((r) => { go = r; });
  const e = await x.open(); await e.pair("cab-1", "GOOD2345"); await settle();
  x.w.list = []; await later(x, e, 301_000);
  go(); await settle();
  expect(x.w.videos.size).toBe(0);
});

test("a half downloaded ad stays while it is planned and goes when it is deleted", async () => {
  const x = world(); x.w.videos.add("v1.part"); x.w.list = [camp("a", ["v1"])]; x.w.fail.set("v1", "OFFLINE");
  x.device.removeVideo = async (n) => { x.w.videos.delete(n); x.w.videos.delete(`${n}.part`); };
  const e = await x.open();
  await e.pair("cab-1", "GOOD2345"); await settle();
  expect([...x.w.videos]).toEqual(["v1.part"]);
  expect(e.next()).toBeNull();
  x.w.list = [];
  await later(x, e, 301_000);
  expect([...x.w.videos]).toEqual([]);
});

test("a campaign stops at its end time without internet, by the server's clock", async () => {
  const x = world(); x.w.clock = 5 * 86_400_000; // this tablet's own clock is five days behind
  x.w.list = [camp("a", ["v1"], { endsAt: x.w.t + x.w.clock + 60_000 })];
  const e = await x.open(); await e.pair("cab-1", "GOOD2345"); await settle();
  const ad = e.next()!;
  x.w.online = false;
  expect(e.allowed(ad)).toBe(true);
  x.w.t += 61_000;
  expect(e.allowed(ad)).toBe(false);
  expect(e.next()).toBeNull();
});

test("plays without internet are all counted later, exactly once", async () => {
  const x = await paired([camp("a", ["v1"])]);
  x.w.online = false;
  for (let i = 0; i < 40; i++) { await x.e.played(x.e.next()!); await later(x, x.e, 10 * 60_000); }
  expect(x.e.view.waitingPlays).toBe(40);
  const again = await x.open(); // switched off and on
  expect(again.view.waitingPlays).toBe(40);
  x.w.online = true; x.w.loseAnswer = true;
  again.online(); await settle();
  expect(again.view.waitingPlays).toBe(40); // counted there, but we never heard back
  await again.played({ campaignId: "a", videoId: "v1" } as Ad);
  const third = await x.open(); // and switched off again
  x.w.loseAnswer = false;
  await later(x, third, 301_000);
  await later(x, third, 301_000);
  expect(x.w.counted.get("v1")).toBe(41);
  expect(third.view.waitingPlays).toBe(0);
});

test("a removed tablet asks for a new code, deletes its ads and keeps unsent plays", async () => {
  const x = await paired([camp("a", ["v1"])]);
  await x.e.played(x.e.next()!);
  x.w.known = false;
  await later(x, x.e, 301_000);
  expect(x.e.view).toMatchObject({ tabletId: null, removed: true, campaigns: [], waitingPlays: 1 });
  expect(x.w.videos.size).toBe(0);
  x.w.known = true;
  await x.e.pair("cab-1", "GOOD2345"); await settle();
  expect(x.w.counted.get("v1")).toBe(1);
  expect(x.e.view.removed).toBe(false);
});

test("a bad link does not hold up the others and is tried less and less often", async () => {
  const x = world(); x.w.list = [camp("a", ["v1", "v2"])]; x.w.fail.set("v1", "NOT_VIDEO");
  const e = await x.open(); await e.pair("cab-1", "GOOD2345"); await settle();
  expect(e.view.videos.v1).toMatchObject({ state: "failed", problem: PROBLEMS.NOT_VIDEO });
  expect(e.view.videos.v2.state).toBe("ready");
  for (let i = 0; i < 120; i++) await later(x, e, 30_000); // one hour
  expect(x.w.downloads.filter((d) => d === "v1").length).toBeLessThanOrEqual(4);
  x.w.fail.clear();
  await later(x, e, 6 * 3_600_000);
  expect(e.view.videos.v1.state).toBe("ready");
});

test("a video that will not play is fetched again a few times, not for ever", async () => {
  const x = await paired([camp("a", ["v1"]), camp("b", ["v2"])]);
  let bad = 0;
  for (let i = 0; i < 600; i++) { const ad = x.e.next(); if (ad?.videoId === "v1") { bad++; await x.e.broken(ad); } await later(x, x.e, 30_000); } // five hours
  expect(bad).toBeLessThanOrEqual(4);
  expect(x.w.downloads.filter((d) => d === "v1").length).toBeLessThanOrEqual(4);
  expect(x.e.next()!.videoId).toBe("v2");
});

test("ads that stand still during a call are kept, however long it takes", async () => {
  const x = await paired([camp("a", ["v1", "v2"])]);
  await x.e.played(x.e.next()!);
  for (let i = 0; i < 200; i++) { await x.e.stalled(x.e.next()!); await later(x, x.e, 12_000); } // forty minutes
  expect(x.w.downloads).toHaveLength(2);
  expect(x.e.next()).not.toBeNull();
  expect(Object.values(x.e.view.videos).map((v) => v.state)).toEqual(["ready", "ready"]);
});

test("an ad that always stands still while others play is replaced", async () => {
  const x = await paired([camp("a", ["v1"]), camp("b", ["v2"])]);
  let bad = 0;
  for (let i = 0; i < 300; i++) { const ad = x.e.next(); if (ad?.videoId === "v1") { bad++; await x.e.stalled(ad); } else if (ad) await x.e.played(ad); await later(x, x.e, 12_000); }
  expect(x.w.downloads.filter((d) => d === "v1").length).toBeGreaterThan(1);
  expect(bad).toBeLessThanOrEqual(12);
});

test("downloads carry on when the internet is back", async () => {
  const x = world(); const e = await x.open(); x.w.list = [];
  await e.pair("cab-1", "GOOD2345"); await settle();
  x.w.list = [camp("a", ["v1"])]; x.w.fail.set("v1", "OFFLINE");
  await later(x, e, 301_000);
  expect(e.view.videos.v1.state).toBe("failed");
  x.w.fail.clear(); e.online(); await settle();
  expect(e.view.videos.v1.state).toBe("ready");
});

test("a server fault keeps the ads playing, and a refused batch does not block the tablet", async () => {
  const x = await paired([camp("a", ["v1"])]);
  x.w.status = 500; await later(x, x.e, 301_000);
  expect(x.e.view.problem).toMatch(/server/); expect(x.e.next()).not.toBeNull();
  await x.e.played(x.e.next()!);
  x.w.status = 422;
  for (let i = 0; i < 6; i++) await later(x, x.e, 301_000);
  x.w.status = 200; await later(x, x.e, 301_000); await later(x, x.e, 301_000);
  expect(x.e.view.problem).toBeNull(); expect(x.e.view.waitingPlays).toBe(0);
});

test("remembers the pin and setup, and a damaged file starts clean", async () => {
  const x = await paired([]); await x.e.setPin("4821"); await x.e.finishSetup();
  expect((await x.open()).view).toMatchObject({ pin: "4821", setUp: true, tabletId: "cab-1" });
  expect(x.w.sent.at(-1)!.status).toMatchObject({ pin: "4821" }); // for a forgotten PIN
  x.w.files.set("state", "{broken"); x.w.files.set("plays", "null");
  expect((await x.open()).view).toMatchObject({ loaded: true, tabletId: null });
});

test("the QR code names the ad and the tablet that shows it", () => {
  const ad = { campaignId: "c", name: "c", videoId: "v0123abcd", scanUrl: "https://p.in/q/c" };
  expect(adLink(ad, "hyd-cab-042")).toBe("https://p.in/q/c?a=v0123abcd&t=hyd-cab-042");
  expect(adLink({ ...ad, scanUrl: null }, "x")).toBeNull();
});

test("the panel hears why there is no position, and at once when there is one", async () => {
  const x = await paired([]); const last = () => x.w.sent[x.w.sent.length - 1].status as Record<string, unknown>;
  x.w.found = false; await later(x, x.e, 301_000);
  expect(last().locationState).toBe("searching"); expect(last()).not.toHaveProperty("lat");
  const n = x.w.sent.length;
  x.w.found = true; await x.e.place(); await settle();
  expect(x.w.sent).toHaveLength(n + 1);
  expect(last()).toMatchObject({ locationState: "ok", lat: 17.4, lng: 78.3, accuracy: 12 });
  x.w.online = false; await x.e.place(); await x.e.place(); // without internet its own retries go on, nothing piles up
  expect(x.w.sent).toHaveLength(n + 1);
});

test("plays reach the panel within seconds, once each, also after the internet was away", async () => {
  const x = await paired([camp("a", ["v1"])]); x.w.playsSeconds = 20; await later(x, x.e, 301_000);
  const total = () => x.w.counted.get("v1") ?? 0, start = total(), sent = x.w.sent.length;
  await x.e.played(x.e.next()!); await settle(); expect(total()).toBe(start); // sent together with the next ones
  await later(x, x.e, 21_000); expect(total()).toBe(start + 1); expect(x.w.sent).toHaveLength(sent + 1);
  await later(x, x.e, 21_000); expect(x.w.sent).toHaveLength(sent + 1); // nothing new, nothing sent
  await x.e.played(x.e.next()!); await settle(); expect(total()).toBe(start + 2); // long enough ago: at once
  x.w.online = false; await later(x, x.e, 21_000); for (let i = 0; i < 5; i++) await x.e.played(x.e.next()!); await later(x, x.e, 301_000);
  x.w.online = true; x.e.online(); await settle(); await later(x, x.e, 21_000); expect(total()).toBe(start + 7);
});

test("a new ad comes on right after the current one", async () => {
  const x = await paired([camp("a", ["v1", "v2"]), camp("b", ["v3"]), camp("c", ["v4"])]);
  for (let i = 0; i < 8; i++) x.e.next();
  x.w.list = [...x.w.list, camp("d", ["v8", "v9"])]; await later(x, x.e, 301_000);
  expect([x.e.next()!.videoId, x.e.next()!.videoId].sort()).toEqual(["v8", "v9"]);
  expect(["v8", "v9"]).not.toContain(x.e.next()!.videoId); // then everyone takes turns again
});
