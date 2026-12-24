import { BatteryCharging, BellRing, Check, House, type LucideIcon, MapPin, MonitorUp } from "lucide-react-native";
import { useCallback, useEffect, useState } from "react";
import { AppState, Platform, View } from "react-native";
import { engine } from "../engine";
import Native, { type Access } from "../native/NativeQwick";
import { Step } from "./Connect";
import { Button, C, s, T, useSize } from "./theme";

const ALL: [keyof Access, LucideIcon, string, string][] = [
  ["location", MapPin, "Location", "Shows the cab on the map in the control panel."],
  ["overlay", MonitorUp, "Open by itself", "Starts the ads when the tablet is switched on. Turn on Qwick Ads in the list that opens."],
  ["home", House, "Home button", "Leads back to the ads, so passengers cannot leave. Choose Qwick Ads as the home app."],
  ["battery", BatteryCharging, "Keep running", "Stops Android from closing the app to save battery."],
  ["notifications", BellRing, "Notification", "Android shows a small sign that the app is running."],
];
/** Apple has no switches for the others: there the app cannot start by itself. */
const STEPS = Platform.OS === "ios" ? ALL.slice(0, 1) : ALL;
export function useAccess(): [Access | null, () => void] {
  const [a, setA] = useState<Access | null>(null);
  const look = useCallback(() => { Native.access().then(setA, () => {}); }, []);
  useEffect(() => { look(); const x = AppState.addEventListener("change", look), t = setInterval(look, 2000); return () => { x.remove(); clearInterval(t); }; }, [look]);
  return [a, look];
}
/** Location has more than on and off, and each needs something else from the person. */
const PLACE: Record<string, [string, string]> = {
  off: ["Turn on", "Location is switched off on this tablet. Turn it on, then come back here."],
  rough: ["Allow", "Only an approximate location is allowed. Choose Precise, or the cab shows in the wrong place."],
};
export function AccessList({ access, look }: { access: Access | null; look: () => void }) {
  const { k } = useSize();
  const place = access ? PLACE[access.locationState] : undefined;
  return <>{STEPS.map(([key, Icon, name, why], i) => { const todo = key === "location" ? place : undefined; return (
    <View key={key} style={[s.inline, { paddingVertical: 14 * k, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }]}>
      <Icon size={22 * k} color={C.ink2} strokeWidth={1.8} />
      <View style={s.grow}><T weight="semi">{name}</T><T kind="small" color={todo ? C.warn : C.ink3}>{todo?.[1] ?? why}</T></View>
      {access?.[key] ? <View style={[s.inline, { gap: 6 }]}><Check size={20 * k} color={C.good} strokeWidth={2.2} /><T color={C.good} weight="medium">On</T></View>
        : <Button label={todo?.[0] ?? "Allow"} onPress={() => { Native.askAccess(key).then(look, look); }} style={{ height: 44 * k }} />}
    </View>
  ); })}</>;
}
export function AllowAccess() {
  const [access, look] = useAccess(), all = !!access && STEPS.every(([k]) => access[k]);
  return (
    <Step title={STEPS.length > 1 ? "Allow five things" : "Allow the location"} text={STEPS.length > 1 ? "Android asks for each one. Without them the ads still play, but passengers can leave them, and the tablet may not start by itself or show on the map." : "Without it the ads still play, but the cab does not show on the map."}>
      <AccessList access={access} look={look} />
      <Button label={all ? "Start the ads" : "Start without the rest"} kind={all ? "primary" : "plain"} onPress={() => { void engine.finishSetup(); }} style={{ marginTop: 18 }} />
    </Step>
  );
}
