import { useEffect, useRef, useState } from "react";
import { BackHandler, StatusBar, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { leaving, useEngine } from "./engine";
import Native from "./native/NativeQwick";
import { AllowAccess } from "./ui/Access";
import { Connect } from "./ui/Connect";
import { Manage } from "./ui/Manage";
import { AskPin, ChoosePin } from "./ui/Pin";
import { Player } from "./ui/Player";
import { Settings } from "./ui/Settings";
import { s } from "./ui/theme";

/** Settings open after holding the top left corner this long, and close when nobody touches them. */
const HOLD = 2000, IDLE = { pin: 20_000, settings: 3 * 60_000, panel: 30 * 60_000 };

export default function App() {
  const v = useEngine(), [open, setOpen] = useState<"" | "pin" | "settings" | "panel">("");
  const hold = useRef<ReturnType<typeof setTimeout>>(undefined), touched = useRef(0);
  const running = !!v.tabletId && !!v.pin && v.setUp;
  useEffect(() => { if (v.loaded) Native.setAlwaysOn(running); }, [v.loaded, running]);
  // Whoever has the PIN may leave from the settings. Everyone else stays in the ads.
  const locked = running && (open === "" || open === "pin");
  useEffect(() => { if (v.loaded) Native.setLocked(locked); }, [v.loaded, locked]);
  // Back, Home and Recents all lead to the PIN pad. Without the PIN the ads go on by themselves.
  useEffect(() => {
    const ask = () => { if (running) setOpen((o) => o || "pin"); };
    leaving.add(ask);
    return () => { leaving.delete(ask); };
  }, [running]);
  useEffect(() => { const b = BackHandler.addEventListener("hardwareBackPress", () => { setOpen((o) => (o || !running ? "" : "pin")); return true; }); return () => b.remove(); }, [running]);
  useEffect(() => {
    if (!open) return;
    touched.current = Date.now();
    const t = setInterval(() => { if (Date.now() - touched.current > IDLE[open]) setOpen(""); }, 2000);
    return () => clearInterval(t);
  }, [open]);
  // A tablet leaves the ads for the panel only while it is in use. A manager's phone stays in it, also the next time.
  const [manage, setManage] = useState(false), [asked, setAsked] = useState(false);
  useEffect(() => { Native.read("start").then((t) => { setManage(t === "panel"); setAsked(true); }, () => setAsked(true)); }, []);
  const manager = (on: boolean) => { setManage(on); Native.write("start", on ? "panel" : "ads").catch(() => {}); };
  useEffect(() => { if (!running) setOpen(""); }, [running]);

  const screen = !v.loaded || !asked ? null : !v.tabletId ? manage ? <Manage back="Back" onClose={() => manager(false)} /> : <Connect removed={v.removed} onManage={() => manager(true)} /> : !v.pin ? <ChoosePin /> : !v.setUp ? <AllowAccess />
    : open === "settings" ? <Settings onClose={() => setOpen("")} onManage={() => setOpen("panel")} /> : open === "panel" ? <Manage back="Settings" onClose={() => setOpen("settings")} /> : open === "pin" ? <AskPin pin={v.pin} onRight={() => setOpen("settings")} onCancel={() => setOpen("")} /> : <Player />;
  return (
    <SafeAreaProvider><View style={s.fill} onTouchStart={() => { touched.current = Date.now(); }}>
      <StatusBar hidden={running && open !== "panel"} barStyle="light-content" />
      {screen}
      {running && !open && <View accessibilityLabel="Hold to open settings" accessible style={{ position: "absolute", left: 0, top: 0, width: 130, height: 130 }}
        onTouchStart={() => { hold.current = setTimeout(() => setOpen("pin"), HOLD); }} onTouchEnd={() => clearTimeout(hold.current)} onTouchCancel={() => clearTimeout(hold.current)} />}
    </View></SafeAreaProvider>
  );
}
