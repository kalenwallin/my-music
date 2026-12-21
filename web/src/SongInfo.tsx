import { useEffect, useState, type ReactNode } from "react";
import { Info, Maximize, Music2, SquareArrowOutUpRight } from "lucide-react";

type Track = Record<string, string>;
// What the phone reads from the file itself for Song info.
type Details = {
  size?: number;
  bitrate?: number;
  sampleRate?: number;
  channels?: number;
  bits?: number;
  codec?: string;
  lyricist?: string;
  disc?: string;
  track?: string;
  comment?: string;
  trackGain?: string;
  albumGain?: string;
};
export type InfoLink = "folder" | "album" | "artist" | "album_artist" | "composer" | "genre";
// What Read/Calculate RG stored on the phone. It takes precedence over the file's tags.
export type Gains = { track?: number; album?: number };

const unknown = "[unknown]";
const codecs: Record<string, string> = {
  "audio/mp4a-latm": "AAC",
  "audio/mpeg": "MP3",
  "audio/flac": "FLAC",
  "audio/opus": "Opus",
  "audio/vorbis": "Vorbis",
  "audio/raw": "PCM",
  "audio/alac": "ALAC",
  "audio/ac3": "AC-3",
  "audio/eac3": "E-AC-3",
  "audio/3gpp": "AMR-NB",
  "audio/amr-wb": "AMR-WB",
  "audio/x-ms-wma": "WMA",
  "audio/g711-alaw": "G.711 A-law",
  "audio/g711-mlaw": "G.711 μ-law",
};
const containers: Record<string, string> = {
  ogg: "Ogg",
  oga: "Ogg",
  opus: "Opus",
  aif: "AIFF",
  mka: "Matroska",
  wv: "WavPack",
};
function duration(ms: number) {
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600),
    m = Math.floor(s / 60) % 60,
    rest = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${rest}` : `${m}:${rest}`;
}
function date(ms: number) {
  const d = new Date(ms);
  return (
    d.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" }) +
    " " +
    d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
  );
}
// Paths are relative to internal storage. Other volumes keep their /storage/<id>/ prefix.
function location(path: string) {
  const parts = path.split("/").slice(0, -1).filter(Boolean);
  if (!path.startsWith("/")) return ["Internal Storage", ...parts].join(" › ");
  if (parts[0] === "storage" && parts.length > 1) return ["SD card", ...parts.slice(2)].join(" › ");
  return parts.join(" › ") || "/";
}
// MediaStore folds the disc into the track number as 1xxx, 2xxx and so on.
function trackNumber(value = "") {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1000 ? String(n % 1000) : value;
}
const known = (value?: string | number) =>
  value === undefined || value === "" || value === "0" || value === 0 ? undefined : String(value);
const gain = (value?: string) => (value ? (/db$/i.test(value) ? value : value + " dB") : unknown);
export const decibels = (value?: number | null) =>
  typeof value === "number" ? value.toFixed(2) + " dB" : unknown;

export function SongInfo({
  t,
  plays,
  lastPlayed,
  gains,
  cover,
  zoom,
  open,
  calculate,
  edit,
  close,
}: {
  t: Track;
  plays: number;
  lastPlayed?: number;
  gains?: Gains;
  cover: string;
  zoom: () => void;
  open: (link: InfoLink) => void;
  calculate: () => void;
  edit: () => void;
  close: () => void;
}) {
  // undefined while loading, null when the phone could not read the file.
  const [details, setDetails] = useState<Details | null>();
  const [art, setArt] = useState(!!cover);
  useEffect(() => setArt(!!cover), [cover]);
  useEffect(() => {
    let alive = true;
    setDetails(undefined);
    fetch("api/info/" + t.id)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((d) => alive && setDetails(d));
    return () => {
      alive = false;
    };
  }, [t.id, t.date_modified]);
  // Values read from the file show an ellipsis until the phone answers.
  const read = (value?: string | number) =>
    details === undefined ? "…" : (known(value) ?? unknown);
  const name = t.path.split("/").pop() || t.title;
  const extension = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  // Number tags can carry a total, as in 3/12. Show the number alone, like the track list.
  const number = (value?: string) => known(value?.split("/")[0].trim());
  const track = number(trackNumber(t.track)) ?? number(details?.track);
  const disc =
    number(details?.disc) ?? (+t.track >= 1000 ? String(Math.floor(+t.track / 1000)) : undefined);
  const field = (label: string, value: ReactNode, link?: InfoLink) => (
    <div key={label}>
      <dt>
        {label}
        {link && (
          <button
            type="button"
            aria-label={"Open " + label.toLowerCase()}
            title={"Open " + label.toLowerCase()}
            onClick={() => open(link)}
          >
            <SquareArrowOutUpRight />
          </button>
        )}
      </dt>
      <dd>{value}</dd>
    </div>
  );
  const tag = (label: string, key: string, link?: InfoLink) =>
    field(label, known(t[key]) ?? unknown, link);
  return (
    <>
      <header className="info-title">
        <Info />
        <b>Song info</b>
      </header>
      <dl className="song-info">
        <div className="file">
          <button
            type="button"
            className="art"
            aria-label="View album art"
            disabled={!art}
            onClick={zoom}
          >
            <Music2 />
            {art && <img src={cover} alt="" onError={() => setArt(false)} />}
            {art && <Maximize className="zoom" />}
          </button>
          {field("File name", name)}
        </div>
        {field("Location", location(t.path), "folder")}
        <hr />
        {tag("Title", "title")}
        {tag("Album", "album", "album")}
        {tag("Artist", "artist", "artist")}
        {tag("Album-Artist", "album_artist", "album_artist")}
        {tag("Composer", "composer", known(t.composer) ? "composer" : undefined)}
        {tag("Genre", "genre", "genre")}
        {field("Lyricist", read(details?.lyricist))}
        {field("Track number", track ?? (details === undefined ? "…" : unknown))}
        {field("Disc number", disc ?? (details === undefined ? "…" : unknown))}
        {tag("Year", "year")}
        {field("Comment", read(details?.comment))}
        <hr />
        {field("Duration", +t.duration ? duration(+t.duration) : unknown)}
        {field(
          "Bitrate",
          details === undefined ? "…" : details?.bitrate ? `~${details.bitrate} kbps` : unknown,
        )}
        {field("Sample rate", details?.sampleRate ? details.sampleRate + " Hz" : read())}
        {field("Bits per sample", read(details?.bits))}
        {field("Format", containers[extension] || extension.toUpperCase() || unknown)}
        {field(
          "Encoding",
          details?.codec
            ? codecs[details.codec] || details.codec.replace(/^audio\//, "").toUpperCase()
            : read(),
        )}
        {field("Channels", read(details?.channels))}
        {field("Size", details?.size ? (details.size / 1048576).toFixed(2) + " MB" : read())}
        <hr />
        {field(
          "ReplayGain",
          <>
            {details === undefined ? (
              "…"
            ) : (
              <>
                Track gain ={" "}
                {gains?.track !== undefined ? decibels(gains.track) : gain(details?.trackGain)}
                <br />
                Album gain ={" "}
                {gains?.album !== undefined ? decibels(gains.album) : gain(details?.albumGain)}
              </>
            )}
            <button type="button" className="text-action" onClick={calculate}>
              Read/Calculate RG
            </button>
          </>,
        )}
        <hr />
        {field("Date added to library", +t.date_added ? date(+t.date_added * 1000) : unknown)}
        {field("Date modified", +t.date_modified ? date(+t.date_modified * 1000) : unknown)}
        {field("Date last played", lastPlayed ? date(lastPlayed) : "Never")}
        {field("Played", plays === 1 ? "1 time" : plays + " times")}
      </dl>
      <div className="dialog-buttons">
        <button type="button" onClick={edit}>
          Edit tags
        </button>
        <button type="button" onClick={close}>
          Done
        </button>
      </div>
    </>
  );
}

export type GainChoice = { album: boolean; reload: boolean; tags: boolean };
const choiceKey = "readReplayGain";
// The last choices, per device. Musicolet's defaults otherwise.
function rememberedChoice(): GainChoice {
  const choice = { album: false, reload: false, tags: false };
  try {
    return { ...choice, ...JSON.parse(localStorage.getItem(choiceKey) || "{}") };
  } catch {
    return choice;
  }
}

// Read/Calculate RG, laid out like Musicolet's: the song's file name, which gains to find, and
// what to do when MyMusic already knows a value or the file carries ReplayGain tags.
export function ReadReplayGain({
  t,
  albumSongs,
  busy,
  open,
  start,
}: {
  t: Track;
  albumSongs: number;
  busy: boolean;
  open: () => void;
  start: (choice: GainChoice) => void;
}) {
  const [choice, setChoice] = useState(rememberedChoice);
  const change = (next: Partial<GainChoice>) =>
    setChoice((old) => {
      const value = { ...old, ...next };
      try {
        localStorage.setItem(choiceKey, JSON.stringify(value));
      } catch {}
      return value;
    });
  const album = t.album?.trim();
  return (
    <div className="read-gain">
      <button type="button" className="gain-file" onClick={open}>
        {t.path.split("/").pop() || t.title}
      </button>
      <label className="check">
        <input type="checkbox" checked disabled />
        Track gain
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={choice.album && !!albumSongs}
          disabled={busy || !albumSongs}
          onChange={(e) => change({ album: e.target.checked })}
        />
        <span>
          Album gain
          <small>
            {albumSongs && album
              ? `${albumSongs} ${albumSongs === 1 ? "song" : "songs"} in ${album}`
              : "Unknown album"}
          </small>
        </span>
      </label>
      <fieldset disabled={busy}>
        <legend>If RG value is already known:</legend>
        <label>
          <input
            type="radio"
            name="known"
            checked={!choice.reload}
            onChange={() => change({ reload: false })}
          />
          Skip
        </label>
        <label>
          <input
            type="radio"
            name="known"
            checked={choice.reload}
            onChange={() => change({ reload: true })}
          />
          Reload
        </label>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>If embedded RG tags are available:</legend>
        <label>
          <input
            type="radio"
            name="embedded"
            checked={!choice.tags}
            onChange={() => change({ tags: false })}
          />
          Analyze audio file and calculate RG
        </label>
        <label>
          <input
            type="radio"
            name="embedded"
            checked={choice.tags}
            onChange={() => change({ tags: true })}
          />
          Prefer embedded RG tags
        </label>
      </fieldset>
      <button
        type="button"
        className="gain-start"
        disabled={busy}
        onClick={() => start({ ...choice, album: choice.album && !!albumSongs })}
      >
        {!busy
          ? "Read/Calculate RG"
          : choice.album && albumSongs > 1
            ? `Analyzing ${albumSongs} songs…`
            : "Analyzing…"}
      </button>
    </div>
  );
}
