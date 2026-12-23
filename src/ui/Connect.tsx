import { ArrowRight, LayoutDashboard, Wifi } from "lucide-react-native";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from "react-native";
import { engine } from "../engine";
import Native from "../native/NativeQwick";
import { Button, C, F, Logo, s, T, useSize } from "./theme";

/** Shared frame of the setup steps: what to do on the left, doing it on the right. */
export function Step({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  const { wide, pad, k, edge } = useSize();
  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={s.fill}>
      <ScrollView contentContainerStyle={[{ flexGrow: 1, flexDirection: wide ? "row" : "column", gap: wide ? pad * 2 : 28 }, edge(pad * 1.3)]} keyboardShouldPersistTaps="handled">
        <View style={{ flex: wide ? 5 : undefined, gap: 14 * k, justifyContent: wide ? "center" : undefined }}>
          <Logo height={46 * k} />
          <T kind="title" style={{ marginTop: 14 * k }}>{title}</T>
          <T color={C.ink2} style={{ maxWidth: 440 * k }}>{text}</T>
        </View>
        <View style={{ flex: wide ? 6 : undefined, justifyContent: "center", maxWidth: 620 * k, width: "100%" }}>{children}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function Connect({ removed, onManage }: { removed: boolean; onManage: () => void }) {
  const { k } = useSize(), code2 = useRef<ComponentRef<typeof TextInput>>(null);
  const [id, setId] = useState(""), [code, setCode] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [offline, setOffline] = useState(false);
  useEffect(() => {
    const look = () => Native.info().then((i) => setOffline(!i.online), () => {});
    void look();
    const t = setInterval(look, 4000);
    return () => clearInterval(t);
  }, []);
  const ready = id.trim() !== "" && code.replace(/[\s-]/g, "").length === 8;
  const go = async () => {
    if (!ready || busy) return;
    setBusy(true); setError(null);
    const e = await engine.pair(id, code);
    setBusy(false);
    if (e) setError(e);
  };
  const field = { fontSize: 20 * k, height: 58 * k, fontFamily: F.medium };
  return (
    <Step title={removed ? "Connect this tablet again" : "Connect this tablet"}
      text={removed ? "The control panel no longer knows this tablet. Make a new pairing code there and type it here." : "In the control panel, open Tablets and add this tablet. Then type its name and the pairing code here."}>
      <View style={{ gap: 8 }}>
        <T weight="medium">Tablet name</T>
        <TextInput accessibilityLabel="Tablet name" value={id} onChangeText={(v) => { setId(v); setError(null); }} placeholder="hyd-cab-042" placeholderTextColor={C.ink3} autoCapitalize="none" autoCorrect={false} spellCheck={false} maxLength={64}
          returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => code2.current?.focus()} style={[s.field, field]} selectionColor={C.violet} disableFullscreenUI />
        <T weight="medium" style={{ marginTop: 14 }}>Pairing code</T>
        <TextInput ref={code2} accessibilityLabel="Pairing code" value={code} onChangeText={(v) => { setCode(v.toUpperCase()); setError(null); }} placeholder="8 letters and numbers" placeholderTextColor={C.ink3} autoCapitalize="characters" autoCorrect={false} spellCheck={false} maxLength={10}
          returnKeyType="done" onSubmitEditing={go} style={[s.field, field, error ? { borderColor: C.bad } : null, code ? { letterSpacing: 4 } : null]} selectionColor={C.violet} disableFullscreenUI />
        <View style={{ minHeight: 52 * k }}>{error ? <T color={C.bad} accessibilityLiveRegion="polite">{error}</T> : offline ? <T color={C.warn}>This tablet has no internet yet.</T> : <T kind="small" color={C.ink3}>A code works once, for 24 hours.</T>}</View>
        <View style={{ flexDirection: "row", gap: 12, marginTop: 6 }}>
          <Button label="Connect" kind="primary" icon={ArrowRight} busy={busy} disabled={!ready} onPress={go} style={{ flex: 1 }} />
          <Button label="Wi-Fi" icon={Wifi} onPress={() => { Native.askAccess("wifi").catch(() => {}); }} />
        </View>
        <View style={[s.inline, { marginTop: 22, paddingTop: 20, borderTopWidth: 1, borderTopColor: C.line }]}>
          <T kind="small" color={C.ink3} style={s.grow}>Not a screen for ads? Manage campaigns and tablets here.</T>
          <Button label="Control panel" icon={LayoutDashboard} onPress={onManage} />
        </View>
      </View>
    </Step>
  );
}
