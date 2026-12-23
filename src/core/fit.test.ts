import { layout } from "./fit";

const WIDE = 16 / 9, TALL = 9 / 16;
const screens: [string, number, number][] = [
  ["10 inch tablet", 1280, 800], ["7 inch tablet", 1024, 600], ["iPad", 1024, 768], ["iPad Pro upright", 1024, 1366], ["tablet upright", 800, 1280],
  ["phone", 360, 800], ["phone on its side", 800, 360], ["small phone", 320, 568], ["iPhone", 393, 852], ["iPhone on its side", 852, 393], ["full HD screen", 1920, 1080],
];
const safe = { top: 20, right: 20, bottom: 20, left: 20 };

test.each(screens)("%s: the code is whole, on the screen, and large enough to scan", (_n, w, h) => {
  for (const r of [WIDE, TALL, 1, 4 / 3, 2.35, 0]) for (const s of [undefined, safe]) {
    const { video: v, qr } = layout(w, h, r, true, s);
    const edge = s ? 20 : 0;
    expect(qr!.size).toBeGreaterThanOrEqual(84);
    expect(qr!.x).toBeGreaterThanOrEqual(edge); expect(qr!.y).toBeGreaterThanOrEqual(edge);
    expect(qr!.x + qr!.w).toBeLessThanOrEqual(w - edge); expect(qr!.y + qr!.h).toBeLessThanOrEqual(h - edge);
    expect(v.x).toBeGreaterThanOrEqual(-0.01); expect(v.y).toBeGreaterThanOrEqual(-0.01);
    expect(v.x + v.w).toBeLessThanOrEqual(w + 0.01); expect(v.y + v.h).toBeLessThanOrEqual(h + 0.01);
  }
});
test("a wide ad fills a tablet and is shown whole on an iPad", () => {
  expect(layout(1280, 800, WIDE, false)).toMatchObject({ fill: true, video: { x: 0, y: 0, w: 1280, h: 800 } });
  const pad = layout(1024, 768, WIDE, false);
  expect(pad.fill).toBe(false); expect(pad.video).toMatchObject({ x: 0, y: 96, w: 1024, h: 576 });
});
test("where there is free space the code does not cover the ad", () => {
  const covers = (w: number, h: number, r: number) => { const { video: v, qr: q } = layout(w, h, r, true); return q!.x < v.x + v.w && q!.x + q!.w > v.x && q!.y < v.y + v.h && q!.y + q!.h > v.y; };
  expect(covers(360, 800, WIDE)).toBe(false);
  expect(covers(800, 360, WIDE)).toBe(false);
  expect(covers(1280, 800, TALL)).toBe(false);
  expect(covers(800, 1280, WIDE)).toBe(false);
  expect(covers(1280, 800, WIDE)).toBe(true);
});
test("without a link the ad stays in the middle", () => {
  const { video: v } = layout(800, 360, WIDE, false);
  expect(v.x).toBeCloseTo(80); expect(v.w).toBeCloseTo(640);
});
