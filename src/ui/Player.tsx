import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Video, { ViewType } from "react-native-video";
import { layout } from "../core/fit";
import { adLink } from "../core/rotation";
import type { Ad } from "../core/types";
import { engine, useEngine } from "../engine";
import Native from "../native/NativeQwick";
import { Qr } from "./Qr";
import { C, Logo, s, T, useSize } from "./theme";

/** An ad that stands still this long makes room for the next one. */
const STUCK = 12_000;
/** The next ad is opened this many seconds before the current one ends, so no black gap shows between them. */
const AHEAD = 2.5;
/** A finished ad keeps its last picture on top this long, until the next one is moving. */
const HOLD = 400;

/** The file lies on the tablet, so a few seconds of it in memory are enough. The usual 50 seconds of two large ads can be too much for a small tablet. */
const BUFFER = { minBufferMs: 5000, maxBufferMs: 5000, bufferForPlaybackMs: 500, bufferForPlaybackAfterRebufferMs: 1000 };

/** cold: opening it ahead of time did not work, so it is opened when its turn comes. */
type Turn = { n: number; ad: Ad; cold?: boolean };
let turns = 0;
const take = (): Turn | null => { const ad = engine.next(); return ad && { n: ++turns, ad }; };

export function Player() {
  const view = useEngine();
  const [{ now, next, old }, setPair] = useState<{ now: Turn | null; next: Turn | null; old?: Turn | null }>(() => ({ now: take(), next: null }));
  const moved = useRef(Date.now()), done = useRef(0);
  // Every message names its turn, so a late one from the last ad cannot end this one.
  const go = useCallback((from: number, ended = false) => setPair((p) => {
    if ((p.now?.n ?? 0) !== from) return p;
    moved.current = Date.now();
    const ready = !!p.next && !p.next.cold && engine.allowed(p.next.ad);
    return { now: p.next && engine.allowed(p.next.ad) ? { ...p.next, cold: false } : take(), next: null, old: ended && ready ? p.now : null };
  }), []);
  const once = (t: Turn, f: () => void, ended = false) => { if (done.current !== t.n) { done.current = t.n; f(); go(t.n, ended); } };
  useEffect(() => { if (!old) return; const t = setTimeout(() => setPair((p) => ({ ...p, old: null })), HOLD); return () => clearTimeout(t); }, [old]);
  const prepare = (from: number) => setPair((p) => p.now?.n === from && !p.next ? { ...p, next: take() } : p);

  // Deleted, paused or finished in the panel: it leaves the screen at once. And the first ready ad starts at once.
  useEffect(() => {
    if (now ? !engine.allowed(now.ad) : view.campaigns.length) go(now?.n ?? 0);
    else if (next && !engine.allowed(next.ad)) setPair((p) => ({ ...p, next: null }));
  }, [view, now, next, go]);
  useEffect(() => {
    const t = setInterval(() => {
      if (AppState.currentState !== "active") { moved.current = Date.now(); return; }
      if (!now || !engine.allowed(now.ad)) go(now?.n ?? 0);
      else if (Date.now() - moved.current > STUCK) once(now, () => { void engine.stalled(now.ad); });
    }, 2000);
    return () => clearInterval(t);
  });

  if (!now) return <Idle />;
  return (
    <View style={s.fill}>
      {/* The waiting ad comes first, so it lies behind. The order never changes: moving a video takes its picture away for a moment. */}
      {[next, now, old].map((t) => t && !t.cold && (
        <Screen key={t.n} ad={t.ad} link={adLink(t.ad, view.tabletId)} on={t === now} onMove={(left) => { if (t !== now) return; moved.current = Date.now(); engine.showing(t.ad); if (left < AHEAD) prepare(t.n); }}
          onEnd={() => { if (t === now) once(t, () => { void engine.played(t.ad); }, true); }}
          onError={() => { if (t === now) once(t, () => { void engine.broken(t.ad); }); else setPair((p) => p.next?.n === t.n ? { ...p, next: { n: ++turns, ad: t.ad, cold: true } } : p); }} />
      ))}
    </View>
  );
}

/** One ad with its code. It shows once its shape is known, so it never jumps to another place. While it is not its turn it waits behind the other one, on its first picture.
 * It must not be see-through there: Android draws no picture for a hidden video, and the change would start with a black flash. */
function Screen({ ad, link, on, onMove, onEnd, onError }: { ad: Ad; link: string | null; on: boolean; onMove: (secondsLeft: number) => void; onEnd: () => void; onError: () => void }) {
  const { width, height } = useSize(), safe = useSafeAreaInsets(), [ratio, setRatio] = useState(0);
  const { video: v, fill, qr } = layout(width, height, ratio, !!link, safe);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: C.canvas, opacity: on && !ratio ? 0 : 1 }]}>
      <Video source={{ uri: Native.videoUri(ad.videoId), bufferConfig: BUFFER }} style={{ position: "absolute", left: v.x, top: v.y, width: v.w, height: v.h }} resizeMode={fill ? "cover" : "contain"} viewType={ViewType.TEXTURE}
        paused={!on} controls={false} preventsDisplaySleepDuringVideoPlayback playInBackground={false}
        disableFocus /* Otherwise a call, or the sound of another app, stops the ads. */
        onLoad={(e) => { const { width: a, height: b } = e.naturalSize; if (a > 0 && b > 0) setRatio(a / b); onMove(e.duration || Infinity); }}
        onProgress={(e) => onMove(e.seekableDuration > 0 ? e.seekableDuration - e.currentTime : Infinity)} onEnd={onEnd} onError={onError} />
      {qr && ratio > 0 && link ? (
        <View style={[p.card, { left: qr.x, top: qr.y, width: qr.w, height: qr.h, borderRadius: qr.size * 0.09, paddingTop: qr.size * 0.08 }]}>
          <Qr link={link} size={qr.size} />
          <View style={s.grow} /><T weight="semi" color="#0b1622" numberOfLines={1} style={{ fontSize: qr.size * 0.098, lineHeight: qr.size * 0.15 }}>Scan to know more</T><View style={s.grow} />
        </View>
      ) : null}
    </View>
  );
}

/** What passengers see when there is no ad to show: the time, and who is behind the screen. */
function Idle() {
  const view = useEngine(), { pad, k, wide, edge } = useSize(), [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  const all = Object.values(view.videos), left = all.filter((v) => v.state === "downloading" || v.state === "waiting").length, share = all.find((v) => v.state === "downloading")?.share ?? 0;
  const note = left ? `Getting the ads ready: ${all.length - left + 1} of ${all.length}${share ? `, ${Math.round(share * 100)}%` : ""}` : !view.campaigns.length ? (view.lastSyncAt || !view.problem ? "No ads are planned for this cab right now" : view.problem) : all.some((v) => v.state === "failed") ? "An ad could not be loaded. Trying again soon." : "No ads are planned for this cab right now";
  const h = now.getHours() % 12 || 12, m = String(now.getMinutes()).padStart(2, "0");
  return (
    <View style={[s.fill, edge(pad * 1.4), { justifyContent: "space-between" }]}>
      <View style={s.inline}><Logo height={42 * k} /><T kind="head" style={{ fontSize: 24 * k, lineHeight: 30 * k, marginLeft: 4 }}>Qwick Ads</T></View>
      <View style={{ flexDirection: wide ? "row" : "column", alignItems: wide ? "flex-end" : "flex-start", gap: 20 }}>
        <View style={wide ? s.grow : undefined}>
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 12 }}><T kind="display">{h}:{m}</T><T kind="title" color={C.ink2}>{now.getHours() < 12 ? "am" : "pm"}</T></View>
          <T kind="head" color={C.ink2} weight="medium">{DAYS[now.getDay()]}, {now.getDate()} {MONTHS[now.getMonth()]}</T>
        </View>
        <T color={C.ink3} style={{ textAlign: wide ? "right" : "left", maxWidth: 360 * k }}>{note}</T>
      </View>
    </View>
  );
}
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const p = StyleSheet.create({ card: { position: "absolute", backgroundColor: "#fff", alignItems: "center" } });
