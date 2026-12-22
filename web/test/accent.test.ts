import { test, expect } from "bun:test";
import { albumAccent } from "../src/albumAccent";
const pixels = (...runs: [number, number[]][]) =>
  runs.flatMap(([n, rgb]) => Array.from({ length: n }, () => [...rgb, 255]).flat());
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map((v) =>
    (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

test("a colored cover keeps its hue", () => {
  const [r, g, b] = rgb(albumAccent(pixels([80, [250, 140, 88]], [20, [0, 0, 0]]))!.dark);
  expect(r).toBeGreaterThan(g);
  expect(g).toBeGreaterThan(b);
});
test("a vivid color wins over a larger black, white or dull area", () => {
  const art = pixels([50, [0, 0, 0]], [20, [255, 255, 255]], [20, [120, 110, 100]], [10, [20, 60, 230]]);
  const [r, , b] = rgb(albumAccent(art)!.dark);
  expect(b).toBeGreaterThan(r);
});
test("art without color has no accent", () => {
  expect(albumAccent(pixels([50, [0, 0, 0]], [50, [180, 180, 180]]))).toBeUndefined();
  expect(albumAccent([])).toBeUndefined();
});
test("every hue is readable in each theme", () => {
  for (const color of [[255, 0, 0], [255, 255, 0], [0, 255, 0], [0, 255, 255], [0, 0, 255], [255, 0, 255], [60, 20, 10]]) {
    const { dark, light } = albumAccent(pixels([1, color]))!;
    expect(contrast(dark, "#212123")).toBeGreaterThan(7);
    expect(contrast(dark, "#111111")).toBeGreaterThan(7);
    expect(contrast(light, "#fafafa")).toBeGreaterThan(4.5);
  }
});
