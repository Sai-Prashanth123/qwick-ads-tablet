import { Delete } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { engine } from "../engine";
import { Step } from "./Connect";
import { Button, C, s, T, useSize } from "./theme";

function Pad({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const { k, height, wide } = useSize(), h = Math.min(64 * k, height * (wide ? 0.125 : 0.1));
  return (
    <View style={{ gap: 10, opacity: disabled ? 0.4 : 1 }}>
      <View accessibilityLabel={`${value.length} of 4 numbers`} style={{ flexDirection: "row", gap: 14, justifyContent: "center", marginBottom: h * 0.3 }}>
        {[0, 1, 2, 3].map((i) => <View key={i} style={{ width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: i < value.length ? C.violet : C.line2, backgroundColor: i < value.length ? C.violet : "transparent" }} />)}
      </View>
      {["123", "456", "789", " 0<"].map((row) => (
        <View key={row} style={{ flexDirection: "row", gap: 10 }}>
          {[...row].map((n) => n === " " ? <View key={n} style={s.grow} /> : (
            <Pressable key={n} disabled={disabled} accessibilityRole="button" accessibilityLabel={n === "<" ? "Delete" : n} onPress={() => onChange(n === "<" ? value.slice(0, -1) : (value + n).slice(0, 4))}
              style={({ pressed }) => ({ flex: 1, height: h, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: pressed ? C.line2 : C.wash })}>
              {n === "<" ? <Delete size={24 * k} color={C.ink} strokeWidth={1.8} /> : <T kind="head" style={{ fontSize: 24 * k, lineHeight: 30 * k }}>{n}</T>}
            </Pressable>
          ))}
        </View>
      ))}
    </View>
  );
}

export function ChoosePin() {
  const [first, setFirst] = useState(""), [pin, setPin] = useState(""), [wrong, setWrong] = useState(false);
  const typed = (v: string) => {
    setPin(v); setWrong(false);
    if (v.length < 4) return;
    if (!first) { setFirst(v); setPin(""); } else if (v === first) void engine.setPin(v);
    else { setWrong(true); setFirst(""); setPin(""); }
  };
  return (
    <Step title={first ? "Type the PIN again" : "Choose a PIN"} text={wrong ? "The two PINs were different. Choose a PIN again." : "The PIN keeps passengers out of this tablet's settings. Use the same PIN on all your tablets, so it is easy to remember. Admins can look it up in the control panel."}>
      <Pad value={pin} onChange={typed} />
    </Step>
  );
}

let misses = 0, lockedUntil = 0;
export function AskPin({ pin, onRight, onCancel }: { pin: string; onRight: () => void; onCancel: () => void }) {
  const [value, setValue] = useState(""), [note, setNote] = useState("");
  const typed = (v: string) => {
    if (Date.now() < lockedUntil) { setNote("Too many tries. Wait one minute."); return; }
    setValue(v);
    if (v.length < 4) return;
    if (v === pin) { misses = 0; onRight(); return; }
    setValue("");
    if (++misses >= 5) { misses = 0; lockedUntil = Date.now() + 60_000; setNote("Too many tries. Wait one minute."); } else setNote("This PIN is not correct.");
  };
  return (
    <Step title="Type the PIN" text={note || "The PIN opens the settings and the way out of the ads. If it is forgotten, look it up in the control panel under Tablets."}>
      <Pad value={value} onChange={typed} />
      <Button label="Back to the ads" onPress={onCancel} style={{ marginTop: 18 }} />
    </Step>
  );
}
