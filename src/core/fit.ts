/** How an ad and its QR code share a screen. Works for every screen, upright or on its side. */
export type Box = { x: number; y: number; w: number; h: number };
export type Edges = { top: number; right: number; bottom: number; left: number };
export type Layout = { video: Box; fill: boolean; qr: { x: number; y: number; size: number; w: number; h: number } | null };

/** Up to this share of a video may be cut so that it fills the screen: a thin edge, never the message. */
const CUT = 0.12;
/** White edge around the code and the line of text under it, as shares of the code's size. */
export const card = (size: number) => ({ w: Math.round(size * 1.16), h: Math.round(size * 1.38) });

export function layout(w: number, h: number, ratio: number, withQr: boolean, safe: Edges = { top: 0, right: 0, bottom: 0, left: 0 }): Layout {
  const screen = w / h, short = Math.min(w, h), known = ratio > 0 && Number.isFinite(ratio), r = known ? ratio : screen;
  const fill = known && 1 - Math.min(r / screen, screen / r) <= CUT;
  const vw = fill || r >= screen ? w : h * r, vh = fill || r <= screen ? h : w / r;
  const video: Box = { x: (w - vw) / 2, y: (h - vh) / 2, w: vw, h: vh };
  if (!withQr) return { video, fill, qr: null };

  const gap = Math.round(short * 0.04), base = Math.round(Math.min(190, Math.max(84, short * 0.19)));
  // Biggest code that fits a free strip, at most twice the usual size.
  const largest = (sw: number, sh: number) => { const s = Math.floor(Math.min(base * 1.8, (sw - gap) / 1.16, (sh - gap) / 1.38)); return s >= 84 ? s : 0; };
  const put = (x: number, y: number, size: number) => { const c = card(size); return { x: Math.round(x - c.w / 2), y: Math.round(y - c.h / 2), size, ...c }; };
  const beside = w - vw, below = h - vh;
  if (beside > 1) {
    const half = beside / 2 - safe.right, all = beside - safe.right - safe.left;
    if (largest(half, h) >= base) { const s = largest(half, h); return { video, fill, qr: put(w - safe.right - half / 2, h / 2, s) }; }
    // Not enough on one side: the ad moves over, so the code does not cover it.
    if (largest(all, h)) return { video: { ...video, x: safe.left }, fill, qr: put(safe.left + vw + all / 2, h / 2, largest(all, h)) };
  }
  if (below > 1) {
    const half = below / 2 - safe.bottom, all = below - safe.top - safe.bottom;
    if (largest(w, half) >= base) { const s = largest(w, half); return { video, fill, qr: put(w / 2, h - safe.bottom - half / 2, s) }; }
    if (largest(w, all)) return { video: { ...video, y: safe.top }, fill, qr: put(w / 2, safe.top + vh + all / 2, largest(w, all)) };
  }
  const c = card(base);
  return { video, fill, qr: { x: w - c.w - gap - safe.right, y: h - c.h - gap - safe.bottom, size: base, ...c } };
}
