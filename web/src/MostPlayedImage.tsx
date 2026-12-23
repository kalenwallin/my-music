import { useEffect, useRef, useState } from "react";
import { Check, Palette, Save, X } from "lucide-react";
import { toOklab } from "./albumAccent";

type Track = Record<string, string>;
type Counts = Record<string, number>;
type Names = (value?: string) => string[];
// Credit each play to every artist the tag names, as the Artists pages do.
export function artistRanks(rows: Track[], plays: Counts, names: Names) {
  const totals = new Map<string, number>();
  for (const t of rows)
    for (const name of t.artist?.trim() ? names(t.artist) : ["Unknown artist"])
      totals.set(name, (totals.get(name) || 0) + (plays[t.id] || 0));
  return [...totals].sort((a, b) => b[1] - a[1]);
}

export function makeReport(
  all: Track[],
  plays: Counts,
  period: string,
  art: (id: string, t: Track) => string,
  names: Names,
) {
  const rows = all.filter((t) => plays[t.id] > 0).sort((a, b) => plays[b.id] - plays[a.id]);
  const total = rows.reduce((n, t) => n + plays[t.id], 0);
  const minutes = Math.floor(
    rows.reduce((n, t) => n + (Number(t.duration) || 0) * plays[t.id], 0) / 60000,
  );
  return {
    range: period.endsWith(" days") ? "Last " + period : period,
    time: minutes.toLocaleString() + " min",
    total,
    artists: artistRanks(rows, plays, names)
      .slice(0, 10)
      .map(([name, plays]) => ({ name, plays })),
    songs: rows
      .slice(0, 10)
      .map((t) => ({ title: t.title, artist: t.artist, count: plays[t.id], src: art(t.id, t) })),
  };
}
type Report = ReturnType<typeof makeReport>;
const palettes = [
  "ffffff 19191b",
  "19191b ffffff",
  "93fbb2 08351b",
  "092518 93fbb2",
  "eeea83 494609",
  "201e16 f4db50",
  "fbdce0 841837",
  "841837 fbdce0",
  "cee7ff 194968",
  "194968 cee7ff",
  "e1e5e4 204c45",
  "204c45 e1e5e4",
  "1e1c19 ffe0a3",
  "ffe0a3 302311",
  "fffafa a12e24",
  "881917 ffddda",
  "b7f876 253511",
  "1f241c a7e86a",
  "fff9f5 a9470a",
  "231d18 f5a640",
  "f7fcff 206281",
  "18232a 62bdfa",
  "fefaff 8b229e",
  "221c25 ecb3ff",
  "eee5ff 50249b",
  "261946 c5adff",
].map((pair) => pair.split(" ").map((hex) => "#" + hex));

const oklab = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return toOklab(r, g, b);
};
// The palette with a color nearest the accent. Hue and vividness count for more than lightness,
// as accents are all about equally light. Many palettes are the same two colors swapped, so
// of those the one with a light or dark background is taken, to go with the theme.
export function closestPalette(accent: string, light: boolean) {
  const [L, a, b] = oklab(accent);
  const distance = (palette: string[]) =>
    Math.min(
      ...palette.map((hex) => {
        const [l, x, y] = oklab(hex);
        return Math.hypot((l - L) * 0.3, x - a, y - b);
      }),
    );
  const fits = ([bg, ink]: string[]) => oklab(bg)[0] > oklab(ink)[0] === light;
  return palettes.reduce((best, palette) => {
    const difference = distance(palette) - distance(best);
    return difference < 0 || (difference === 0 && fits(palette) && !fits(best)) ? palette : best;
  });
}

function cover(src: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  const img = new Image();
  img.src = src;
  return img.decode().then(
    () => img,
    () => null,
  );
}
function draw(
  canvas: HTMLCanvasElement,
  r: Report,
  artists: boolean,
  count: number,
  [bg, ink]: string[],
  covers: (HTMLImageElement | null)[],
) {
  const c = canvas.getContext("2d")!;
  function box(
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
    color: string,
    outline = false,
  ) {
    c.beginPath();
    c.roundRect(x, y, w, h, radius);
    if (outline) {
      c.strokeStyle = color;
      c.lineWidth = 2;
      c.stroke();
    } else {
      c.fillStyle = color;
      c.fill();
    }
  }
  function label(
    value: string,
    x: number,
    y: number,
    size: number,
    width: number,
    bold = false,
    color = ink,
    right = false,
  ) {
    c.font = (bold ? "bold " : "") + size + "px sans-serif";
    c.textBaseline = "middle";
    c.textAlign = right ? "right" : "left";
    c.fillStyle = color;
    if (c.measureText(value).width > width) {
      const chars = Array.from(value);
      let low = 0,
        high = chars.length;
      while (low + 1 < high) {
        const mid = Math.floor((low + high) / 2);
        if (c.measureText(chars.slice(0, mid).join("") + "…").width <= width) low = mid;
        else high = mid;
      }
      value = chars.slice(0, low).join("") + "…";
    }
    c.fillText(value, x, y);
  }
  c.fillStyle = bg;
  c.fillRect(0, 0, 1080, 1560);
  // MyMusic waveform from public/icon.svg
  box(48, 46, 144, 144, 36, ink);
  c.save();
  c.translate(48, 46);
  c.scale(4.5, 4.5);
  c.strokeStyle = bg;
  c.lineWidth = 3;
  c.lineCap = "round";
  c.stroke(new Path2D("M6 14v4m5-9v14m5-18v22m5-16v10m5-7v4"));
  c.restore();
  label("MyMusic", 230, 84, 48, 790, true);
  label("Most played · " + r.range, 230, 154, 52, 802, true);
  const chips = [
    r.time,
    ...(artists
      ? [r.total.toLocaleString() + " plays"]
      : r.artists.slice(0, 3).map((a) => a.plays.toLocaleString() + " · " + a.name)),
  ];
  chips.forEach((text, i) => {
    const x = 48 + (i % 2) * 506,
      y = 239 + Math.floor(i / 2) * 98;
    box(x, y, 478, 76, 38, ink + "80", true);
    label(text, x + 28, y + 40, 36, 422);
  });
  const start = chips.length > 2 ? 446 : 350;
  const step = (canvas.height - 40 - start) / count;
  if (artists) {
    const top = r.artists[0].plays;
    r.artists.slice(0, count).forEach(({ name, plays }, i) => {
      const y = start + (i + 0.5) * step;
      label(String(i + 1), 48, y - 10, 33, 60, false, ink + "bb");
      label(name, 136, y - 12, count <= 5 ? 54 : 44, 690, true);
      label(plays.toLocaleString(), 1032, y - 12, 40, 194, true, ink, true);
      box(136, y + 29, 896, 8, 4, ink + "35");
      box(136, y + 29, Math.max(8, (896 * plays) / top), 8, 4, ink);
    });
  } else
    r.songs.slice(0, count).forEach(({ title, artist, count: n }, i) => {
      const y = start + (i + 0.5) * step,
        size = count <= 5 ? 156 : 88,
        x = 148 + size;
      label(String(i + 1), 48, y, 32, 60, false, ink + "bb");
      const img = covers[i];
      if (img) {
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        c.drawImage(
          img,
          (img.naturalWidth - side) / 2,
          (img.naturalHeight - side) / 2,
          side,
          side,
          124,
          y - size / 2,
          size,
          size,
        );
      } else {
        box(124, y - size / 2, size, size, 6, ink + "22");
        label("♪", 124 + size / 2 - 15, y, 52, 60, true);
      }
      const badge = Math.max(96, String(n).length * 23 + 34);
      label(title, x, y - 20, count <= 5 ? 45 : 39, 1008 - badge - x, true);
      label(artist, x, y + 23, 33, 1008 - badge - x, false, ink + "cc");
      box(1032 - badge, y - 28, badge, 56, 8, ink);
      label(String(n), 1015, y + 2, 36, badge - 30, true, bg, true);
    });
}

export function MostPlayedImage({
  report,
  initialArtists,
  accent,
  light,
  close,
  savePhone,
}: {
  report: () => Report;
  initialArtists: boolean;
  accent: string;
  light: boolean;
  close: () => void;
  savePhone?: (png: string) => Promise<void>;
}) {
  const [r] = useState(report);
  const [artists, setArtists] = useState(initialArtists);
  const [count, setCount] = useState(10);
  const shown = Math.min(count, artists ? r.artists.length : r.songs.length);
  const [palette, setPalette] = useState(() => closestPalette(accent, light));
  const [picker, setPicker] = useState(false);
  const [covers, setCovers] = useState<(HTMLImageElement | null)[]>();
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const touch = useRef(0);
  useEffect(() => {
    let active = true;
    Promise.all(r.songs.map((t) => cover(t.src))).then((images) => {
      if (active) setCovers(images);
    });
    return () => {
      active = false;
    };
  }, [r]);
  useEffect(() => {
    setMessage("");
    if (canvas.current && (artists || covers))
      draw(canvas.current, r, artists, shown, palette, covers || []);
  }, [artists, shown, palette, r, covers]);
  async function save() {
    setSaving(true);
    try {
      const url = canvas.current!.toDataURL("image/png");
      if (savePhone) {
        await savePhone(url.split(",")[1]);
        setMessage("Saved to Pictures/MyMusic");
      } else {
        const link = document.createElement("a");
        link.href = url;
        link.download =
          "MyMusic - Most played " + (artists ? "artists" : "songs") + " - " + r.range + ".png";
        link.click();
        setMessage("Download started");
      }
    } catch {
      setMessage("Could not save image. Try again.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="poster" role="dialog" aria-modal="true" aria-label="Most played image">
      <div className="poster-tools">
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
        {!!r.total && (
          <>
            <select
              aria-label="Number displayed"
              value={count}
              onChange={(e) => setCount(+e.target.value)}
            >
              {[5, 10].map((n) => (
                <option key={n} value={n}>
                  {n} {artists ? "artists" : "songs"}
                </option>
              ))}
            </select>
            <button aria-label="Color palette" onClick={() => setPicker(true)}>
              <Palette />
            </button>
          </>
        )}
      </div>
      {!r.total ? (
        <p>No plays recorded for this period.</p>
      ) : (
        <>
          <canvas
            ref={canvas}
            width={1080}
            height={Math.min(1560, 500 + shown * 212)}
            aria-label={"Most played " + (artists ? "artists" : "songs") + " · " + r.range}
            onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
            onTouchEnd={(e) => {
              const dx = e.changedTouches[0].clientX - touch.current;
              if (Math.abs(dx) > 45) setArtists(dx < 0);
            }}
          />
          <div className="poster-tabs">
            <button aria-pressed={!artists} onClick={() => setArtists(false)}>
              Songs
            </button>
            <button aria-pressed={artists} onClick={() => setArtists(true)}>
              Artists
            </button>
          </div>
          <button className="poster-save" disabled={saving || (!artists && !covers)} onClick={save}>
            <Save size={20} />
            {saving ? "Saving…" : "Save"}
          </button>
          <div role="status">{message}</div>
        </>
      )}
      {picker && (
        <div className="shade" onClick={() => setPicker(false)}>
          <div className="poster-colors">
            {palettes.map((p) => (
              <button
                key={p[0] + p[1]}
                style={{ background: p[0], color: p[1] }}
                aria-label={"Palette " + p.join(" on ")}
                aria-pressed={p === palette}
                onClick={() => setPalette(p)}
              >
                {p === palette ? <Check /> : <Palette />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
