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

  // Always the same corner and size, over the ad if need be: the code never moves or shrinks an ad.
  const gap = Math.round(short * 0.04), size = Math.round(Math.min(190, Math.max(84, short * 0.19))), c = card(size);
  return { video, fill, qr: { x: w - c.w - gap - safe.right, y: h - c.h - gap - safe.bottom, size, ...c } };
}
