import { CircleAlert, CircleCheck, DoorOpen, LayoutDashboard, LockOpen, Play, RefreshCw, Unplug, Wifi } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Platform, ScrollView, View } from "react-native";
import { engine, useEngine } from "../engine";
import Native, { type Info } from "../native/NativeQwick";
import { AccessList, useAccess } from "./Access";
import { Button, C, Panel, Row, s, T, useSize } from "./theme";

const count = (n: number, one: string) => `${n.toLocaleString("en-IN")} ${one}${n === 1 ? "" : "s"}`;
function ago(at: number, now: number): string {
  if (!at) return "Never";
  const m = Math.floor((now - at) / 60_000);
  return m < 1 ? "Just now" : m < 60 ? `${count(m, "minute")} ago` : m < 1440 ? `${count(Math.floor(m / 60), "hour")} ago` : `${count(Math.floor(m / 1440), "day")} ago`;
}
const Bar = ({ share }: { share: number }) => <View style={{ height: 4, borderRadius: 2, backgroundColor: C.line, marginTop: 8 }}><View style={{ height: 4, borderRadius: 2, width: `${Math.round(share * 100)}%`, backgroundColor: C.violet }} /></View>;

export function Settings({ onClose, onManage }: { onClose: () => void; onManage: () => void }) {
  const v = useEngine(), { wide, pad, k, edge } = useSize(), [info, setInfo] = useState<Info | null>(null), [access, look] = useAccess(), [sure, setSure] = useState(false), [open, setOpen] = useState(false);
  useEffect(() => { const f = () => { Native.info().then(setInfo, () => {}); }; f(); const t = setInterval(f, 3000); return () => clearInterval(t); }, []);
  const ads = v.campaigns.flatMap((c) => c.videos.map((x, i) => ({ key: c.campaignId + x.id, name: c.name, n: i + 1, of: c.videos.length, ...v.videos[x.id] })));
  return (
    <ScrollView style={s.fill} contentContainerStyle={[{ gap: 18 }, edge(pad)]}>
      <View style={{ flexDirection: wide ? "row" : "column", gap: 16, alignItems: wide ? "center" : "stretch" }}>
        <View style={s.grow}><T kind="title">{v.tabletId ?? "Not connected"}</T><T color={v.problem ? C.warn : C.ink2}>{v.problem ?? "Connected to the control panel"}</T></View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          {Platform.OS === "android" && <Button label="Leave the ads" icon={DoorOpen} onPress={() => { onClose(); Native.leaveFor(15); }} style={wide ? undefined : s.grow} />}
          <Button label="Sync now" icon={RefreshCw} busy={v.syncing} onPress={() => { void engine.sync(); }} style={wide ? undefined : s.grow} />
          <Button label="Back to the ads" kind="primary" icon={Play} onPress={onClose} style={wide ? undefined : s.grow} />
        </View>
      </View>
      <View style={{ flexDirection: wide ? "row" : "column", gap: 18, alignItems: wide ? "flex-start" : "stretch" }}>
        <View style={{ flex: wide ? 6 : undefined, gap: 18 }}>
          <Panel title="Ads on this tablet" end={<T color={C.ink3}>{ads.filter((a) => a.state === "ready").length} of {ads.length} ready</T>}>
            {!ads.length && <T color={C.ink3} style={{ paddingVertical: 14 }}>No ads are planned for this tablet. Add it to an area, or start a campaign for all tablets in the control panel.</T>}
            {ads.map((a, i) => (
              <View key={a.key} style={[s.inline, { paddingVertical: 13, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }]}>
                {a.state === "ready" ? <CircleCheck size={20 * k} color={C.good} strokeWidth={1.9} /> : a.state === "failed" ? <CircleAlert size={20 * k} color={C.warn} strokeWidth={1.9} /> : <RefreshCw size={20 * k} color={C.ink3} strokeWidth={1.9} />}
                <View style={s.grow}>
                  <T weight="medium" numberOfLines={1}>{a.name}</T>
                  <T kind="small" color={a.state === "failed" ? C.warn : C.ink3}>Ad {a.n} of {a.of}. {a.state === "ready" ? "Saved on this tablet" : a.state === "downloading" ? `Downloading, ${Math.round(a.share * 100)}%` : a.state === "failed" ? a.problem : "Waiting to download"}</T>
                  {a.state === "downloading" && <Bar share={a.share} />}
                </View>
              </View>
            ))}
          </Panel>
          <Panel title="Permissions"><AccessList access={access} look={look} /></Panel>
        </View>
        <View style={{ flex: wide ? 5 : undefined, gap: 18 }}>
          <Panel title="This tablet">
            <Row name="Last sync" first>{ago(v.lastSyncAt, engine.now())}</Row>
            <Row name="Plays to send">{v.waitingPlays ? count(v.waitingPlays, "play") : "None"}</Row>
            <Row name="Internet">{info ? info.online ? info.network : "Not connected" : ""}</Row>
            <Row name="Battery">{info ? `${Math.round(info.battery)}%${info.charging ? ", charging" : ""}` : ""}</Row>
            <Row name="Location">{info ? info.locationState === "denied" ? "Not allowed" : info.locationState === "off" ? "Switched off" : info.locationAt ? `Found ${ago(info.locationAt, Date.now()).toLowerCase()}${info.locationState === "rough" ? ", approximate" : info.accuracy ? `, within ${Math.ceil(info.accuracy)} m` : ""}` : "Searching" : ""}</Row>
            <Row name="Free space">{info ? `${(info.freeBytes / 1e9).toFixed(1)} GB` : ""}</Row>
            <Row name="App version">{Native.getConstants().appVersion}</Row>
          </Panel>
          <Panel title="Control panel">
            <T color={C.ink2} style={{ paddingBottom: 14 }}>Campaigns, tablets, areas, reports and QR codes, with your own login.</T>
            <Button label="Open the control panel" icon={LayoutDashboard} onPress={onManage} />
          </Panel>
          {Platform.OS === "android" && access && <Panel title="Passenger lock" end={<T color={access.full ? C.good : access.home ? C.ink2 : C.warn} weight="medium">{access.full ? "Full" : access.home ? "Basic" : "Off"}</T>}>
            <T color={C.ink2} style={{ paddingBottom: access.full ? 14 : 4 }}>{access.full ? "Android keeps everyone in the ads: no Home, notifications or other apps. Only the PIN opens these settings." : access.home ? "Other apps are covered and the ads come back, but notifications can still be pulled down. The full lock blocks everything. It needs a one-time setup with a computer." : "Allow Home button and Open by itself in the list of permissions, so passengers come back to the ads. The full lock blocks everything. It needs a one-time setup with a computer."}</T>
            {access.full && (open ? <View style={{ gap: 12 }}>
              <T color={C.ink2}>Passengers can then leave the ads. To lock the tablet again you need the computer.</T>
              <View style={{ flexDirection: "row", gap: 12 }}><Button label="Keep it" onPress={() => setOpen(false)} style={s.grow} /><Button label="Remove" kind="danger" onPress={() => { setOpen(false); Native.removeLock().then(look, look); }} style={s.grow} /></View>
            </View> : <Button label="Remove the full lock" icon={LockOpen} onPress={() => setOpen(true)} />)}
          </Panel>}
          <Panel title="Leave or disconnect">
            <View style={{ gap: 12, paddingTop: 8 }}>
              <Button label="Wi-Fi settings" icon={Wifi} onPress={() => { Native.askAccess("wifi").catch(() => {}); }} />
              {Platform.OS === "android" ? <T kind="small" color={C.ink3}>"Leave the ads" at the top opens the tablet's own home screen. The ads come back after 15 minutes, or when you open Qwick Ads.</T>
                : <T kind="small" color={C.ink3}>To keep passengers in this app, turn on Guided Access in the iPad settings under Accessibility, open the ads, and press the side button three times.</T>}
              {sure ? <>
                <T color={C.ink2}>The ads on this tablet will be deleted. You need a new pairing code to connect it again.</T>
                <View style={{ flexDirection: "row", gap: 12 }}><Button label="Keep it" onPress={() => setSure(false)} style={s.grow} /><Button label="Disconnect" kind="danger" onPress={() => { onClose(); void engine.disconnect(); }} style={s.grow} /></View>
              </> : <Button label="Disconnect this tablet" kind="danger" icon={Unplug} onPress={() => setSure(true)} />}
            </View>
          </Panel>
        </View>
      </View>
    </ScrollView>
  );
}
