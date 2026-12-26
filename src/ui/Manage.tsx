import { ArrowLeft, ExternalLink, RefreshCw } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, KeyboardAvoidingView, Linking, Platform, Pressable, StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";
import Native from "../native/NativeQwick";
import { Button, C, s, T, useSize } from "./theme";

const HOME = Native.getConstants().apiUrl, host = (u: string) => /^https?:\/\/([^/?#]+)/i.exec(u)?.[1]?.toLowerCase() ?? "";

/** The control panel itself, so everything in it works here too and is always up to date. */
export function Manage({ onClose, back, locked }: { onClose: () => void; back: string; /** On a tablet in a cab nothing may open a browser or another app. */ locked?: boolean }) {
  const { k, safe } = useSize(), web = useRef<WebView>(null), deep = useRef(false), [state, setState] = useState<"loading" | "ready" | "failed">("loading"), [at, setAt] = useState(HOME), [tries, setTries] = useState(0);
  useEffect(() => { const b = BackHandler.addEventListener("hardwareBackPress", () => { if (deep.current) web.current?.goBack(); else onClose(); return true; }); return () => b.remove(); }, [onClose]);
  const outside = (u: string) => { if (!locked) Linking.openURL(u).catch(() => {}); };
  const Tool = ({ name, icon: Icon, onPress }: { name: string; icon: typeof RefreshCw; onPress: () => void }) => (
    <Pressable accessibilityRole="button" accessibilityLabel={name} onPress={onPress} style={({ pressed }) => ({ width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: pressed ? C.wash : "transparent" })}><Icon size={20 * k} color={C.ink2} strokeWidth={1.9} /></Pressable>
  );
  return (
    // Android draws the app behind the keyboard, so the page is made shorter here. iOS does that for web pages by itself.
    <KeyboardAvoidingView behavior={Platform.OS === "android" ? "padding" : undefined} style={[s.fill, { paddingTop: safe.top, paddingLeft: safe.left, paddingRight: safe.right }]}>
      <View style={[s.inline, { gap: 4, paddingHorizontal: 8, height: 52, borderBottomWidth: 1, borderBottomColor: C.line }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={back} onPress={onClose} style={[s.inline, { gap: 8, height: 48, paddingHorizontal: 10 }]}><ArrowLeft size={20 * k} color={C.ink} strokeWidth={1.9} /><T weight="medium">{back}</T></Pressable>
        <View style={s.grow} />
        <Tool name="Load again" icon={RefreshCw} onPress={() => { setState("loading"); web.current?.reload(); }} />
        {!locked && <Tool name="Open in the browser" icon={ExternalLink} onPress={() => outside(at)} />}
      </View>
      <View style={s.grow}>
        <WebView key={tries} ref={web} source={{ uri: HOME }} style={{ backgroundColor: C.canvas }} containerStyle={{ marginBottom: safe.bottom }} sharedCookiesEnabled domStorageEnabled javaScriptEnabled setSupportMultipleWindows={false} allowsBackForwardNavigationGestures keyboardDisplayRequiresUserAction={false}
          onNavigationStateChange={(n) => { deep.current = n.canGoBack; if (host(n.url) === host(HOME)) setAt(n.url); }}
          onShouldStartLoadWithRequest={(r) => { if (host(r.url) === host(HOME) || /^(about|blob|data):/.test(r.url)) return true; if (r.isTopFrame !== false) outside(r.url); return r.isTopFrame === false; }}
          // Android also reports "load start" when the panel only changes its page, and no "loaded" follows. So that event is not used.
          onLoad={() => setState((x) => (x === "failed" ? x : "ready"))} onError={() => setState("failed")} onContentProcessDidTerminate={() => web.current?.reload()}
          onRenderProcessGone={() => setState("failed")} />
        {state !== "ready" && (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: C.canvas, alignItems: "center", justifyContent: "center", gap: 18, padding: 24 }]}>
            {state === "loading" ? <ActivityIndicator color={C.violet} size="large" /> : <>
              <T style={{ textAlign: "center" }}>The control panel could not be opened. Check the internet and try again.</T>
              <Button label="Try again" icon={RefreshCw} onPress={() => { setState("loading"); setTries((n) => n + 1); }} />
            </>}
          </View>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}
