import qrcode from "qrcode-generator";
import { memo, useMemo } from "react";
import Svg, { Path } from "react-native-svg";

/** Made on the tablet itself, so it needs no internet. */
export const Qr = memo(function Qr({ link, size }: { link: string; size: number }) {
  const [d, n] = useMemo(() => {
    const q = qrcode(0, "M");
    q.addData(link); q.make();
    const count = q.getModuleCount(); let path = "";
    for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) if (q.isDark(y, x)) { let w = 1; while (x + w < count && q.isDark(y, x + w)) w++; path += `M${x} ${y}h${w}v1h-${w}z`; x += w; }
    return [path, count];
  }, [link]);
  return <Svg width={size} height={size} viewBox={`0 0 ${n} ${n}`} accessibilityLabel="QR code"><Path d={d} fill="#000" /></Svg>;
});
