import { useSyncExternalStore } from "react";
import { Engine, type View } from "./core/engine";
import Native from "./native/NativeQwick";

export const engine = new Engine({
  about: Native.getConstants(),
  now: Date.now, random: Math.random, uuid: () => Native.uuid(),
  info: () => Native.info(), post: (u, b, k) => Native.post(u, b, k), get: (u) => Native.get(u),
  read: (n) => Native.read(n), write: (n, t) => Native.write(n, t),
  videos: () => Native.videos(), download: (u, n) => Native.download(u, n), removeVideo: (n) => Native.removeVideo(n),
});
/** Called when someone tries to leave the ads. A set, because Android can open the new screen before the old one is gone. */
export const leaving = new Set<() => void>();
let begun = false;
/** Runs with or without a screen, so the tablet stays in step in the background too. */
export function begin(): void {
  if (begun) return;
  begun = true;
  Native.onSignal((s) => {
    if (s.type === "progress") engine.progress(s.name, s.value);
    else if (s.type === "online") engine.online();
    else if (s.type === "leave") leaving.forEach((ask) => ask());
    else if (s.type === "place") void engine.place();
    else engine.tick();
  });
  void engine.start();
}
export const useEngine = (): View => useSyncExternalStore(engine.subscribe, engine.snapshot);
