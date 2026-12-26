import { Engine } from "./engine";
import type { AdTime, Campaign, Device } from "./types";

const camp = (id: string, ...videos: string[]): Campaign => ({ campaignId: id, name: id, endsAt: 0, scanUrl: null, videos: videos.map((v) => ({ id: v, url: `https://x.test/${v}.mp4` })) });
const settle = async () => { for (let i = 0; i < 80; i++) await Promise.resolve(); };
/** A tablet whose clock runs one hour behind the server. */
function world(list: Campaign[]) {
  const w = { t: 1_800_000_000_000, list, online: true, files: new Map<string, string>(), videos: new Set<string>(), code: "", takes: 0, sent: [] as (AdTime | undefined)[][], calls: 0, ids: 0 }, AHEAD = 3_600_000;
  const device: Device = {
    about: { apiUrl: "https://p.test", appVersion: "1", model: "M", androidVersion: "11" }, now: () => w.t, uuid: () => `b${++w.ids}`, random: () => 1,
    info: async () => ({ battery: 80, charging: true, network: "Wi-Fi", online: w.online, lat: 0, lng: 0, locationAt: 0, accuracy: 0, locationState: "off", freeBytes: 1e9 }),
    read: async (n) => w.files.get(n) ?? "", write: async (n, s) => { w.files.set(n, s); }, videos: async () => [...w.videos], removeVideo: async (n) => { w.videos.delete(n); },
    download: async (_u, n) => { w.t += w.takes; const code = w.online ? w.code : "OFFLINE"; if (code) throw Object.assign(new Error(code), { code }); w.videos.add(n); return 5_000_000; },
    get: async () => ({ status: 404, body: "" }),
    post: async (url, body) => {
      if (!w.online) throw new Error("offline");
      if (url.endsWith("/pair")) return { status: 200, body: JSON.stringify({ tabletId: "cab-1", key: "k" }) };
      const b = JSON.parse(body); w.calls++; if (b.ads) w.sent.push(b.ads);
      const version = JSON.stringify(w.list);
      return { status: 200, body: JSON.stringify({ now: w.t + AHEAD, version, playlist: b.version === version ? null : w.list, nextSyncSeconds: 300 }) };
    },
  };
  const later = async (e: Engine, ms = 10_000) => { w.t += ms; e.tick(); await settle(); };
  const open = async () => { const e = new Engine(device); await e.start(); await settle(); return e; };
  return { w, later, open, server: () => w.t + AHEAD, paired: async () => { const e = await open(); await e.pair("cab-1", "X"); await settle(); return e; } };
}

test("the panel hears when an ad arrived and was first shown, in the server's time, and only once", async () => {
  const x = world([camp("a", "v1")]); x.w.takes = 4000;
  const from = x.server(), e = await x.paired(), got = x.server();
  await x.later(e);
  expect(x.w.sent).toEqual([[expect.objectContaining({ campaignId: "a", videoId: "v1", startedAt: from, gotAt: got, shownAt: 0, bytes: 5_000_000, tries: 1, problem: "", failing: false, busy: false, before: false })]]);
  expect(got - from).toBe(4000);
  const ad = e.next()!; e.showing(ad); const shown = x.server(); x.w.t += 5000; e.showing(ad);
  await x.later(e);
  expect(x.w.sent).toHaveLength(2); expect(x.w.sent[1][0]).toMatchObject({ gotAt: got, shownAt: shown });
  const calls = x.w.calls; for (let i = 0; i < 6; i++) { e.showing(ad); await x.later(e); }
  expect(x.w.calls).toBe(calls);
});
test("without internet the times are kept, over a restart too", async () => {
  const x = world([camp("a", "v1")]), e = await x.paired(); await x.later(e);
  x.w.online = false; const at = x.server(); e.showing(e.next()!); await settle(); await x.later(e);
  const again = await x.open(); await x.later(again); x.w.online = true; again.online(); await settle(); await x.later(again, 60_000);
  expect(x.w.sent.at(-1)![0]).toMatchObject({ shownAt: at, gotAt: expect.any(Number) }); expect(x.w.sent.at(-1)![0]!.gotAt).toBeGreaterThan(0);
});
test("a refused download says why, and that it is over once it works", async () => {
  const x = world([camp("a", "v1")]); x.w.code = "HTTP"; const e = await x.paired(); await x.later(e);
  expect(x.w.sent.at(-1)![0]).toMatchObject({ problem: "HTTP", failing: true, gotAt: 0, tries: 1 });
  x.w.code = ""; await x.later(e, 61_000); await x.later(e);
  expect(x.w.sent.at(-1)![0]).toMatchObject({ problem: "HTTP", failing: false, tries: 2 }); expect(x.w.sent.at(-1)![0]!.gotAt).toBeGreaterThan(0);
});
test("a video that will not play is reported, and keeps its first time", async () => {
  const x = world([camp("a", "v1")]), e = await x.paired(); await x.later(e); const first = x.w.sent[0][0]!.gotAt;
  await e.broken(e.next()!); await x.later(e);
  expect(x.w.sent.at(-1)![0]).toMatchObject({ problem: "PLAY", failing: true, gotAt: first });
  await x.later(e, 61_000); await e.played(e.next()!); await x.later(e);
  expect(x.w.sent.at(-1)![0]).toMatchObject({ problem: "PLAY", failing: false });
});
test("an ad that waits behind another one says so, and a video already here needs no download", async () => {
  const x = world([camp("a", "v1")]), e = await x.paired(); await x.later(e);
  e.showing(e.next()!); x.w.list = [camp("a", "v1", "v2"), camp("b", "v1")]; x.w.t += 2000; e.showing({ campaignId: "a", videoId: "v1", name: "a", scanUrl: null }); await e.place(); await settle(); await x.later(e);
  const of = (c: string, v: string) => x.w.sent.flat().filter((r) => r!.campaignId === c && r!.videoId === v).at(-1);
  expect(of("a", "v2")).toMatchObject({ busy: true }); expect(of("b", "v1")).toMatchObject({ startedAt: 0, shownAt: 0 }); expect(of("b", "v1")!.gotAt).toBeGreaterThan(0);
});
test("after the update, ads that were already here are marked and get no invented times", async () => {
  const x = world([camp("a", "v1")]), old = await x.paired(); await x.later(old);
  const s = JSON.parse(x.w.files.get("state")!); delete s.times; x.w.files.set("state", JSON.stringify(s)); x.w.sent = [];
  const e = await x.open(); e.showing(e.next()!); await x.later(e);
  expect(x.w.sent.flat()).toEqual([expect.objectContaining({ before: true, gotAt: 0, shownAt: 0 })]);
});
