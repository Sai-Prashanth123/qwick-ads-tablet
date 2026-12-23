import type { LucideIcon } from "lucide-react-native";
import { type ReactNode } from "react";
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, type TextProps, View, type ViewStyle, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export const C = {
  canvas: "#000000", paper: "#121214", wash: "#1e1e21", line: "#2a2a2f", line2: "#45454c",
  ink: "#f3f3f5", ink2: "#b9b9c0", ink3: "#93939c", violet: "#b69af7", fill: "#6527d6", press: "#7a3ff0", good: "#5fd39a", warn: "#f0b45a", bad: "#ff8a80",
};
export const F = { regular: "InstrumentSans-Regular", medium: "InstrumentSans-Medium", semi: "InstrumentSans-SemiBold", bold: "InstrumentSans-Bold" };

/** Sizes follow the shorter side, so phones and tablets look alike. edge(): padding that also keeps clear of a notch and rounded corners. */
export function useSize() {
  const { width, height } = useWindowDimensions();
  const short = Math.min(width, height), safe = useSafeAreaInsets();
  return { width, height, wide: width > height && width >= 720, k: Math.min(1.35, Math.max(0.86, short / 640)), pad: Math.round(Math.max(20, short * 0.055)), safe,
    edge: (p: number) => ({ paddingTop: Math.max(p, safe.top + 8), paddingBottom: Math.max(p, safe.bottom + 8), paddingLeft: Math.max(p, safe.left + 8), paddingRight: Math.max(p, safe.right + 8) }) };
}
type Kind = "display" | "title" | "head" | "body" | "small";
const size: Record<Kind, [number, number, string, number]> = {
  display: [96, 100, F.semi, -4], title: [34, 41, F.semi, -0.9], head: [19, 26, F.semi, -0.2], body: [16, 24, F.regular, 0], small: [14, 20, F.regular, 0],
};
export function T({ kind = "body", color = C.ink, weight, style, ...p }: TextProps & { kind?: Kind; color?: string; weight?: keyof typeof F }) {
  const { k } = useSize(), [s, l, f, g] = size[kind];
  return <Text allowFontScaling={false} {...p} style={[{ fontSize: s * k, lineHeight: l * k, letterSpacing: g * k, fontFamily: weight ? F[weight] : f, color }, style]} />;
}
export function Logo({ height = 44 }: { height?: number }) {
  return <View style={[s.logo, { padding: height * 0.2, borderRadius: height * 0.24 }]}><Image source={require("../assets/logo.png")} style={{ height, width: height * (814 / 579) }} resizeMode="contain" /></View>;
}
export function Button({ label, onPress, kind = "plain", icon: Icon, busy, disabled, style }: {
  label: string; onPress: () => void; kind?: "primary" | "plain" | "danger"; icon?: LucideIcon; busy?: boolean; disabled?: boolean; style?: ViewStyle;
}) {
  const { k } = useSize(), color = kind === "primary" ? "#fff" : kind === "danger" ? C.bad : C.ink;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled, busy: !!busy }} disabled={disabled || busy} onPress={onPress}
      style={({ pressed }) => [s.btn, { height: 52 * k, paddingHorizontal: 22 * k, opacity: disabled ? 0.45 : 1 }, kind === "primary"
        ? { backgroundColor: pressed ? C.press : C.fill, borderColor: pressed ? C.press : C.fill } : { backgroundColor: pressed ? C.wash : C.paper, borderColor: C.line2 }, style]}>
      {busy ? <ActivityIndicator color={color} /> : Icon ? <Icon size={20 * k} color={color} strokeWidth={1.9} /> : null}
      <T weight="semi" color={color} numberOfLines={1}>{label}</T>
    </Pressable>
  );
}
export const Panel = ({ title, end, children, style }: { title: string; end?: ReactNode; children: ReactNode; style?: ViewStyle }) => (
  <View style={[s.panel, style]}><View style={s.panelHead}><T kind="head" style={s.grow}>{title}</T>{end}</View>{children}</View>
);
export const Row = ({ name, children, first }: { name: string; children: ReactNode; first?: boolean }) => (
  <View style={[s.row, first && { borderTopWidth: 0 }]}><T color={C.ink2} style={s.rowName}>{name}</T><View style={s.rowEnd}>{typeof children === "string" ? <T style={{ textAlign: "right" }}>{children}</T> : children}</View></View>
);
export const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: C.canvas }, grow: { flex: 1 }, inline: { flexDirection: "row", alignItems: "center", gap: 12 },
  logo: { backgroundColor: "#fff", alignSelf: "flex-start" },
  btn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, borderWidth: 1, borderRadius: 12 },
  panel: { backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, borderRadius: 16, padding: 22 },
  panelHead: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 8 },
  row: { flexDirection: "row", gap: 16, paddingVertical: 12, borderTopWidth: 1, borderTopColor: C.line, alignItems: "center" }, rowName: { flexShrink: 0 }, rowEnd: { flex: 1, alignItems: "flex-end" },
  field: { borderWidth: 1, borderColor: C.line2, backgroundColor: C.paper, borderRadius: 12, color: C.ink, paddingHorizontal: 16 },
});
