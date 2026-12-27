import { TagField } from "./TagField";
import { LibraryBrowser,type BrowserSession } from "./LibraryBrowser";
import {categories,categoryTab,credits,type Category,albumName,groupSongs} from "./albumLibrary";
import { playPeriods, periodCounts } from "./playPeriods";
import { MostPlayedImage, artistRanks, makeReport } from "./MostPlayedImage";
import { NowPlayingPane } from "./NowPlayingPane";
import { GainTarget, defaultTarget, lufs } from "./GainTarget";
import { VolumeBoost } from "./VolumeBoost";
import { ReadReplayGain, SongInfo, decibels, type GainChoice } from "./SongInfo";
import { nameSplitter } from "./separators";
import { albumAccent, type AlbumAccent } from "./albumAccent";
import { exclude, folderOf, isExcluded } from "./folders";
import { ExcludedFolders } from "./ExcludedFolders";
import { SeparatorExceptions } from "./SeparatorExceptions";
import { SongFailures } from "./SongFailures";
import { controls as glyph } from "./PlayerIcons";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  ImagePlus,
  ListMusic,
  CirclePlay,
  Disc3,
  UserRound,
  Tag,
  Folder,
  FolderX,
  Library,
  Search,
  EllipsisVertical,
  Ellipsis,
  Heart,
  History,
  Flame,
  Ban,
  Clock3,
  Shuffle,
  Repeat,
  Repeat1,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Monitor,
  Smartphone,
  ArrowLeft,
  ArrowUpDown,
  Info,
  ListPlus,
  X,
  Music2,
  Plus,
  Minus,
  Settings,
  ChevronUp,
  ChevronDown,
  Check,
  ListEnd,
  Radio,
  Download,
  Upload,
  AudioLines,
  Pencil,
  Timer,
  Circle,
  CircleDot,
  GripVertical,
  Trash2,
} from "lucide-react";
type Track = Record<string, string>;
type Dict = Record<string, string[]>;
const fields = ["title", "album", "artist", "album_artist", "composer", "genre", "year", "track"];
const tabs = [
  "Queues",
  "Now playing",
  "Albums",
  "Artists",
  "Genres",
  "Folders",
  "Playlists",
  "Search",
  "Settings",
];
const icons = [
  ListMusic,
  CirclePlay,
  Disc3,
  UserRound,
  Tag,
  Folder,
  Library,
  Search,
  EllipsisVertical,
];
const smart = [
  "All songs",
  "Favorites",
  "Recently added",
  "Recently played",
  "Most played",
  "Not played",
];
const FilledHeart = () => <Heart fill="currentColor" style={{ color: "var(--accent)" }} />;
const special = [Library, Heart, Clock3, History, Flame, Ban];
// Hours keep counting past a day, for the length of a long queue.
const time = (ms: number) => {
  const minutes = new Date(Math.max(0, ms || 0)).toISOString().slice(14, 19);
  return ms >= 3600000
    ? String(Math.floor(ms / 3600000)).padStart(2, "0") + ":" + minutes
    : minutes;
};
const unique = (a: string[]) => Array.from(new Set(a));
const sort = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
// Progress of Calculate missing ReplayGain, which runs on the phone.
function fillStatus(g?: { phase: string; left: number; failed: number }) {
  if (g?.phase === "checking") return "On · Checking songs…";
  if (g?.phase === "measuring")
    return `On · ${g.left.toLocaleString()} ${g.left === 1 ? "song" : "songs"} left`;
  if (g?.failed)
    return `On · Could not measure ${g.failed.toLocaleString()} ${g.failed === 1 ? "song" : "songs"}`;
  return g ? "On · All songs done" : "On";
}
// Progress of Write tag edits to files, which runs on the phone. Pending edits are only in MyMusic.
function writeStatus(
  pending: number,
  w?: { phase: string; left: number; failed: number; error: string },
) {
  const songs = (n: number) => n.toLocaleString() + (n === 1 ? " song" : " songs");
  if (w?.phase === "asking") return "Approve the edit on your phone";
  if (w?.phase === "writing") return `Writing · ${songs(w.left)} left. Tap to stop`;
  if (w?.error && pending) return w.error;
  if (w?.failed) return `Could not write ${songs(w.failed)}`;
  return pending ? `${songs(pending)} waiting` : "All edits are in the song files";
}
function random(a: string[]) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) {
    let j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
// Edited artwork carries a mark from the tag overrides: "none" hides it and any other mark
// versions the URL, so the unversioned URL in a browser cache always stays the original.
// The file's modified time versions unedited art too, so art rewritten in place is fetched again.
function artUrl(id: string, t?: Track, large = false, mark = t?.artwork || "") {
  if (mark === "none") return "";
  const version = mark ? "?v=" + mark : t?.date_modified ? "?m=" + t.date_modified : "";
  return (large ? "api/cover/" : "api/art/") + id + version;
}

// Tone-map a small copy before the CSS blur so a bright patch can dim independently
// of darker colors on the same cover. The displayed album image stays untouched.
function useBackdrop(art: string, phone: boolean, light: boolean) {
  const [preview, setPreview] = useState<{ src: string; url: string }>();
  const src = art && !phone && !light ? "/" + art : "";
  useEffect(() => {
    if (!src) return;
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 48;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(image, 0, 0, 48, 48);
      const pixels = ctx.getImageData(0, 0, 48, 48);
      const rgb = pixels.data;
      for (let i = 0; i < rgb.length; i += 4) {
        const brightness = Math.sqrt(
          0.2126 * rgb[i] ** 2 + 0.7152 * rgb[i + 1] ** 2 + 0.0722 * rgb[i + 2] ** 2,
        );
        // Leave shadows alone and smoothly compress highlights toward 106/255.
        if (brightness <= 80) continue;
        const scale = (80 + 26 * (1 - Math.exp(-(brightness - 80) / 26))) / brightness;
        rgb[i] *= scale;
        rgb[i + 1] *= scale;
        rgb[i + 2] *= scale;
      }
      ctx.putImageData(pixels, 0, 0);
      setPreview({ src, url: canvas.toDataURL() });
    };
    image.src = src;
    return () => {
      image.onload = null;
    };
  }, [src]);
  if (!art || phone) return art;
  if (light) return "/" + art;
  return preview?.src === src ? preview.url : "";
}

// The accent colors of the art at this URL. The last song's stay until the next art has loaded.
function useAlbumAccent(src: string) {
  const [colors, setColors] = useState<AlbumAccent>();
  useEffect(() => {
    if (!src) return setColors(undefined);
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 48;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx?.drawImage(image, 0, 0, 48, 48);
      setColors(ctx ? albumAccent(ctx.getImageData(0, 0, 48, 48).data) : undefined);
    };
    image.onerror = () => setColors(undefined);
    image.src = src;
    return () => {
      image.onload = image.onerror = null;
    };
  }, [src]);
  return src ? colors : undefined;
}

function Art({ id, large = false, t }: { id?: string; large?: boolean; t?: Track }) {
  const src = id ? artUrl(id, t, large) : "";
  return (
    <span className="art">
      <Music2 />
      {src && (
        <img
          key={src}
          loading="lazy"
          src={src}
          onError={(e) => (e.currentTarget.style.display = "none")}
        />
      )}
    </span>
  );
}
// Scale a chosen picture down for the phone and return it as base64 JPEG with a preview URL.
async function readCover(file: Blob) {
  const picture = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.9));
  if (!blob) throw Error("Could not encode the image");
  const data = await new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.onerror = fail;
    reader.readAsDataURL(blob);
  });
  return { image: data.slice(data.indexOf(",") + 1), preview: URL.createObjectURL(blob) };
}
function CoverEditor({
  src,
  change,
  remove,
}: {
  src: string;
  change: () => void;
  remove: () => void;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const shown = !!src && !failed;
  return (
    <div className="cover-edit">
      <span className="art">
        <Music2 />
        {shown && <img src={src} alt="" onError={() => setFailed(true)} />}
      </span>
      <div>
        <button
          type="button"
          aria-label="Change album art"
          title="Change album art"
          onClick={change}
        >
          <glyph.Edit />
        </button>
        {shown && (
          <button
            type="button"
            aria-label="Remove album art"
            title="Remove album art"
            onClick={remove}
          >
            <glyph.Delete />
          </button>
        )}
      </div>
    </div>
  );
}
const gradientKey = "mymusic:menu-gradient";
const gradientOptions = ["All views", "Now playing only", "Never"] as const;
const logoOptions = ["Blended", "White", "Foreground", "Background"] as const;
type MenuGradient = (typeof gradientOptions)[number];

// Repeat settings as stored, which the phone's player reads, and the names shown for them.
const repeatNames: Record<string, string> = {
  Off: "Off",
  All: "Queue",
  One: "Song",
};
export default function Player({ phone = false }) {
  // The phone has no menu beside the player and no such setting: only Now playing has the gradient.
  const [menuGradient, setMenuGradient] = useState<MenuGradient>(
    phone ? "Now playing only" : "All views",
  );
  useEffect(() => {
    if (phone) return;
    try {
      const saved = localStorage.getItem(gradientKey);
      setMenuGradient(gradientOptions.find((option) => option === saved) ?? "All views");
    } catch {
      // Storage may be disabled.
    }
  }, [phone]);

  function chooseGradient(option: MenuGradient) {
    setMenuGradient(option);
    try {
      localStorage.setItem(gradientKey, option);
    } catch {
      // Keep the selection for this session.
    }
  }

  const [cutter, setCutter] = useState("");
  const editor = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    function close(event: MessageEvent) {
      if (
        event.origin === location.origin &&
        event.source === editor.current?.contentWindow &&
        (event.data === "close-cutter" || event.data?.op === "close-cutter")
      ) {
        setCutter("");
        void returnFromCutter(event.data.replacedId);
        if (typeof event.data.message === "string" && event.data.message)
          notice(event.data.message);
      }
    }
    if (phone) {
      (window as any).returnFromCutter = returnFromCutter;
      (window as any).loadPhotos = loadPhotos;
      return () => {
        delete (window as any).returnFromCutter;
        delete (window as any).loadPhotos;
      };
    }
    window.addEventListener("message", close);
    return () => window.removeEventListener("message", close);
  }, []);
  const importInput = useRef<HTMLInputElement>(null);
  const [tree, Y] = useState(""),
    [hierarchy, J] = useState(false);
  const [period, setPeriod] = useState("all"),
    [byArtist, B] = useState(false);
  const [tracks, setTracks] = useState<Track[]>([]),
    [db, D] = useState<any>(),
    [s, S] = useState<any>({}),
    [offline, O] = useState(false);
  // The phone opens on Now playing when its notification launched the app.
  const params=new URLSearchParams(location.search)
  const initialKind=(Object.keys(categories) as Category[]).find(k=>params.get(k))
  const sessions=useRef<Partial<Record<Category,BrowserSession>>>({})
  const libraryBack=useRef<()=>boolean>(undefined)
  const [tab,T]=useState(()=>initialKind?categoryTab(initialKind):params.has("now")?1:6),
    [page,P]=useState(initialKind?params.get(initialKind)!:""),
    [playlistFilter, setPlaylistFilter] = useState(false),
    [query, Q] = useState(""),
    [modal, M] = useState(""),
    [selected, A] = useState(""),
    [order, R] = useState(""),
    [limit, L] = useState(100),
    [artist, F] = useState<string>(initialKind && initialKind in credits?initialKind:"artist"),
    [msg, N] = useState("");
  // A queue opened on the Queues tab without playing it; "" shows the playing queue.
  const [viewing, V] = useState("");
  useEffect(() => V(""), [s.active]);
  // Set when a queue is opened, or its song changes, until that song has been scrolled to the middle.
  const [centering, setCentering] = useState(false);
  // Rows above a centered song stay unrendered, held open by a spacer, until scrolled to.
  const [skip, setSkip] = useState(0);
  const [rowHeight, setRowHeight] = useState(72);
  const [seek, setSeek] = useState<number>();
  // Unsaved album art in the tag editor: a new picture, or a mark ("none" removes, "" restores).
  const [cover, setCover] = useState<{ image?: string; preview?: string; mark?: string }>();
  const coverInput = useRef<HTMLInputElement>(null);
  const tagForm = useRef<HTMLFormElement>(null);
  useEffect(
    () => () => {
      if (cover?.preview) URL.revokeObjectURL(cover.preview);
    },
    [cover],
  );
  // The Change album art dialog over the tag editor, with the phone's newest photos.
  const [picker, setPicker] = useState(false);
  // Full-size album art from Song info or Now playing's cover, closed by Back before any dialog.
  // Now playing's follows the playing song.
  const [zoom, setZoom] = useState<"" | "info" | "now">("");
  useEffect(() => setZoom(""), [modal, selected]);
  const [savingArt, setSavingArt] = useState(false);
  // Read/Calculate RG runs on the phone, which analyzes one song or album at a time.
  const [gaining, setGaining] = useState(false);
  // Filters the playlists in the Add to playlists dialog.
  const [find, setFind] = useState("");
  useEffect(() => setFind(""), [modal]);
  const [photos, setPhotos] = useState<string[]>([]);
  async function loadPhotos() {
    try {
      const r = await fetch("api/photos");
      setPhotos(r.ok ? await r.json() : []);
    } catch {
      setPhotos([]);
    }
  }
  useEffect(() => {
    if (!picker || !phone) return;
    // A picture saved from Search Album Art shows up when the user comes back.
    const refresh = () => document.visibilityState === "visible" && loadPhotos();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [picker]);
  function changeArt() {
    setPicker(true);
    if (phone) (window as any).ReactNativeWebView?.postMessage("photos");
  }
  async function usePhoto(id: string) {
    try {
      const r = await fetch("api/photo/" + id + "?full=1");
      if (!r.ok) throw Error();
      setCover(await readCover(await r.blob()));
      setPicker(false);
    } catch {
      notice("Could not read this image");
    }
  }
  function searchArt(t: Track) {
    const form = tagForm.current ? new FormData(tagForm.current) : undefined;
    const words = ["album", "title", "artist"]
      .map((k) => String(form?.get(k) ?? t[k] ?? "").trim())
      .filter((v) => v && v !== "<unknown>");
    const url =
      "https://www.google.com/search?" +
      new URLSearchParams({ q: ["album art", ...words].join(" "), udm: "2" });
    if (phone) (window as any).ReactNativeWebView?.postMessage("open:" + url);
    else window.open(url, "_blank", "noopener");
  }
  const [ask, setAsk] = useState<any>();
  function prompt(question: string, value = "") {
    return new Promise<string | undefined>((resolve) => setAsk({ question, value, resolve }));
  }
  // A yes or no question in the same dialog, with the confirming button named by action.
  function approve(question: string, action: string) {
    return new Promise<boolean>((resolve) =>
      setAsk({ question, action, resolve: (v?: string) => resolve(v !== undefined) }),
    );
  }
  function finish(value?: string) {
    ask.resolve(value);
    setAsk(undefined);
  }
  const swipe = useRef(0);
  // The repeat mode just tapped, shown until the phone has saved it.
  const [tappedRepeat, setTappedRepeat] = useState("");
  const wantedRepeat = useRef("");
  // Removes a song from the queue as it is when a swipe ends, not as it was when it began.
  const unqueue = useRef((_id: string) => {});
  const last = useRef<any>({}),
    rev = useRef(0),
    audio = useRef<HTMLAudioElement | null>(null),
    loaded = useRef(-1),
    list = useRef<HTMLDivElement>(null);
  async function api(key: string, c?: any) {
    const r = await fetch(
      "api/" + key,
      c
        ? {
            method: "POST",
            body: JSON.stringify(c),
            headers: { "Content-Type": "application/json; charset=UTF-8" },
          }
        : {},
    );
    if (!r.ok) throw Error("Phone unavailable");
    return r.json();
  }
  function notice(m: string) {
    N(m);
    setTimeout(() => N(""), 4000);
  }
  // Saves the full-size art being viewed, as shown: the phone adds it to Pictures/MyMusic and the
  // Mac downloads it. Files are named "Artist - Album".
  async function saveArt(src: string, song?: Track) {
    setSavingArt(true);
    try {
      const r = await fetch(src);
      if (!r.ok) throw Error();
      const blob = await r.blob();
      const name =
        [song?.artist, song?.album || song?.title]
          .filter((v) => v && v !== "<unknown>")
          .join(" - ") || "Album art";
      if (phone) {
        const image = await new Promise<string>((done, fail) => {
          const reader = new FileReader();
          reader.onload = () => done(String(reader.result).split(",")[1]);
          reader.onerror = fail;
          reader.readAsDataURL(blob);
        });
        if (!(await api("save-art", { image, name })).saved) throw Error();
        notice("Saved to Pictures/MyMusic");
      } else {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = name + "." + ({ "image/png": "png", "image/webp": "webp" }[blob.type] || "jpg");
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        notice("Download started");
      }
    } catch {
      notice("Could not save album art. Try again.");
    } finally {
      setSavingArt(false);
    }
  }
  // Save the edit in MyMusic first, then ask the phone to write it into the song file.
  async function saveTags(id: string, args: Record<string, unknown>) {
    if (!(await send("tags", { name: id, ...args }))) return;
    try {
      const r = await api("write/" + id, {});
      if (r.written) notice("Tags saved to the song file");
      else if (r.error) notice(r.error + " Tags are kept in MyMusic.");
    } catch {
      notice("Lost the phone connection. Tags are kept in MyMusic. Answer any prompt on your phone.");
    }
  }
  // Write every edit that is only in MyMusic, after one approval on the phone, or stop doing so.
  async function writeAll(stop = false) {
    try {
      const r = await api(stop ? "write-stop" : "write-all", {});
      if (r.error) notice(r.error);
      // A phone app from before this setting does not know the request.
      else if (r.started === undefined) notice("Update MyMusic on the phone to write all edits.");
      else await send();
    } catch {
      notice("Phone unavailable");
    }
  }
  // Android asks on the phone before deleting, so only the Mac needs its own question first.
  async function deleteSong(song: Track) {
    if (
      !phone &&
      !(await approve(
        "Permanently delete " +
          song.title +
          " from your phone? This cannot be undone. Approve the prompt on your phone to finish.",
        "Delete",
      ))
    )
      return;
    try {
      const r = await api("delete/" + song.id, {});
      if (!r.deleted) return notice(r.error || "Could not delete the song.");
      await send();
      notice("Deleted " + song.title);
    } catch {
      notice("Could not delete the song. Check the phone connection and MyMusic update.");
    }
  }
  // The album's songs as the Albums tab groups them, for album gain.
  const albumSongs = (song?: Track) => {
    const name = song?.album?.trim();
    return name ? all.filter((x) => x.album?.trim() === name).map((x) => x.id) : [];
  };
  async function calculateGain(id: string, choice: GainChoice) {
    const album = choice.album ? albumSongs(map.get(id)) : [];
    setGaining(true);
    try {
      const r = await api("gain/" + id, {
        ...(album.length ? { album } : {}),
        reload: choice.reload,
        tags: choice.tags,
      });
      if (r.error) return notice(r.error);
      if (r.skipped) return notice("ReplayGain already known. Choose Reload to recalculate.");
      await send();
      notice(
        (r.analyzed ? "" : "From tags: ") +
          "Track gain = " +
          decibels(r.track) +
          (album.length ? " · Album gain = " + decibels(r.album) : ""),
      );
      // Song info shows the new values.
      M((m) => (m === "Read/Calculate RG" ? "Song info" : m));
    } catch {
      notice("Could not reach the phone. Try again.");
    } finally {
      setGaining(false);
    }
  }
  const [working,setWorking] = useState("");
  async function albumBatch(ids:string[],patch?:Record<string,string>,reload=false) {
    if (working || !ids.length) return;
    if (patch && !await approve("Apply these tags to "+ids.length+" songs and request file updates?", "Save")) return;
    let written = 0;
    try {
      if (!patch) {
        const releases=groupSongs(ids.map(id=>map.get(id)!).filter(Boolean),albumName)
        let index=0
        for(const tracks of releases.values()){
          setWorking("Reading ReplayGain · album "+(++index)+" of "+releases.size)
          const album=tracks.map(t=>t.id)
          for(const id of reload?album.slice(0,1):album){
            const result=await api("gain/"+id,{album,reload,tags:!reload,allTracks:true})
            if(result.error)return notice(result.error)
          }
        }
        await send();
        notice("ReplayGain processed for "+ids.length+" songs");
        return;
      }
      for (const [index,id] of ids.entries()) {
        setWorking("Saving tags · "+(index+1)+" of "+ids.length);
        if(!await send("tags",{name:id,value:{...db.tags[id],...patch}})) return;
        const r=await api("write/"+id,{});
        if(r.written)written++;
        await send();
      }
      notice("Tags saved in MyMusic. Updated "+written+" of "+ids.length+" files.");
    } catch {
      notice("Could not finish. Check the phone connection.");
    } finally {
      setWorking("");
    }
  }
  async function returnFromCutter(replacedId = "") {
    // The queue or output may have changed on the other device during editing.
    const current = await send();
    if (!current) {
      notice("Could not resume playback. Check the phone connection.");
      return;
    }
    if (!current.id || current.playing) return;
    if (current.id === replacedId) {
      audio.current?.removeAttribute("src");
      loaded.current = -1;
      await send("seek", { pos: 0 });
    }
    await send("play", { ensurePlaying: true });
  }
  async function send(op = "", args: any = {}) {
    try {
      const x = await api("state", op ? { op, version: rev.current, ...args } : undefined);
      if (x.conflict) {
        notice("Library changed. Please try again.");
        rev.current = 0;
        return;
      }
      if (x.limit) {
        notice("Remove a queue first (20 maximum)");
        return;
      }
      if (x.failed) {
        notice(x.failed);
        return;
      }
      // Gains measured in the background change the database without a new version.
      const measured = x.gains?.revision !== last.current.gains?.revision;
      const nextDb = x.version !== rev.current || measured ? await api("db") : undefined;
      const rescanned =
        x.libraryRevision !== last.current.libraryRevision;
      const nextTracks = rescanned ? await api("tracks") : undefined;
      // Apply both together: a tag edit written to its file leaves the database as the
      // rescanned tracks arrive, and the old values must not show in between.
      if (nextDb) {
        D(nextDb);
        rev.current = x.version;
      }
      if (nextTracks) {
        setTracks(nextTracks);
        if (audio.current && !x.playing) {
          audio.current.removeAttribute("src");
          loaded.current = -1;
        }
      }
      S(x);
      last.current = x;
      O(false);
      return x;
    } catch {
      O(true);
    }
  }
  // Shown before the phone answers, so quick taps on + and − each count.
  function setVolume(volume: number) {
    const { max } = last.current;
    volume = Math.max(0, Math.min(max, volume));
    last.current = { ...last.current, volume };
    S(last.current);
    send("volume", { value: volume });
  }
  useEffect(() => {
    let alive = true,
      ready = false;
    async function tick() {
      try {
        const a = audio.current,
          x = last.current;
        if (a && x.mac && x.playing && loaded.current === x.serial && !a.paused)
          await send("sync", { pos: Math.floor(a.currentTime * 1000), serial: x.serial });
        else await send();
        ready = last.current.libraryRevision !== undefined;
      } catch {
        O(true);
      }
      if (alive) setTimeout(tick, ready ? 850 : 2600);
    }
    tick();
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    if (!s.mac || !s.playing || offline) {
      a.pause();
      loaded.current = -1;
      return;
    }
    if (loaded.current !== s.serial) {
      loaded.current = s.serial;
      if (!a.src.endsWith("/audio/" + s.id)) a.src = "api/audio/" + s.id;
      a.currentTime = s.pos / 1000;
      a.playbackRate = +db.settings.speed || 1;
      a.play().catch((e) => {
        if (e.name === "NotAllowedError") M("Enable Mac audio");
      });
    }
  }, [s.serial, s.playing, s.mac, offline]);
  function go(i: number, p = "") {
    setPeriod("all");
    B(false);
    setPlaylistFilter(false);
    T(i);
    P(i === 2 && p ? p.trim() || "Unknown" : p);
    V("");
    Q("");
    R("");
    M("");
    L(100);
    setSkip(0);
    list.current?.scrollTo(0, 0);
    setCentering(i === 0);
  }
  const folderBack = useRef<() => boolean>(undefined);
  function back() {
    if (working) return;
    if (ask) finish();
    else if (picker) setPicker(false);
    else if (zoom) setZoom("");
    else if (modal === "Excluded folders" && folderBack.current?.()) return;
    else if (modal === "Read/Calculate RG") M("Song info");
    else if (modal) M("");
    else if (tab>=2 && tab<=4 && libraryBack.current?.()) return;
    else if (page) go(tab);
    else if (tab !== 6) go(6);
    else (window as any).ReactNativeWebView?.postMessage("exit");
  }
  // A tap on the phone's notification shows Now playing, closing whatever is over it.
  function showNowPlaying() {
    if (ask) finish();
    setPicker(false);
    setZoom("");
    go(1);
  }
  useEffect(() => {
    (window as any).showCategory = (kind:Category,name:string) => {
      if (ask) finish();
      setPicker(false);
      setZoom("");
      if(kind in credits) F(kind);
      go(categoryTab(kind),name);
    };
    (window as any).backMusic = back;
    (window as any).showNowPlaying = showNowPlaying;
  }, [page, tab, modal, ask, picker, zoom, working]);
  const prefs = db?.settings || {};
  // A mode that no longer exists, such as the old "Pause", plays as Off.
  const repeat: string =
    tappedRepeat || (prefs.repeat in repeatNames ? prefs.repeat : "Off");
  const splitNames = useMemo(() => {
    const split=nameSplitter(prefs.split || ";", prefs.splitKeep)
    return (name?:string)=>split(name?.trim()||"<unknown>")
  }, [prefs.split, prefs.splitKeep]);
  const excluded: string[] = prefs.excluded || [];
  const kept: string[] = prefs.splitKeep || [];
  // Tag edits MyMusic still keeps because their song files do not hold them yet.
  const unwritten = useMemo(
    () => tracks.filter((t) => db?.tags[t.id]).length,
    [tracks, db],
  );
  // The phone's scan already leaves out excluded folders. Filtering here too hides a folder as
  // soon as it is excluded, before the rescan arrives.
  const all = useMemo(
    () =>
      tracks
        .map((t) => ({ ...t, ...db?.tags[t.id], folder: folderOf(t.path) }) as Track)
        .filter(
          (t) => +t.duration >= (prefs.minimum || 0) * 1000 && !isExcluded(t.folder, excluded),
        ),
    [tracks, db],
  );
  const map = useMemo(() => new Map(all.map((t) => [t.id, t])), [all]);
  const lists: Dict = db?.lists || {},
    queues = db?.queues || {},
    queue = queues[s.active],
    names = Object.keys(queues),
    shown = viewing in queues ? viewing : s.active in queues ? s.active : names[0],
    viewed = queues[shown],
    fav = lists.Favorites || [];
  const kind:Category|undefined=tab===2?"album":tab===3?artist as Category:tab===4?"genre":undefined;
  const group=tab===5?"folder":"";
  const groups=useMemo(()=>{
    const out=new Map<string,string[]>()
    if(group)for(const t of all){
      const n=t.folder?.trim()||"Unknown"
      if(!out.has(n))out.set(n,[])
      out.get(n)!.push(t.id)
    }
    return out
  },[all,group])
  const source = page || tabs[tab],
    title = tab === 0 ? shown || "Queues" : source;
  const branches = useMemo(() => {
    if (tab !== 5 || !hierarchy) return [];
    return unique(
      [...groups.keys()]
        .filter((n) => n.startsWith(tree))
        .map((n) => n.slice(tree.length).split("/")[0])
        .filter(Boolean),
    ).sort(sort);
  }, [tree, hierarchy, groups, tab]);
  const day = new Date().setHours(0, 0, 0, 0);
  const periods = useMemo(() => playPeriods(db?.history, new Date(day)), [db, day]);
  const selectedPeriod = periods.find((p) => p.id === period) ?? periods[0];
  const plays = useMemo<Record<string, number>>(
    () =>
      selectedPeriod.id === "all"
        ? db?.counts || {}
        : periodCounts(db?.history, selectedPeriod.id, new Date(day)),
    [db, selectedPeriod, day],
  );
  const filterQueue =
    tab === 0 ? viewed : tab === 6 && page && page !== "Favorites" ? queues[page] : undefined;
  const favoritesOnly = filterQueue ? !!filterQueue.favoritesOnly : tab === 6 && playlistFilter;
  const favorites = useMemo(() => new Set(fav), [fav]);
  // The whole list in its shown order, before any search.
  const unsearched = useMemo(() => {
    let a: Track[] = [];
    if (tab === 0) a = (viewed?.ids || []).map((i: string) => map.get(i)).filter(Boolean);
    else if (group && page) a = groups.get(page)?.map((i) => map.get(i)!) || [];
    else if (tab === 6 && lists[page]) a = lists[page].map((i) => map.get(i)!).filter(Boolean);
    else if (tab === 7 || (tab === 6 && page)) {
      a = all.slice();
      if (page === smart[2]) a.sort((a, b) => +b.date_added - +a.date_added);
      if (page === smart[3])
        a = a.filter((t) => db.recent[t.id]).sort((a, b) => db.recent[b.id] - db.recent[a.id]);
      if (page === smart[4])
        a = a.filter((t) => plays[t.id]).sort((a, b) => plays[b.id] - plays[a.id]);
      if (page === smart[5]) a = a.filter((t) => !db.counts[t.id]);
    }
    if (order)
      a.sort((a, b) =>
        order === "Plays"
          ? (plays[b.id] || 0) - (plays[a.id] || 0)
          : sort(a[order] || "", b[order] || ""),
      );
    return a;
  }, [all, tab, page, order, groups, viewed, plays]);
  const unfiltered = useMemo(() => {
    const search = query.toLowerCase().trim();
    return search
      ? unsearched.filter((t) =>
          [...fields, "path"].some((k) => t[k]?.toLowerCase().includes(search)),
        )
      : unsearched;
  }, [unsearched, query]);
  const rows = useMemo(
    () => (favoritesOnly ? unfiltered.filter((track) => favorites.has(track.id)) : unfiltered),
    [unfiltered, favoritesOnly, favorites],
  );
  // An inactive queue marks the song it will resume from rather than the one playing.
  const mark = tab === 0 && shown !== s.active ? viewed?.ids[viewed.index || 0] : s.id;
  const from = Math.min(skip, Math.max(0, rows.length - 50));
  // Follow the queue's current song as it changes, unless searching or moving a row.
  useLayoutEffect(() => {
    if (
      tab === 0 &&
      !query &&
      !list.current?.classList.contains("sorting") &&
      !list.current?.querySelector("[data-swiping]")
    )
      setCentering(true);
  }, [mark, shown]);
  useLayoutEffect(() => {
    if (!centering) return;
    const index = rows.findIndex((t) => t.id === mark);
    // The song may be among the unrendered rows above, such as when the queue starts over.
    if (index >= 0 && index < from) {
      setSkip(Math.max(0, index - 50));
      return L(Math.max(100, index + 50));
    }
    // Rows load in batches, so first render those around the song.
    if (index >= 0 && limit < Math.min(index + 50, rows.length)) {
      setSkip(Math.max(0, index - 50));
      return L(index + 50);
    }
    const box = list.current,
      row = box?.querySelectorAll<HTMLElement>("[data-row]")[index - from];
    if (box && row) {
      // The spacer above has to be the right height before scrolling.
      if (row.offsetHeight !== rowHeight) return setRowHeight(row.offsetHeight);
      const a = box.getBoundingClientRect(),
        b = row.getBoundingClientRect();
      box.scrollTop += b.top + b.height / 2 - (a.top + a.height / 2);
    }
    setCentering(false);
  }, [centering, limit, rowHeight, skip]);
  const gradient =
    tab === 1 && menuGradient === "Never"
      ? "player"
      : tab === 1 || menuGradient === "All views"
        ? "full"
        : undefined;
  const now = map.get(s.id);
  const art = gradient && s.id ? artUrl(s.id, now) : "";
  const backdrop = useBackdrop(art, phone, prefs.theme === "Light");
  // Album art is the default, but a color chosen before that option existed is kept.
  const accentFromArt: boolean = prefs.accentFromArt ?? !prefs.accent;
  const accentArt = accentFromArt && s.id ? artUrl(s.id, now) : "";
  const artAccent = useAlbumAccent(accentArt && !phone ? "/" + accentArt : accentArt);
  // The chosen color also stands in for songs without art or whose art has no color.
  const chosenAccent = prefs.accent || "#65ffac";
  const accent = artAccent?.dark || chosenAccent;
  const themeAccent = artAccent && prefs.theme === "Light" ? artAccent.light : accent;
  if (!db)
    return (
      <main className="splash">
        <AudioLines size={60} />
        <h2>MyMusic</h2>
        {offline ? "Open MyMusic on your phone and check Tailscale." : "Reading your library…"}
      </main>
    );
  const t = map.get(selected),
    ids = rows.map((x) => x.id);
  const current = tab === 0 ? viewed?.ids : tab === 6 ? lists[page] : undefined;
  const positions: string[] =
    favoritesOnly && current ? current.filter((id: string) => favorites.has(id)) : current || [];
  function play(id: string, shuffle = false) {
    M("");
    if (!ids.length) return;
    // A song picked from a search in a playlist or queue still plays within the whole list.
    const listed = !shuffle && (tab === 0 || tab === 6) ? unsearched : unfiltered;
    const full = tab === 0 && (!order || favoritesOnly) ? viewed.ids : listed.map((t) => t.id);
    const data = unique(full);
    const visible = unique(ids);
    const tracks = shuffle ? replaceSlots(data, visible, random(visible)) : data;
    send("queue", {
      name: title,
      ids: tracks,
      favoritesOnly,
      index: shuffle
        ? tracks.findIndex((i) => !favoritesOnly || favorites.has(i))
        : tracks.indexOf(id),
    });
  }
  // Replace only the slots occupied by the visible tracks, preserving hidden positions.
  function replaceSlots(full: string[], visible: string[], reordered: string[]) {
    const slots = new Set(visible);
    let next = 0;
    return full.map((id) => (slots.has(id) ? reordered[next++] : id));
  }
  function edit(name: string, ids: string[]) {
    D({ ...db, lists: { ...lists, [name]: ids } });
    send("list", { name, ids });
  }
  function add(name: string, id: string) {
    const a = lists[name] || [];
    edit(name, a.includes(id) ? a.filter((i) => i !== id) : [...a, id]);
  }
  async function create(id?: string, name = "") {
    const n = (await prompt("Playlist name", name))?.trim();
    if (!n) return;
    if (n in lists || smart.includes(n)) return notice("That name is already in use");
    edit(n, id ? [id] : []);
  }
  function update(a: string[]) {
    if (tab !== 0) return edit(page, a);
    // While the current song stays, playback carries on; removing it moves to the song after it.
    const active = shown === s.active,
      keep = a.includes(mark),
      index = keep ? a.indexOf(mark) : Math.max(0, Math.min(current.indexOf(mark), a.length - 1));
    D({ ...db, queues: { ...queues, [shown]: { ...viewed, ids: a, index } } });
    send("queue", {
      name: shown,
      ids: a,
      index,
      pos: keep ? (active ? s.pos : viewed.pos) : 0,
      play: s.playing,
      background: !active || keep,
    });
  }
  function view(n: string) {
    V(n);
    L(100);
    setSkip(0);
    list.current?.scrollTo(0, 0);
    setCentering(true);
  }
  // Shuffle keeps the queue's current song first, so playback is not interrupted.
  async function shuffleQueue(name: string) {
    const q = queues[name];
    if (!q?.ids.length || !(await approve("Shuffle this queue?", "Shuffle"))) return;
    const first = name === s.active ? s.id : q.ids[q.index || 0];
    const playable = q.favoritesOnly ? q.ids.filter((id: string) => favorites.has(id)) : q.ids;
    if (!playable.includes(first)) return;
    const rest = playable.slice();
    rest.splice(rest.indexOf(first), 1);
    const shuffled = [first, ...random(rest)];
    const tracks = replaceSlots(q.ids, playable, shuffled);
    send("queue", {
      name,
      ids: tracks,
      index: tracks.indexOf(first),
      pos: name === s.active ? s.pos : q.pos,
      background: true,
    });
  }
  async function removeQueues(remove: string[], question: string) {
    if (!remove.length || !(await approve(question, "Remove"))) return;
    send("delete", { name: remove[0], names: remove });
  }
  async function renameQueue(old: string) {
    const n = (await prompt("Queue name", old))?.trim();
    if (!n || n === old) return;
    if (n in queues) return notice("That name is already in use");
    D({ ...db, queues: Object.fromEntries(names.map((k) => [k === old ? n : k, queues[k]])) });
    if (shown === old) V(n);
    send("rename-queue", { old, name: n });
  }
  function moveQueue(from: number, to: number) {
    const a = names.slice();
    a.splice(to, 0, ...a.splice(from, 1));
    D({ ...db, queues: Object.fromEntries(a.map((k) => [k, queues[k]])) });
    send("arrange", { names: a });
  }
  // Move a song by its row position, which skips songs missing from the library.
  function moveSong(from: number, to: number) {
    const reordered = ids.slice();
    reordered.splice(to, 0, ...reordered.splice(from, 1));
    update(replaceSlots(current, ids, reordered));
  }
  // Drag a row by its handle: the row follows the finger, the rows it passes slide aside and
  // the list scrolls near its edges. The new order renders before the offsets are cleared.
  function dragRow(e: React.PointerEvent, from: number, drop: (from: number, to: number) => void) {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget as HTMLElement,
      row = handle.closest<HTMLElement>("[data-row]")!,
      parent = row.parentElement!,
      items = Array.from(parent.children).filter(
        (x): x is HTMLElement => x instanceof HTMLElement && "row" in x.dataset,
      ),
      box = row.closest<HTMLElement>(".list, .dialog")!,
      size = row.offsetHeight,
      start = e.clientY,
      top = box.scrollTop;
    let y = start,
      to = from,
      frame = 0;
    handle.setPointerCapture(e.pointerId);
    parent.classList.add("sorting");
    row.classList.add("dragging");
    function layout() {
      // Kept within the rows, so the moving row never stretches the scroll area.
      const dy = Math.max(
        -from * size,
        Math.min((items.length - 1 - from) * size, y - start + box.scrollTop - top),
      );
      to = from + Math.round(dy / size);
      items.forEach((x, k) => {
        x.style.transform =
          x === row
            ? `translateY(${dy}px)`
            : k > from && k <= to
              ? `translateY(${-size}px)`
              : k < from && k >= to
                ? `translateY(${size}px)`
                : "";
      });
    }
    function scroll() {
      const r = box.getBoundingClientRect(),
        edge = 60,
        v = y < r.top + edge ? y - r.top - edge : y > r.bottom - edge ? y - r.bottom + edge : 0;
      if (v) {
        box.scrollTop += v / 4;
        layout();
      }
      frame = requestAnimationFrame(scroll);
    }
    function move(ev: PointerEvent) {
      y = ev.clientY;
      layout();
    }
    function end(ev: PointerEvent) {
      cancelAnimationFrame(frame);
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      parent.classList.remove("sorting");
      row.classList.remove("dragging");
      items.forEach((x) => (x.style.transform = ""));
      if (ev.type === "pointerup" && to !== from) flushSync(() => drop(from, to));
    }
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    frame = requestAnimationFrame(scroll);
  }
  unqueue.current = (id) => {
    if (tab === 0 && current?.includes(id)) update(current.filter((i: string) => i !== id));
  };
  // Swipe a queue row to either side to remove its song. Vertical movement is left to scrolling.
  function swipeRow(e: React.PointerEvent<HTMLElement>, id: string) {
    if (!e.isPrimary || e.pointerType === "mouse" || (e.target as Element).closest(".handle"))
      return;
    const row = e.currentTarget,
      pointer = e.pointerId,
      width = row.offsetWidth,
      x = e.clientX,
      y = e.clientY;
    let dx = 0,
      swiping = false,
      speed = 0,
      lastX = x,
      lastTime = e.timeStamp;
    const far = () => Math.abs(dx) > width * 0.35;
    // Far enough, or a quick flick that is still moving away.
    const removes = () => far() || (Math.abs(dx) > 48 && speed * Math.sign(dx) > 0.6);
    function stop() {
      row.removeEventListener("pointermove", move);
      row.removeEventListener("pointerup", end);
      row.removeEventListener("pointercancel", end);
    }
    function move(ev: PointerEvent) {
      if (ev.pointerId !== pointer) return;
      dx = ev.clientX - x;
      if (!swiping) {
        const dy = Math.abs(ev.clientY - y);
        if (Math.max(Math.abs(dx), dy) < 10) return;
        if (Math.abs(dx) <= dy) return stop();
        swiping = true;
        row.setPointerCapture(pointer);
      }
      if (ev.timeStamp > lastTime) {
        speed = (ev.clientX - lastX) / (ev.timeStamp - lastTime);
        lastX = ev.clientX;
        lastTime = ev.timeStamp;
      }
      row.dataset.swiping = far() ? "remove" : "";
      row.style.transform = `translateX(${dx}px)`;
    }
    function end(ev: PointerEvent) {
      if (ev.pointerId !== pointer) return;
      stop();
      if (!swiping) return;
      // Letting go must not also play the song.
      const block = (click: Event) => {
        click.stopPropagation();
        click.preventDefault();
      };
      row.addEventListener("click", block, true);
      setTimeout(() => row.removeEventListener("click", block, true), 50);
      // A finger that rests before lifting is not a flick.
      if (ev.timeStamp - lastTime > 80) speed = 0;
      const remove = ev.type === "pointerup" && removes();
      if (remove) row.dataset.swiping = "remove";
      const slide = row.animate(
        { transform: [`translateX(${dx}px)`, `translateX(${remove ? width * Math.sign(dx) : 0}px)`] },
        { duration: 160, easing: "ease-out", fill: "forwards" },
      );
      slide.onfinish = () => {
        if (remove) flushSync(() => unqueue.current(id));
        // The row is gone once its song is removed; otherwise put it back.
        row.style.transform = "";
        delete row.dataset.swiping;
        slide.cancel();
      };
    }
    row.addEventListener("pointermove", move);
    row.addEventListener("pointerup", end);
    row.addEventListener("pointercancel", end);
  }
  const handle = (label: string, fn: (e: React.PointerEvent) => void) => (
    <span className="handle" role="button" aria-label={label} title={label} onPointerDown={fn}>
      {phone ? <glyph.Drag /> : <GripVertical />}
    </span>
  );
  async function saveList() {
    const n = (await prompt("New playlist name"))?.trim();
    if (!n) return;
    if (n in lists || smart.includes(n)) return notice("That name is already in use");
    edit(n, ids);
    notice("Saved as " + n);
  }
  function change(delta: number) {
    if (!delta) {
      update(current.filter((id: string) => id !== selected));
    } else {
      const i = positions.indexOf(selected);
      if (i < 0) return;
      const reordered = positions.slice();
      reordered.splice(i, 1);
      reordered.splice(Math.max(0, i + delta), 0, selected);
      R("");
      update(replaceSlots(current, positions, reordered));
    }
    M("");
  }
  function cfg(key: string, value: any) {
    configure({ [key]: value });
  }
  function configure(changes: Record<string, any>) {
    send("settings", { value: { ...prefs, ...changes } });
  }
  // Each tap moves to the next mode. The phone takes one change at a time, so taps made while
  // one is being saved only change which mode is saved after it.
  async function cycleRepeat() {
    const modes = Object.keys(repeatNames);
    const saving = !!wantedRepeat.current;
    wantedRepeat.current = modes[(modes.indexOf(repeat) + 1) % modes.length];
    setTappedRepeat(wantedRepeat.current);
    if (saving) return;
    let saved = "";
    while (saved !== wantedRepeat.current) {
      saved = wantedRepeat.current;
      if (!(await send("settings", { value: { ...prefs, repeat: saved } }))) break;
    }
    wantedRepeat.current = "";
    setTappedRepeat("");
  }
  function menu(i: string, m = "Song") {
    A(i);
    M(m);
  }
  // Open a song's artist or genre page, or ask which one when its tag names several.
  function browse(id: string, key: string) {
    const list = splitNames(map.get(id)?.[key]);
    const genre = key === "genre";
    if (!genre) F(key);
    if (list.length === 1) go(genre ? 4 : 3, list[0]);
    else menu(id, genre ? "Go to genre" : "Go to artist");
  }
  function exportFile(name: string, text: string) {
    if (phone) {
      send("export", { name, value: text });
      notice("Exporting to Downloads/MyMusic");
      return;
    }
    const link = document.createElement("a");
    link.download = name;
    link.href = URL.createObjectURL(new Blob([text]));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  }
  // Buttons flash the accent color when tapped, except those given an on or off state. Play and
  // pause pass false to never flash.
  const btn = (Icon: any, label: string, fn: () => void, on?: boolean) => (
    <button
      aria-label={label}
      title={label}
      className={on ? "on" : on === false ? "off" : ""}
      onClick={fn}
    >
      <Icon />
    </button>
  );
  const line = (Icon: any, label: string, fn: () => void, desc?: string) => (
    <button key={label} className="row" onClick={fn}>
      <Icon />
      <span>
        {label}
        {desc && <small>{desc}</small>}
      </span>
    </button>
  );
  const editTags = () => {
    setCover(undefined);
    setPicker(false);
    M("Edit tags");
  };
  const device = btn(
    s.mac ? Monitor : Smartphone,
    "Playback device",
    () => M("Playback device"),
    s.mac,
  );
  const transport = (
    <div className="controls">
      {btn(glyph.Previous, "Previous", () => send("prev"))}
      {btn(glyph.Back, "Back 10 seconds", () => send("seek", { pos: s.pos - 10000 }))}
      <div className="primary">
        {btn(
          s.playing ? glyph.Pause : glyph.Play,
          s.playing ? "Pause" : "Play",
          () => (now ? send("play") : go(6, smart[0])),
          false,
        )}
      </div>
      {btn(glyph.Forward, "Forward 10 seconds", () =>
        send("seek", { pos: Math.min(s.pos + 10000, +now?.duration! || s.pos + 10000) }),
      )}
      {btn(glyph.Next, "Next", () => send("next"))}
    </div>
  );
  const clock = (ms: number) => (phone ? time(ms).replace(/^0/, "") : time(ms));
  const progress = (
    <div className="progress">
      <span>{clock(seek ?? s.pos)}</span>
      <input
        aria-label="Position"
        style={
          {
            "--position": Math.min(100, ((seek ?? s.pos) * 100) / (+now?.duration! || 1)) + "%",
          } as React.CSSProperties
        }
        type="range"
        min={0}
        max={now?.duration || 1}
        value={seek ?? s.pos}
        onChange={(e) => setSeek(+e.target.value)}
        onPointerUp={(e) => {
          send("seek", { pos: +e.currentTarget.value });
          setSeek(undefined);
        }}
        onKeyUp={(e) => {
          send("seek", { pos: +e.currentTarget.value });
          setSeek(undefined);
        }}
      />
      <span>{clock(+now?.duration!)}</span>
    </div>
  );

  const player = (
    <section
      className="player"
      onTouchStart={(e) => (swipe.current = e.touches[0].clientY)}
      onTouchEnd={(e) => {
        const d = swipe.current - e.changedTouches[0].clientY;
        if (Math.abs(d) > 85) send(d > 0 ? "next" : "prev");
      }}
    >
      <div
        className="cover"
        // Only a loaded picture opens, so a song without art shows no empty view.
        onClick={(e) => e.currentTarget.querySelector("img")?.naturalWidth && setZoom("now")}
      >
        <Art id={s.id} large t={now} />
      </div>
      <div className="details">
        <b>{now?.title || "Choose a song"}</b>
        <button onClick={() => now && browse(s.id, "artist")}>
          {now?.artist || "Browse your library"}
        </button>
        <button onClick={() => now && go(2, now.album || "Unknown")}>{now?.album}</button>
      </div>
      {now && (
        <div className="actions">
          {btn(Heart, "Favorite", () => add("Favorites", s.id), fav.includes(s.id))}
          {btn(Info, "Song info", () => menu(s.id, "Song info"))}
          {btn(ListPlus, "Add to playlists", () => menu(s.id, "Playlists"))}
          {btn(Ellipsis, "Song options", () => menu(s.id))}
          {device}
          {btn(
            repeat === "One" ? Repeat1 : Repeat,
            "Repeat " + repeatNames[repeat],
            cycleRepeat,
            repeat !== "Off",
          )}
          {btn(Shuffle, "Shuffle queue", () => shuffleQueue(s.active))}
        </div>
      )}
      {progress}
      <div className="actions">
        {btn(glyph.Volume, "Volume", () => M("Volume"))}
        {transport}
        {btn(glyph.Levels, "Speed and pitch", () => M("Speed and pitch"))}
      </div>
    </section>
  );
  const filter = (n: string) => n.toLowerCase().includes(query.toLowerCase());
  const browsing = tab === 0 || tab === 7 || !!page;
  return (
    <main
      data-gradient={gradient}
      data-art-accent={!!artAccent || undefined}
      className={(phone ? "phone " : "") + (prefs.theme || "")}
      style={
        {
          "--accent": themeAccent,
          "--artwork": backdrop ? `url("${backdrop}")` : "none",
        } as any
      }
    >
      {cutter && (
        <iframe
          ref={editor}
          title="Audio cutter"
          src={cutter}
          style={{
            position: "fixed",
            inset: 0,
            width: "100%",
            height: "100%",
            border: 0,
            background: "#101312",
            zIndex: 10000,
          }}
        />
      )}
      {!phone && (
        <audio
          ref={audio}
          onEnded={() => send("sync", { serial: s.serial, end: true })}
          onError={() =>
            s.mac && send("sync", { serial: s.serial, error: "Mac could not play this format" })
          }
        />
      )}
      <nav>
        <h2>
          <AudioLines />
          MyMusic
        </h2>
        {icons.map((Icon, i) => (
          <button
            key={i}
            title={tabs[i]}
            aria-label={tabs[i]}
            className={i === tab ? "active" : ""}
            onClick={() => {
              const target=i===2?"album":i===3?artist as Category:i===4?"genre":undefined
              go(i,target&&i!==tab?sessions.current[target]?.page:"")
            }}
          >
            <Icon />
            <span>{tabs[i]}</span>
          </button>
        ))}
      </nav>
      <article>
        {tab === 0 &&
          (viewed ? (
            <>
              <div className="queue-pick">
                <button className="picker" aria-label="Choose queue" onClick={() => M("Queues")}>
                  <b>
                    {names.indexOf(shown) + 1}. {shown}
                  </b>
                  <ChevronDown />
                </button>
                {btn(X, "Remove queue", () => removeQueues([shown], "Remove " + shown + "?"))}
              </div>
              <header className="queue-tools">
                {btn(Shuffle, "Shuffle queue", () => shuffleQueue(shown))}
                {btn(ArrowUpDown, "Sort", () => M("Sort"))}
                <button
                  className="count"
                  title="Scroll to current song"
                  onClick={() => {
                    // A search may be hiding the current song.
                    Q("");
                    setCentering(true);
                  }}
                >
                  <span>
                    <b>{positions.indexOf(mark) + 1}</b> / {positions.length}
                  </span>
                  <small>
                    <Timer />
                    {time(
                      positions.reduce(
                        (n: number, i: string) => n + (Number(map.get(i)?.duration) || 0),
                        0,
                      ),
                    ).replace(/^0(?=\d:)/, "")}
                  </small>
                </button>
                {!phone && device}
                {btn(Ellipsis, "Queue options", () => M("List options"))}
              </header>
            </>
          ) : (
            <p>Play a song to start a queue.</p>
          ))}
        {tab !== 1 && tab !== 0 && !kind && (
          <header>
            {page && btn(ArrowLeft, "Back", back)}
            <b>{title}</b>
            {browsing && <small>{rows.length} songs</small>}
            {device}
            {browsing && btn(Shuffle, "Shuffle all", () => play("", true))}
            {browsing && btn(ArrowUpDown, "Sort", () => M("Sort"))}
            {current && btn(Ellipsis, "List options", () => M("List options"))}
          </header>
        )}
        {tab === 6 && page === smart[4] && (
          <>
            <div className="poster-entry">
              <button onClick={() => B(!byArtist)}>{byArtist ? "Songs" : "Artists"}</button>
              <button onClick={() => M("Most played image")}><ImagePlus size={19}/>Create image</button>
            </div>
            <div className="chips">
              {periods.map(({ id, label }) => (
                <button
                  key={id}
                  className={selectedPeriod.id === id ? "on" : ""}
                  aria-pressed={selectedPeriod.id === id}
                  onClick={() => setPeriod(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </>
        )}
        {kind ? (
          <LibraryBrowser sessions={sessions} key={kind} kind={kind} switchArtist={F} reserved={smart} all={all} db={db} split={splitNames} page={page} open={P}
            backRef={libraryBack} Art={Art} phone={phone} device={device} current={s.id}
            active={s.active} menu={(id,m)=>{setCover(undefined);menu(id,m)}}
            send={send} prompt={prompt} notice={notice} random={random} batch={albumBatch}/>
        ) : tab === 1 ? (
          player
        ) : (
          <div
            className="list"
            ref={list}
            onScroll={(e) => {
              const el = e.currentTarget;
              if (el.scrollTop + el.clientHeight > el.scrollHeight - 600) L(limit + 100);
              const above = Math.floor(el.scrollTop / rowHeight);
              if (above - 15 < skip) setSkip(Math.max(0, above - 50));
            }}
          >
            {tab === 6 && !page && (
              <>
                {smart.map((n, i) => filter(n) && line(special[i], n, () => go(6, n)))}
                <h4>Your playlists {btn(Plus, "New playlist", () => create())}</h4>
                {Object.keys(lists)
                  .filter((n) => n !== "Favorites" && filter(n))
                  .sort(sort)
                  .map((n) => line(ListMusic, n, () => go(6, n), lists[n].length + " songs"))}
              </>
            )}
            {tab === 5 && !page && (
              <>
                <div className="chips">
                  <button
                    onClick={() => {
                      J(!hierarchy);
                      Y("");
                    }}
                  >
                    {hierarchy ? "All folders" : "Folder tree"}
                  </button>
                  {hierarchy && tree && (
                    <button
                      onClick={() =>
                        Y(
                          tree.split("/").slice(0, -2).join("/") +
                            (tree.split("/").length > 2 ? "/" : ""),
                        )
                      }
                    >
                      ↑ {tree}
                    </button>
                  )}
                </div>
                {hierarchy && (
                  <>
                    {tree &&
                      groups.has(tree.slice(0, -1)) &&
                      line(Music2, "Songs in this folder", () => go(5, tree.slice(0, -1)))}
                    {branches.filter(filter).map((n) =>
                      line(Folder, n, () => {
                        if ([...groups.keys()].some((g) => g.startsWith(tree + n + "/")))
                          Y(tree + n + "/");
                        else go(5, tree + n);
                        Q("");
                      }),
                    )}
                  </>
                )}
              </>
            )}
            {group && !page && !(tab === 5 && hierarchy) && (
              <div>
                {[...groups.keys()]
                  .filter(filter)
                  .sort(sort)
                  .slice(0, limit)
                  .map((n) => (
                    <button key={n} className="row" onClick={() => go(tab, n)}>
                      <Art id={groups.get(n)![0]} t={map.get(groups.get(n)![0])} />
                      <span>
                        {n}
                        <small>{groups.get(n)!.length} songs</small>
                      </span>
                    </button>
                  ))}
              </div>
            )}
            {selectedPeriod.id !== "all" && !Object.keys(plays).length && (
              <p>No plays recorded for this period.</p>
            )}
            {byArtist &&
              artistRanks(rows, plays, splitNames)
                .slice(0, limit)
                .map(([n, v]) =>
                  line(
                    UserRound,
                    n,
                    () => {
                      F("artist");
                      go(3, n);
                    },
                    v + " plays",
                  ),
                )}
            {browsing &&
              !byArtist &&
              from > 0 && <div style={{ height: from * rowHeight }} />}
            {browsing &&
              !byArtist &&
              rows.slice(from, limit).map((r, i) => (
                <div
                  key={r.id + ":" + (from + i)}
                  data-row
                  aria-current={(tab === 0 && shown === s.active && r.id === s.id) || undefined}
                  className={
                    "track " + (r.id === mark ? "on" : "") + (tab === 0 ? " swipeable" : "")
                  }
                  onPointerDown={tab === 0 ? (e) => swipeRow(e, r.id) : undefined}
                >
                  {current &&
                    !order &&
                    !query &&
                    handle("Drag to move " + r.title, (e) =>
                      dragRow(e, i, (a, b) => moveSong(from + a, from + b)),
                    )}
                  <button className="row" onClick={() => play(r.id)}>
                    <Art id={r.id} t={r} />
                    <span>
                      {r.title}
                      <small>{r.artist}</small>
                      <small>{r.album}</small>
                    </span>
                    <aside>
                      {!!plays[r.id] && <em>{plays[r.id]}</em>}
                      <small>{time(+r.duration)}</small>
                    </aside>
                  </button>
                  {btn(Ellipsis, "Options for " + r.title, () => menu(r.id))}
                </div>
              ))}
            {browsing && !rows.length && (
              <p>
                {favoritesOnly
                  ? query.trim()
                    ? "No favorites match your search"
                    : "No favorites in this list"
                  : "No songs here yet"}
              </p>
            )}
            {tab === 8 && (
              <>
                <h4>Playback</h4>
                {line(
                  AudioLines,
                  "ReplayGain on phone",
                  () => cfg("normalize", !prefs.normalize),
                  prefs.normalize ? "Reduce volume using track gain" : "Off",
                )}
                {prefs.normalize &&
                  line(
                    AudioLines,
                    "ReplayGain level",
                    () => M("ReplayGain level"),
                    lufs(prefs.gainTarget ?? defaultTarget),
                  )}
                {line(
                  ListMusic,
                  "Gapless playback on phone",
                  () => cfg("gapless", prefs.gapless === false),
                  prefs.gapless === false ? "Off" : "No pause between songs",
                )}
                {line(
                  Radio,
                  "Crossfade on phone",
                  () => M("Crossfade"),
                  prefs.fade ? prefs.fade + " seconds" : "Off",
                )}
                {line(
                  s.mac ? Monitor : Smartphone,
                  "Playback device",
                  () => M("Playback device"),
                  s.mac ? "Mac" : "Phone",
                )}
                {line(AudioLines, "Speed and pitch", () => M("Speed and pitch"))}
                {line(Repeat, "Repeat", cycleRepeat, repeatNames[repeat])}
                <h4>Library</h4>
                {line(
                  Clock3,
                  "Minimum length",
                  async () => {
                    const value = await prompt(
                      "Minimum duration in seconds",
                      String(prefs.minimum || 0),
                    );
                    if (value && +value >= 0) cfg("minimum", +value);
                  },
                  (prefs.minimum || 0) + " seconds",
                )}
                {line(
                  FolderX,
                  "Excluded folders",
                  () => M("Excluded folders"),
                  excluded.length ? excluded.join(", ") : "None",
                )}
                {line(
                  Smartphone,
                  "Scan when opening the app",
                  () => cfg("scanOnOpen", prefs.scanOnOpen === false),
                  prefs.scanOnOpen === false ? "Off" : "On",
                )}
                {line(
                  Radio,
                  "Scan when MediaStore changes",
                  () => cfg("scanOnChange", prefs.scanOnChange === false),
                  prefs.scanOnChange === false ? "Off" : "On",
                )}
                {line(
                  Search,
                  "Scan for music",
                  async () => {
                    setTracks(await api("scan"));
                    notice("Library refreshed");
                  },
                  all.length + " local tracks",
                )}
                {line(
                  AudioLines,
                  "Calculate missing ReplayGain",
                  // With songs that could not be measured, show them. The dialog can turn it off.
                  () =>
                    prefs.fillGains && s.gains?.phase === "done" && s.gains.failed
                      ? M("Could not measure")
                      : cfg("fillGains", !prefs.fillGains),
                  prefs.fillGains ? fillStatus(s.gains) : "Off",
                )}
                {line(
                  Tag,
                  "Artist and genre separators",
                  async () => {
                    let x = await prompt(
                      "Separators, with spaces between them (for example ; / & feat.)",
                      prefs.split || ";",
                    );
                    if (x) cfg("split", x);
                  },
                  prefs.split || ";",
                )}
                {line(
                  Tag,
                  "Separator exceptions",
                  () => M("Separator exceptions"),
                  kept.join(" · ") || "None",
                )}
                {line(
                  Pencil,
                  "Write tag edits to files",
                  () => {
                    if (s.writes?.phase === "writing") writeAll(true);
                    else if (s.writes?.failed) M("Could not write");
                    else if (unwritten) writeAll();
                  },
                  writeStatus(unwritten, s.writes),
                )}
                {line(
                  Upload,
                  "Import playlist or restore backup",
                  () => importInput.current?.click(),
                  "M3U, M3U8 or MyMusic JSON",
                )}
                <input
                  ref={importInput}
                  hidden
                  type="file"
                  accept=".m3u,.m3u8,.json"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    e.currentTarget.value = "";
                    try {
                      const text = await file.text();
                      if (file.name.endsWith(".json")) {
                        const data = JSON.parse(text);
                        const backup = data.db || data;
                        if (
                          !backup.counts ||
                          !backup.lists ||
                          !backup.queues ||
                          !backup.settings ||
                          !backup.recent ||
                          !backup.tags
                        )
                          throw Error();
                        // Songs in excluded folders are missing from the scan, so only the other
                        // songs can show whose library this is.
                        const scanned = new Map(tracks.map((t) => [t.id, t.path]));
                        if (
                          data.tracks &&
                          data.tracks.some(
                            (r: Track) =>
                              !isExcluded(folderOf(r.path), excluded) &&
                              scanned.get(r.id) !== r.path,
                          )
                        )
                          return notice("Backup belongs to another library");
                        if (confirm("Replace playlists, tags, counts and queues with this backup?"))
                          await send("restore", { value: backup });
                      } else {
                        const paths = new Map(all.map((t) => [t.path, t.id]));
                        const lines = text.split(/\r?\n/).filter((l) => l && !l.startsWith("#"));
                        let matches = lines
                          .map((l) => paths.get(l.replace(/^.*storage\/emulated\/0\//, "")))
                          .filter(Boolean) as string[];
                        if (!matches.length) return notice("No matching tracks");
                        const n = (
                          await prompt("Playlist name", file.name.replace(/\.m3u8?$/i, ""))
                        )?.trim();
                        if (n && !(n in lists) && !smart.includes(n)) {
                          edit(n, matches);
                          notice(matches.length + " of " + lines.length + " paths matched");
                        }
                      }
                    } catch {
                      notice("Could not import this file");
                    }
                  }}
                />
                {line(Download, "Download library backup", () =>
                  exportFile("MyMusic.json", JSON.stringify({ db, tracks })),
                )}
                {line(Download, "Export play counts", () =>
                  exportFile(
                    "Most played.csv",
                    "FILE_PATH,PLAY_COUNT\n" +
                      all
                        .map(
                          (t) =>
                            JSON.stringify(t.path).replaceAll('\\"', '""') +
                            "," +
                            (db.counts[t.id] || 0),
                        )
                        .join("\n"),
                  ),
                )}
                <h4>Appearance</h4>
                <div className="chips">
                  {["Dark", "Black", "Light"].map((x) => (
                    <button key={x} onClick={() => cfg("theme", x)}>
                      {x}
                    </button>
                  ))}
                </div>
                <h4 id="accent-color">Accent color</h4>
                <div
                  className="chips gradient-options"
                  role="group"
                  aria-labelledby="accent-color"
                >
                  <button
                    aria-pressed={accentFromArt}
                    title="Match the album art of the song that is playing"
                    onClick={() => cfg("accentFromArt", true)}
                  >
                    <Disc3 />
                    Album art
                  </button>
                  {["#65ffac", "#8ecaff", "#ffbb70", "#ffa4ce"].map((x) => {
                    const pressed = !accentFromArt && chosenAccent === x;
                    return (
                      <button
                        key={x}
                        style={{ background: x, borderColor: pressed ? "var(--fg)" : undefined }}
                        aria-label={x}
                        aria-pressed={pressed}
                        onClick={() => configure({ accent: x, accentFromArt: false })}
                      />
                    );
                  })}
                </div>
                <h4 id="notification-logo">Notification logo color</h4>
                <div
                  className="chips gradient-options"
                  role="group"
                  aria-labelledby="notification-logo"
                >
                  {logoOptions.map((option) => (
                    <button
                      key={option}
                      aria-pressed={(prefs.notificationLogo || "Blended") === option}
                      onClick={() => cfg("notificationLogo", option)}
                    >
                      {option}
                    </button>
                  ))}
                </div>
                {!phone && (
                  <>
                    <h4 id="menu-gradient">Show Now Playing gradient behind menu</h4>
                    <div
                      className="chips gradient-options"
                      role="group"
                      aria-labelledby="menu-gradient"
                    >
                      {gradientOptions.map((option) => (
                        <button
                          key={option}
                          aria-pressed={menuGradient === option}
                          onClick={() => chooseGradient(option)}
                        >
                          {option}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                <p>
                  MyMusic · {Object.keys(lists).length} playlists ·{" "}
                  {Object.values<number>(db.counts)
                    .reduce((a, b) => a + b, 0)
                    .toLocaleString()}{" "}
                  plays
                </p>
                {phone &&
                  line(X, "Close MyMusic and disconnect Mac", async () => {
                    await send("quit");
                    (window as any).ReactNativeWebView.postMessage("exit");
                  })}
              </>
            )}
          </div>
        )}
        {tab !== 1 && tab !== 8 && !kind && (
          <footer>
            <Search />
            <input
              placeholder={tab === 0 ? "Search in this queue…" : "Search " + title.toLowerCase() + "…"}
              autoFocus={tab === 7}
              key={tab}
              value={query}
              onChange={(e) => {
                Q(e.target.value);
                L(100);
                setSkip(0);
                list.current?.scrollTo(0, 0);
              }}
            />
            {query && btn(X, "Clear", () => Q(""))}
            {((tab === 0 && viewed) || (tab === 6 && page && page !== "Favorites")) && (
              <button
                className={favoritesOnly ? "on" : ""}
                aria-pressed={favoritesOnly}
                aria-label="Favorites only"
                title="Favorites only"
                onClick={() => {
                  if (filterQueue) {
                    send("filter-queue", { name: title, favoritesOnly: !favoritesOnly });
                  } else {
                    setPlaylistFilter(!favoritesOnly);
                  }
                  L(100);
                  setSkip(0);
                  list.current?.scrollTo(0, 0);
                }}
              >
                <Heart fill={favoritesOnly ? "currentColor" : "none"} />
                {favoritesOnly && rows.length}
              </button>
            )}
          </footer>
        )}
        {tab !== 1 && now && (
          <div className="mini">
            <button className="row" onClick={() => go(1)}>
              <Art id={s.id} t={now} />
              <span>
                {now.title}
                <small>{now.artist}</small>
              </span>
            </button>
            {phone && btn(SkipBack, "Previous", () => send("prev"))}
            {btn(s.playing ? Pause : Play, "Play or pause", () => send("play"), false)}
            {btn(SkipForward, "Next", () => send("next"))}
          </div>
        )}
      </article>
      {tab !== 1 &&
        (phone ? (
          <aside className="right">{player}</aside>
        ) : (
          <NowPlayingPane>{player}</NowPlayingPane>
        ))}
      {(offline || msg || s.error) && (
        <output>{offline ? "Disconnected · Open MyMusic on your phone" : msg || s.error}</output>
      )}
      {picker && modal === "Edit tags" && t && (
        <div className="shade" style={{ zIndex: 6 }} onClick={() => setPicker(false)}>
          <section
            className="art-picker"
            role="dialog"
            aria-label="Change album art"
            onClick={(e) => e.stopPropagation()}
          >
            <h3>Change album art</h3>
            {phone && photos.length > 0 && (
              <>
                <p>Choose from recent photos:</p>
                <div className="photos">
                  {photos.map((id) => (
                    <button
                      key={id}
                      type="button"
                      aria-label="Use this photo"
                      onClick={() => usePhoto(id)}
                    >
                      <img src={"api/photo/" + id} alt="" />
                    </button>
                  ))}
                </div>
              </>
            )}
            <button
              type="button"
              className="art-source"
              onClick={() => coverInput.current?.click()}
            >
              <glyph.Image />
              <span>
                {phone ? "Have Album Art in your phone?" : "Have Album Art on this computer?"}
                <b>Select Album Art</b>
              </span>
            </button>
            <hr />
            <button type="button" className="art-source" onClick={() => searchArt(t)}>
              <glyph.Globe />
              <span>
                Otherwise Download it first.
                <b>Search Album Art</b>
              </span>
            </button>
          </section>
        </div>
      )}
      {working && <div className="shade"><section className="dialog"><p>{working}</p></section></div>}
      {ask && (
        <div className="shade" style={{ zIndex: 10 }}>
          <form
            className="dialog ask"
            onSubmit={(e) => {
              e.preventDefault();
              finish(ask.action ? "" : String(new FormData(e.currentTarget).get("answer")));
            }}
          >
            <label>
              {ask.question}
              {!ask.action && <input name="answer" autoFocus defaultValue={ask.value} />}
            </label>
            <div className="chips">
              <button type="button" onClick={() => finish()}>
                Cancel
              </button>
              <button className="save" autoFocus={!!ask.action}>
                {ask.action || "Save"}
              </button>
            </div>
          </form>
        </div>
      )}
      {modal === "Most played image" ? (
        <MostPlayedImage close={() => M("")} initialArtists={byArtist}
          accent={themeAccent} light={prefs.theme === "Light"}
          report={() => makeReport(all, plays, selectedPeriod.label, artUrl, splitNames)}
          savePhone={phone ? async (png) => {
            if (!(await api("poster", {png})).saved) throw Error();
          } : undefined} />
      ) : modal && (
        <div className="shade" onClick={() => M("")}>
          <section
            key={modal}
            className={
              "dialog" +
              (modal === "Playlists" || modal === "Excluded folders"
                ? " searchable"
                : "")
            }
            // Keep the opening height while filtering, so the dialog does not jump around.
            ref={(el) => {
              if (
                el &&
                (modal === "Playlists" || modal === "Excluded folders") &&
                !el.style.minHeight
              )
                el.style.minHeight = `min(${el.offsetHeight}px, 85dvh)`;
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {modal === "Edit tags" ? (
              // The check submits the tag form below, so Enter in a field still saves.
              <header className="back">
                {btn(ArrowLeft, "Back", () => M(""))}
                <b>{modal}</b>
                <button
                  type="submit"
                  form="edit-tags"
                  className="on"
                  aria-label="Save tags"
                  title="Save tags"
                >
                  <Check />
                </button>
              </header>
            ) : modal === "Read/Calculate RG" ? (
              <header className="back">
                {btn(ArrowLeft, "Back", () => M("Song info"))}
                <b>{modal}</b>
              </header>
            ) : (
              <header>
                <b>{modal === "Song" ? t?.title : modal}</b>
                {modal === "Song info" && btn(Tag, "Edit tags", editTags)}
                {btn(X, "Close", () => M(""))}
              </header>
            )}
            {modal === "Enable Mac audio" &&
              line(Play, "Enable playback in this browser", () => {
                audio.current?.play();
                M("");
              })}
            {modal === "Playback device" && (
              <>
                {[false, true].map((mac) =>
                  line(
                    mac ? Monitor : Smartphone,
                    (mac ? "Mac" : "Phone") + (s.mac === mac ? "  ✓" : ""),
                    () => {
                      send("device", { mac });
                      M("");
                    },
                    mac ? "Keep the MyMusic tab open on your Mac" : "Play on this Android device",
                  ),
                )}
              </>
            )}
            {modal === "Volume" && (
              <>
                <label htmlFor="volume">Phone volume</label>
                <div className="volume">
                  <button
                    aria-label="Decrease volume"
                    title="Decrease volume"
                    disabled={!s.volume}
                    onClick={() => setVolume(last.current.volume - 1)}
                  >
                    <Minus />
                  </button>
                  <input
                    id="volume"
                    type="range"
                    max={s.max}
                    value={s.volume}
                    onChange={(e) => setVolume(+e.target.value)}
                  />
                  <button
                    aria-label="Increase volume"
                    title="Increase volume"
                    disabled={s.volume >= s.max}
                    onClick={() => setVolume(last.current.volume + 1)}
                  >
                    <Plus />
                  </button>
                </div>
                <VolumeBoost value={prefs.boost ?? 0} save={(level) => cfg("boost", level)} />
              </>
            )}
            {modal === "ReplayGain level" && (
              <GainTarget
                value={prefs.gainTarget ?? defaultTarget}
                save={(level) => cfg("gainTarget", level)}
              />
            )}
            {modal === "Crossfade" &&
              [0, 1, 2, 3, 5, 8, 10].map((n) =>
                line(AudioLines, n ? n + " seconds" : "Off", () => {
                  cfg("fade", n);
                  M("");
                }),
              )}
            {modal === "Speed and pitch" &&
              ["speed", "pitch"].map((k) => (
                <label key={k}>
                  {k} · {prefs[k] || 1}×
                  <input
                    type="range"
                    min=".5"
                    max="2"
                    step=".05"
                    defaultValue={prefs[k] || 1}
                    onPointerUp={(e) => cfg(k, +e.currentTarget.value)}
                  />
                </label>
              ))}
            {modal === "Sort" &&
              [
                "Original",
                "title",
                "artist",
                "album",
                "year",
                "track",
                "duration",
                "path",
                "Plays",
              ].map((k) =>
                line(ArrowUpDown, k[0].toUpperCase() + k.slice(1), () => {
                  R(k === "Original" ? "" : k);
                  M("");
                }),
              )}
            {modal === "List options" && (
              <>
                {tab === 0 &&
                  viewed?.ids.length > 0 &&
                  !(shown === s.active && s.playing) &&
                  line(Play, "Resume queue", () => {
                    M("");
                    // Without ids, the phone continues from the queue's saved song and position.
                    if (shown === s.active) send("play", { ensurePlaying: true });
                    else send("queue", { name: shown });
                  })}
                {line(ListPlus, "Save as playlist", () => {
                  M("");
                  void saveList();
                })}
                {tab === 0 &&
                  viewed &&
                  line(Pencil, "Rename queue", () => {
                    M("");
                    void renameQueue(shown);
                  })}
                {tab === 6 &&
                  page !== "Favorites" &&
                  line(Tag, "Rename playlist", async () => {
                    const n = (await prompt("Name", page))?.trim();
                    if (n && !(n in lists) && !smart.includes(n)) {
                      send("list", { name: n, old: page, ids: current });
                      go(6, n);
                    }
                  })}
                {current &&
                  line(Download, "Export M3U", () =>
                    exportFile(title + ".m3u", "#EXTM3U\n" + rows.map((r) => r.path).join("\n")),
                  )}
                {current &&
                  page !== "Favorites" &&
                  line(X, tab === 0 ? "Remove queue" : "Remove playlist", async () => {
                    M("");
                    if (tab === 0) return removeQueues([shown], "Remove " + shown + "?");
                    if (await approve("Remove " + title + "?", "Remove")) {
                      send("list", { name: title });
                      go(tab);
                    }
                  })}
              </>
            )}
            {modal === "Song" && t && (
              <>
                {line(Info, "Song info", () => M("Song info"))}
                {line(Tag, "Edit tags", editTags)}
                {line(AudioLines, "Audio cutter", async () => {
                  const state = await send("pause");
                  if (!state || state.playing) {
                    notice(
                      "Could not pause playback. Check the phone connection and MyMusic update.",
                    );
                    return;
                  }
                  audio.current?.pause();
                  M("");
                  if (phone)
                    (window as any).ReactNativeWebView.postMessage(
                      "cut:" + selected + ":" + accent,
                    );
                  else
                    setCutter(
                      "/cutter.html?" +
                        new URLSearchParams({
                          id: selected,
                          name: t.path.split("/").pop() || t.title,
                          accent,
                        }),
                    );
                })}
                {phone &&
                  line(
                    s.mac ? Monitor : Smartphone,
                    "Playback device",
                    () => M("Playback device"),
                    s.mac ? "Mac" : "Phone",
                  )}
                {line(
                  fav.includes(selected) ? FilledHeart : Heart,
                  fav.includes(selected) ? "Unfavorite" : "Favorite",
                  () => {
                    add("Favorites", selected);
                    M("");
                  },
                )}
                {line(ListPlus, "Add to playlists", () => M("Playlists"))}
                {line(ListMusic, "Add to another queue", () => M("Choose queue"))}
                {queue &&
                  [true, false].map((next) =>
                    line(ListEnd, next ? "Play after current song" : "Add to queue", () => {
                      let a = queue.ids.filter((i: string) => i !== selected);
                      if (s.id !== selected) {
                        a.splice(next ? a.indexOf(s.id) + 1 : a.length, 0, selected);
                        send("queue", {
                          name: s.active,
                          ids: a,
                          index: a.indexOf(s.id),
                          // Only the order changes, so the current song keeps playing.
                          background: true,
                        });
                      }
                      M("");
                    }),
                  )}
                {current?.includes(selected) && (
                  <>
                    {positions.includes(selected) && (
                      <>
                        {line(ListMusic, "Move to position", async () => {
                          const n = Number(await prompt("Position (1–" + positions.length + ")"));
                          if (
                            Number.isInteger(n) &&
                            n >= 1 &&
                            n <= positions.length &&
                            n - 1 !== positions.indexOf(selected)
                          )
                            change(n - 1 - positions.indexOf(selected));
                        })}
                        {line(ChevronUp, "Move up", () => change(-1))}
                        {line(ChevronDown, "Move down", () => change(1))}
                      </>
                    )}
                    {line(X, "Remove from this list", () => change(0))}
                  </>
                )}
                {phone && (
                  <>
                    {line(Radio, "Share audio file", () => {
                      send("share", { name: selected });
                      M("");
                    })}
                    {line(Folder, "Move to Music subfolder", async () => {
                      const value = await prompt("Folder inside Music");
                      if (value) send("move", { name: selected, value });
                      M("");
                    })}
                    {line(Tag, "Rename audio file", async () => {
                      const value = await prompt(
                        "File name without extension",
                        t.path
                          .split("/")
                          .pop()
                          ?.replace(/\.[^.]*$/, ""),
                      );
                      if (value) send("rename", { name: selected, value });
                      M("");
                    })}
                  </>
                )}
                {line(Disc3, "Go to album", () => go(2, t.album || "Unknown"))}
                {line(Folder, "Go to folder", () => go(5, t.folder))}
                {line(FolderX, "Exclude folder from library", async () => {
                  M("");
                  const folder = t.folder;
                  if (
                    await approve(
                      "Exclude " +
                        folder +
                        "? Its songs leave the library until you include it again in Settings.",
                      "Exclude",
                    )
                  ) {
                    cfg("excluded", exclude(excluded, folder));
                    if (tab === 5 && isExcluded(page, [folder])) go(5);
                    notice("Excluded " + folder);
                  }
                })}
                {line(Trash2, "Delete song", () => {
                  M("");
                  void deleteSong(t);
                })}
              </>
            )}
            {modal === "Queues" && (
              <>
                <div>
                  {names.map((n, i) => (
                    <div key={n} data-row className="queue">
                      {handle("Drag to move " + n, (e) => dragRow(e, i, moveQueue))}
                      <button
                        className="row"
                        aria-label={n + (n === s.active ? ", playing" : "")}
                        onClick={() => {
                          view(n);
                          M("");
                        }}
                      >
                        {n === shown ? <CircleDot /> : <Circle />}
                        <small>{i + 1}</small>
                        {n === s.active && <Play className="playing" />}
                        <span>{n}</span>
                      </button>
                      {btn(Pencil, "Rename " + n, () => renameQueue(n))}
                      {btn(X, "Remove " + n, () => removeQueues([n], "Remove " + n + "?"))}
                    </div>
                  ))}
                </div>
                {(() => {
                  const others = names.filter((n) => n !== shown && n !== s.active);
                  return (
                    others.length > 0 && (
                      <button
                        className="text-action"
                        onClick={() =>
                          removeQueues(
                            others,
                            "Remove " +
                              (others.length === 1 ? others[0] : others.length + " other queues") +
                              "?",
                          )
                        }
                      >
                        Remove all other queues
                      </button>
                    )
                  );
                })()}
              </>
            )}
            {(modal === "Go to artist" || modal === "Go to genre") &&
              t &&
              splitNames(t[modal === "Go to genre" ? "genre" : artist]).map((n) =>
                modal === "Go to genre"
                  ? line(Tag, n, () => go(4, n))
                  : line(UserRound, n, () => go(3, n)),
              )}
            {modal === "Choose queue" && (
              <>
                {line(Plus, "New queue", async () => {
                  const name = (await prompt("Queue name"))?.trim();
                  if (name && !(name in queues))
                    send("queue", { name, ids: [selected], background: true });
                  M("");
                })}
                {Object.keys(queues)
                  .filter((n) => n !== s.active)
                  .map((n) =>
                    line(ListMusic, n, () => {
                      send("queue", {
                        name: n,
                        ...queues[n],
                        ids: unique([...queues[n].ids, selected]),
                        background: true,
                      });
                      M("");
                    }),
                  )}
              </>
            )}
            {modal === "Playlists" && (
              <>
                {line(Plus, "New playlist", () => create(selected, find.trim()))}
                {Object.keys(lists)
                  .filter(
                    (n) =>
                      n !== "Favorites" && n.toLowerCase().includes(find.trim().toLowerCase()),
                  )
                  .sort(sort)
                  .map((n) =>
                    line(lists[n].includes(selected) ? Check : Plus, n, () => add(n, selected)),
                  )}
                <div className="dialog-search">
                  <Search />
                  <input
                    aria-label="Search playlists"
                    placeholder="Search playlists…"
                    value={find}
                    onChange={(e) => setFind(e.target.value)}
                  />
                  {find && btn(X, "Clear search", () => setFind(""))}
                </div>
              </>
            )}
            {modal === "Excluded folders" && (
              <ExcludedFolders
                tracks={tracks}
                excluded={excluded}
                change={(next) => cfg("excluded", next)}
                back={folderBack}
              />
            )}
            {modal === "Could not measure" && (
              <SongFailures
                load={() => api("gainFailures")}
                track={(id) => map.get(id)}
                empty="All songs are measured."
                action="Turn off"
                run={() => {
                  cfg("fillGains", false);
                  M("");
                }}
              />
            )}
            {modal === "Could not write" && (
              <SongFailures
                load={() => api("writeFailures")}
                track={(id) => map.get(id)}
                empty="All edits are in the song files."
                action="Try again"
                run={() => {
                  writeAll();
                  M("");
                }}
              />
            )}
            {modal === "Separator exceptions" && (
              <SeparatorExceptions
                names={kept}
                change={(next) => cfg("splitKeep", next)}
                add={async () => {
                  const name = (
                    await prompt("Name to keep whole (for example Tyler, The Creator)")
                  )?.trim();
                  if (name && !kept.some((v) => v.toLowerCase() === name.toLowerCase()))
                    cfg("splitKeep", [...kept, name].sort(sort));
                }}
              />
            )}
            {modal === "Song info" && t && (
              <SongInfo
                t={t}
                plays={db.counts[selected] || 0}
                lastPlayed={db.recent[selected]}
                gains={db.gains?.[selected]}
                cover={artUrl(selected, t, true)}
                zoom={() => setZoom("info")}
                open={(link) => {
                  if (link === "folder") go(5, t.folder);
                  else if (link === "album") go(2, t.album?.trim() || "Unknown");
                  else browse(selected, link);
                }}
                calculate={() => M("Read/Calculate RG")}
              />
            )}
            {modal === "Read/Calculate RG" && t && (
              <ReadReplayGain
                t={t}
                albumSongs={albumSongs(t).length}
                busy={gaining}
                start={(choice) => void calculateGain(selected, choice)}
              />
            )}
            {modal === "Edit tags" && t && (
              <form
                ref={tagForm}
                id="edit-tags"
                onSubmit={(e) => {
                  e.preventDefault();
                  const value: Record<string, unknown> = Object.fromEntries(
                    new FormData(e.currentTarget),
                  );
                  const mark = cover ? cover.mark : t.artwork;
                  if (mark) value.artwork = mark;
                  M("");
                  void saveTags(selected, {
                    value,
                    ...(cover?.image ? { artwork: cover.image } : {}),
                  });
                }}
              >
                <CoverEditor
                  src={cover?.preview || artUrl(selected, t, true, cover ? cover.mark : t.artwork)}
                  change={changeArt}
                  remove={() => setCover({ mark: "none" })}
                />
                <input
                  ref={coverInput}
                  hidden
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.currentTarget.value = "";
                    if (!file) return;
                    try {
                      setCover(await readCover(file));
                      setPicker(false);
                    } catch {
                      notice("Could not read this image");
                    }
                  }}
                />
                {(cover ? !!cover.preview || cover.mark === "none" : !!t.artwork) && (
                  <button
                    type="button"
                    className="restore-art"
                    onClick={() => setCover({ mark: "" })}
                  >
                    Restore original album art
                  </button>
                )}
                {fields.map((k) => (
                  <TagField key={k} name={k} songs={all} value={t[k]} />
                ))}
              </form>
            )}
          </section>
        </div>
      )}
      {zoom && (
        <div className="art-view" onClick={() => setZoom("")}>
          <img
            src={zoom === "now" ? artUrl(s.id, now, true) : artUrl(selected, t, true)}
            alt="Album art"
            onError={() => setZoom("")}
          />
          <button
            type="button"
            className="art-save"
            disabled={savingArt}
            onClick={(e) => {
              e.stopPropagation();
              if (zoom === "now") void saveArt(artUrl(s.id, now, true), now);
              else void saveArt(artUrl(selected, t, true), t);
            }}
          >
            {savingArt ? "Saving…" : phone ? "Save to gallery" : "Download"}
          </button>
        </div>
      )}
    </main>
  );
}
