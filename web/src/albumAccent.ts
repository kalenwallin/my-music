export type AlbumAccent = { dark: string; light: string };

// Accents share one OKLCH lightness per theme, so every cover gives a color as readable as the
// presets: light enough for dark text on it, or dark enough to show on the Light theme.
const lightness = { dark: 0.82, light: 0.53 };
const bins = 24;

const linear = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const encoded = (v: number) =>
  Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));

export function toOklab(red: number, green: number, blue: number) {
  const r = linear(red),
    g = linear(green),
    b = linear(blue);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
    m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

// The color at this lightness and hue, giving up chroma until it fits in sRGB.
function toHex(L: number, chroma: number, hue: number) {
  for (let c = chroma; ; c = Math.max(0, c - 0.004)) {
    const a = c * Math.cos(hue),
      b = c * Math.sin(hue);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3,
      m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3,
      s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const rgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
    if (c === 0 || rgb.every((v) => v >= 0 && v <= 1))
      return (
        "#" +
        rgb
          .map((v) => encoded(Math.min(1, Math.max(0, v))).toString(16).padStart(2, "0"))
          .join("")
      );
  }
}

// Picks the most prominent hue of RGBA pixels, counting vivid pixels for more than dull ones.
// Returns undefined for art with no real color, such as a black and white photo.
export function albumAccent(rgba: ArrayLike<number>): AlbumAccent | undefined {
  const found = Array.from({ length: bins }, () => ({ weight: 0, a: 0, b: 0 }));
  let colorful = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    const [L, a, b] = toOklab(rgba[i], rgba[i + 1], rgba[i + 2]);
    const chroma = Math.hypot(a, b);
    // Hue means little in near blacks and greys.
    if (L < 0.2 || chroma < 0.04) continue;
    colorful++;
    const bin = found[Math.floor((Math.atan2(b, a) / (2 * Math.PI) + 1) * bins) % bins];
    bin.weight += chroma;
    bin.a += a * chroma;
    bin.b += b * chroma;
  }
  if (!colorful || colorful < (rgba.length / 4) * 0.01) return;
  // Neighbors count too, so a hue on the edge of two bins is not split in half.
  const near = found.map((bin, i) => {
    const all = [found[(i + bins - 1) % bins], bin, found[(i + 1) % bins]];
    const sum = (key: "weight" | "a" | "b") => all.reduce((n, x) => n + x[key], 0);
    return { weight: sum("weight"), a: sum("a"), b: sum("b") };
  });
  const best = near.reduce((x, y) => (y.weight > x.weight ? y : x));
  const hue = Math.atan2(best.b, best.a);
  const chroma = Math.min(0.16, Math.max(0.08, Math.hypot(best.a, best.b) / best.weight));
  return { dark: toHex(lightness.dark, chroma, hue), light: toHex(lightness.light, chroma, hue) };
}
