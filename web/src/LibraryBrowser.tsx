import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
  type ComponentType,
} from "react";
import { TagField } from "./TagField";
import {
  ArrowLeft,
  Check,
  Circle,
  CircleDot,
  Ellipsis,
  EyeOff,
  Funnel,
  ListFilter,
  Search,
  Settings,
  Shuffle,
  Timer,
  X,
  Play,
  ListPlus,
  SkipForward,
  ListMusic,
  Pencil,
  AudioLines,
  Share2,
  Square,
  SquareCheck,
  SquareDashed,
  Smartphone,
  Plus,
} from "lucide-react";
import {
  albumFields,
  categories,
  categoryDefaults,
  categoryGroups,
  basicFields,
  toggleGroup,
  filterGroups,
  type Category,
  queueBlock,
  compare,
  credits,
  defaults,
  duration,
  groupSongs,
  modes,
  ordered,
  selection,
  sizes,
  songFields,
  sortSongs,
  subtitles,
  summarize,
  toggleInfo,
  type Song,
} from "./albumLibrary";

export type BrowserSession = {
  page: string;
  query: string;
  filter: string;
  included: string[];
  position: number;
  top: number;
  limit: number;
  left: number;
};
type Props = {
  sessions: RefObject<Partial<Record<Category, BrowserSession>>>;
  kind: Category;
  switchArtist: (kind: string) => void;
  all: Song[];
  reserved: string[];
  db: {
    queues: Record<string, { ids: string[]; index: number; pos: number }>;
    lists: Record<string, string[]>;
    counts: Record<string, number>;
    recent: Record<string, number>;
  };
  split: (name: string) => string[];
  page: string;
  open: (name: string) => void;
  backRef: RefObject<(() => boolean) | undefined>;
  Art: ComponentType<{ id: string; t: Song }>;
  phone: boolean;
  device: ReactNode;
  current: string;
  active: string;
  menu: (id: string, m?: string) => void;
  send: (op: string, args: Record<string, unknown>) => Promise<unknown>;
  prompt: (q: string, v?: string) => Promise<string | undefined>;
  notice: (msg: string) => void;
  random: (ids: string[]) => string[];
  batch: (ids: string[], patch?: Record<string, string>, reload?: boolean) => void;
};
function readSettings(storage: string, kind: Category) {
  const base = categoryDefaults(kind);
  try {
    return {
      ...base,
      ...JSON.parse(localStorage.getItem(storage) || "{}"),
    } as typeof defaults;
  } catch {
    return base;
  }
}
// A long press should never also trigger playback on release.
function useHold() {
  const timer = useRef<number>(undefined);
  const pressed = useRef(false);
  function cancel() {
    window.clearTimeout(timer.current);
  }
  useEffect(() => cancel, []);
  return (fn: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => {
      cancel();
      pressed.current = false;
      if (e.button === 0)
        timer.current = window.setTimeout(() => {
          pressed.current = true;
          fn();
        }, 500);
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      cancel();
      if (!pressed.current) {
        pressed.current = true;
        fn();
      }
    },
    onClickCapture: (e: React.MouseEvent) => {
      if (pressed.current && e.detail) {
        e.stopPropagation();
        e.preventDefault();
      }
    },
  });
}
function Catalog({
  title,
  albums,
  settings,
  Art,
  open,
  options,
  position,
  ref,
}: {
  title: string;
  albums: ReturnType<typeof summarize>[];
  settings: typeof defaults;
  Art: Props["Art"];
  open: Props["open"];
  options: (name: string) => void;
  position: RefObject<number>;
  ref: RefObject<HTMLDivElement | null>;
}) {
  const hold = useHold();
  const [bounds, setBounds] = useState({ width: 0, height: 0 });
  const [top, setTop] = useState(position.current);
  useLayoutEffect(() => {
    const el = ref.current!;
    const observer = new ResizeObserver(() =>
      setBounds({ width: el.clientWidth, height: el.clientHeight }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (bounds.width) ref.current!.scrollTop = position.current;
  }, [bounds.width, position]);
  const grid = settings.mode === 2;
  const columns = grid
    ? Math.max(1, Math.round(bounds.width / [82, 104, 132, 172, 228][settings.size]))
    : 1;
  const compact =
    settings.mode === 0 &&
    (settings.info === "none" ||
      (settings.info === "auto" && settings.albumOrder.replace("-", "") === "name"));
  // Every row leaves room for all the chosen info, a 17px line each past the first.
  const height =
    (grid
      ? Math.floor((bounds.width - 10) / columns) + 49
      : settings.mode === 1
        ? 64
        : compact
          ? 43
          : 58) +
    (settings.info.split(",").length - 1) * 17;
  const start = bounds.width ? Math.max(0, Math.floor(top / height) - 4) * columns : 0;
  const end = bounds.width ? (Math.ceil((top + bounds.height) / height) + 4) * columns : 0;
  const total = Math.ceil(albums.length / columns) * height;
  const range = total - bounds.height;
  function seek(e: React.PointerEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    if (!el.hasPointerCapture(e.pointerId)) return;
    ref.current!.scrollTop =
      (range * (e.clientY - el.getBoundingClientRect().top - 21)) / (bounds.height - 42);
  }
  return (
    <div className="album-window">
      <div
        ref={ref}
        className={"list album-scroll" + (settings.mode === 0 ? " text-catalog" : "")}
        onScroll={(e) => setTop((position.current = e.currentTarget.scrollTop))}
      >
        <div
          className={grid ? "album-grid" : "album-list"}
          style={{
            height: total,
            paddingTop: Math.floor(start / columns) * height,
            gridTemplateColumns: "repeat(" + columns + ",minmax(0,1fr))",
            gridAutoRows: height,
          }}
        >
          {albums.slice(start, end).map((a) => {
            const first = a.songs[0],
              info = subtitles(a, settings.info, settings.albumOrder);
            return (
              <button
                key={a.name}
                className="row"
                {...hold(() => options(a.name))}
                onClick={() => open(a.name)}
              >
                {settings.mode !== 0 && <Art id={first.id} t={first} />}
                <span>
                  {a.name}
                  {info.map((line, i) => (
                    <small key={i}>{line}</small>
                  ))}
                </span>
              </button>
            );
          })}
        </div>
        {!albums.length && <p>No {title.toLowerCase()} found</p>}
      </div>
      {range > 0 && (
        <div
          className="album-rail"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            seek(e);
          }}
          onPointerMove={seek}
        >
          <i style={{ top: ((bounds.height - 42) * top) / range }} />
        </div>
      )}
    </div>
  );
}
// The unknown composer can include thousands of releases. Load the strip in batches.
const GroupStrip = memo(function GroupStrip({
  names,
  cards,
  grouping,
  Art,
  artwork,
  choose,
  included,
  strip,
  left,
}: {
  names: string[];
  cards: Map<string, Song[]>;
  grouping: string;
  Art: Props["Art"];
  artwork: boolean;
  choose: (names: string[]) => void;
  included: string[];
  strip: RefObject<HTMLDivElement | null>;
  left: number;
}) {
  const hold = useHold();
  const [limit, more] = useState(() => Math.ceil(left / 90) + 60);
  // Restore the saved position on mount only. `left` changes as the strip scrolls and the player
  // re-renders, and applying it again would pull the strip back to an older position.
  useLayoutEffect(() => {
    if (strip.current) strip.current.scrollLeft = left;
  }, []);
  return (
    <div
      className="album-credits"
      ref={strip}
      onScroll={(e) => {
        const el = e.currentTarget;
        if (el.scrollLeft + el.clientWidth > el.scrollWidth - 600 && limit < names.length)
          more(limit + 60);
      }}
    >
      {(names.length > 1 ? ["", ...names.slice(0, limit)] : names).map((n) => (
        <button
          key={n}
          aria-pressed={!included.length || included.includes(n)}
          {...hold(() => choose(toggleGroup(names, included, n)))}
          onClick={() => choose(n && names.length > 1 ? [n] : [])}
        >
          {artwork && n && <Art id={cards.get(n)![0].id} t={cards.get(n)![0]} />}
          <span>{n || "All " + grouping}</span>
        </button>
      ))}
    </div>
  );
});
export function LibraryBrowser({
  kind,
  switchArtist,
  sessions,
  all,
  reserved,
  db,
  split,
  page,
  open,
  backRef,
  Art,
  phone,
  device,
  current,
  active,
  menu,
  send,
  prompt,
  notice,
  random,
  batch,
}: Props) {
  const hold = useHold();
  const album = kind === "album",
    genre = kind === "genre",
    artist = !album && !genre;
  const title = categories[kind],
    section = artist ? "Artists" : title,
    storage = section.toLowerCase();
  const singular = title.slice(0, -1).toLowerCase();
  const [settings, set] = useState(() => readSettings(storage, kind));
  const [dialog, show] = useState("");
  const catalog = useRef<HTMLDivElement>(null);
  const saved = sessions.current[kind];
  const resume = saved?.page === page ? saved : undefined;
  const strip = useRef<HTMLDivElement>(null);
  const [query, search] = useState(saved?.query || "");
  const [filter, filterSongs] = useState(resume?.filter || "");
  const [included, choose] = useState<string[]>(resume?.included || []);
  const [collapsed, collapse] = useState(false);
  const [limit, more] = useState(resume?.limit || 100);
  const toolbar = useRef<HTMLElement>(null);
  const [chosen, select] = useState<string[]>([]);
  const [target, targetAlbum] = useState("");
  const pendingSelection = useRef<string[]>([]);
  const position = useRef(saved?.position || 0);
  const list = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => categoryGroups(all, kind, split), [all, kind, split]);
  const albums = useMemo(
    () =>
      ordered(
        [...groups].map(([n, s]) => summarize(n, s, split, album)),
        settings.albumOrder,
        (a, k) => a.values[k],
      ),
    [groups, settings.albumOrder, split, album],
  );
  const found = useMemo(
    () =>
      albums.filter(
        (a) =>
          a.songs.length >= settings.minimum &&
          a.name.toLowerCase().includes(query.trim().toLowerCase()),
      ),
    [albums, query, settings.minimum],
  );
  const songs = useMemo(
    () => sortSongs(groups.get(page || target) || [], settings.songOrder, db),
    [groups, page, target, settings.songOrder, db],
  );
  const key = settings.credit as Category;
  const cards = useMemo(() => categoryGroups(songs, key, split), [songs, key, split]);
  const names = useMemo(() => {
    const titles = [...cards.keys()].sort(compare);
    if (!artist) return titles;
    const years = new Map(
      titles.map((n) => [n, cards.get(n)!.reduce((year, t) => Math.max(year, +t.year || 0), 0)]),
    );
    return ordered(titles, settings.cardOrder, (n, k) => (k === "year" ? years.get(n)! : n));
  }, [cards, artist, settings.cardOrder]);
  const rows = useMemo(() => {
    const visible = settings.split ? filterGroups(songs, cards, included) : songs;
    const q = filter.trim().toLowerCase();
    return q
      ? visible.filter((t) =>
          [t.title, t.album, t.artist, t.path, t.album_artist, t.composer, t.genre].some((v) =>
            v?.toLowerCase().includes(q),
          ),
        )
      : visible;
  }, [songs, cards, included, settings.split, filter]);
  const selected = new Set(chosen);
  const scope = chosen.length ? songs.filter((t) => selected.has(t.id)) : rows;
  const ids = scope.map((t) => t.id);
  const name = page || target;
  const previous = useRef(page);
  const mounting = useRef(true);
  useLayoutEffect(() => {
    const el = list.current,
      rail = strip.current;
    return () => {
      sessions.current[kind] = {
        page,
        query,
        filter,
        included,
        position: position.current,
        top: el?.scrollTop || 0,
        limit,
        left: rail?.scrollLeft || 0,
      };
    };
  });
  useLayoutEffect(() => {
    if (previous.current === page) return;
    previous.current = page;
    collapse(false);
    more(100);
    targetAlbum("");
    choose([]);
    filterSongs("");
    select(pendingSelection.current);
    pendingSelection.current = [];
    show("");
    list.current?.scrollTo(0, 0);
  }, [page]);
  useLayoutEffect(() => {
    if (mounting.current) {
      mounting.current = false;
      list.current?.scrollTo(0, resume?.top || 0);
      return;
    }
    list.current?.scrollTo(0, 0);
    more(100);
    collapse(false);
  }, [included, filter, settings.songOrder]);
  function close() {
    if (
      ["Album view mode", "Grid size", "Show extra info", "Sort albums within artist"].includes(
        dialog,
      )
    )
      show(section);
    else show("");
  }
  backRef.current = () => {
    if (dialog) close();
    else if (chosen.length) select([]);
    else if (page && filter) filterSongs("");
    else if (page) open("");
    else if (query) search("");
    else return false;
    return true;
  };
  function change(patch: Partial<typeof defaults>) {
    const value = { ...settings, ...patch };
    set(value);
    try {
      localStorage.setItem(storage, JSON.stringify(value));
    } catch {
      notice("Settings saved for this session");
    }
    if (!value.quick) {
      search("");
      filterSongs("");
    }
    if (!value.split || patch.credit) {
      choose([]);
      strip.current?.scrollTo(0, 0);
    }
    if (!page) {
      position.current = 0;
      catalog.current?.scrollTo(0, 0);
    }
  }
  function play(order: string[], index = 0) {
    show("");
    if (order.length) send("queue", { name, ids: order, index, favoritesOnly: false });
  }
  function enqueue(n: string, next = false) {
    const q = db.queues[n];
    show("");
    send("queue", {
      name: n,
      ...queueBlock(q, ids, next),
      pos: q?.pos || 0,
      background: true,
    }).then((ok) => ok && notice("Added to " + n));
  }
  function toggle(id: string) {
    select(selected.has(id) ? chosen.filter((i) => i !== id) : [...chosen, id]);
  }
  function options(n: string) {
    targetAlbum(n);
    show("Album options");
  }
  const count = (tracks: Song[]) => (
    <span>
      {tracks.length} {tracks.length === 1 ? "song" : "songs"} <Timer size={14} />{" "}
      {duration(tracks)}
    </span>
  );
  const box = (
    <>
      <Search size={18} />
      <input
        placeholder={
          page
            ? "Search in this list…"
            : "Search " + (kind === "composer" || genre ? "a " : "an ") + singular + "…"
        }
        value={page ? filter : query}
        onChange={(e) => {
          if (page) filterSongs(e.target.value);
          else {
            search(e.target.value);
            position.current = 0;
            catalog.current?.scrollTo(0, 0);
          }
        }}
      />
      {(page ? filter : query) && (
        <button
          aria-label="Clear"
          onClick={() => {
            if (page) filterSongs("");
            else {
              position.current = 0;
              catalog.current?.scrollTo(0, 0);
              search("");
            }
          }}
        >
          <X />
        </button>
      )}
    </>
  );
  const gear = (
    <button aria-label={section + " settings"} onClick={() => show(section)}>
      <Settings size={20} />
    </button>
  );
  const action = (Icon: typeof Play, label: string, fn: () => void, hint?: string) => (
    <button key={label} className="row" onClick={fn}>
      <Icon />
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
    </button>
  );
  const radio = (label: string, on: boolean, fn: () => void) => (
    <button key={label} className="row" role="radio" aria-checked={on} onClick={fn}>
      {on ? <CircleDot /> : <Circle />}
      <span>{label}</span>
    </button>
  );
  const listSort = "Sort " + title.toLowerCase() + " by";
  const sorting =
    dialog === listSort
      ? "albumOrder"
      : dialog === "Sort albums within artist"
        ? "cardOrder"
        : "songOrder";
  const grouping = categories[key].toLowerCase();
  const fields = album ? albumFields : basicFields;
  const { name: _, ...infoFields } = { ...fields, year: "Year" };
  const groupSelect = (
    <select
      aria-label={album ? "Filter songs by" : "Group songs by"}
      value={key}
      onChange={(e) => change({ credit: e.target.value })}
    >
      {Object.entries(genre ? { album: "Albums", ...credits } : credits).map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </select>
  );
  const tools = (
    <>
      {" "}
      {album && settings.split && (
        <button
          aria-label="Filter songs"
          aria-pressed={included.length > 0}
          onClick={() => show("Filter songs")}
        >
          <Funnel />
        </button>
      )}
      <button
        aria-label="Shuffle and play"
        disabled={!rows.length}
        onClick={() => play(random(rows.map((t) => t.id)))}
      >
        <Shuffle />
      </button>
      <button aria-label="Sort songs" onClick={() => show("Sort songs by")}>
        <ListFilter />
      </button>
      <button
        aria-label={title.slice(0, -1) + " options"}
        disabled={!ids.length}
        onClick={() => options(page)}
      >
        <Ellipsis />
      </button>
    </>
  );
  return (
    <>
      {!page ? (
        <>
          {artist && (
            <div className="artist-tabs">
              {Object.entries(credits).map(([k, v]) => (
                <button key={k} aria-pressed={kind === k} onClick={() => switchArtist(k)}>
                  {v}
                </button>
              ))}
            </div>
          )}
          <header className="album-bar">
            {settings.quick && !phone ? box : <b>{title}</b>}
            {!phone && device}
            <button aria-label={"Sort " + title.toLowerCase()} onClick={() => show(listSort)}>
              <ListFilter />
            </button>
            {gear}
          </header>
          <Catalog
            title={title}
            ref={catalog}
            albums={found}
            settings={settings}
            Art={Art}
            open={open}
            options={options}
            position={position}
          />
          {phone && settings.quick && <footer className="album-bar">{box}</footer>}
        </>
      ) : (
        <>
          <header className="album-bar">
            <button
              aria-label="Back"
              onClick={() => {
                if (chosen.length) select([]);
                else open("");
              }}
            >
              <ArrowLeft />
            </button>
            <b>{page}</b>
            {!phone && device}
            {collapsed ? tools : gear}
          </header>
          <div
            className={"list album-detail " + kind}
            ref={list}
            onScroll={(e) => {
              const el = e.currentTarget;
              collapse(
                !!toolbar.current &&
                  toolbar.current.getBoundingClientRect().bottom <=
                    el.getBoundingClientRect().top + 1,
              );
              if (el.scrollTop + el.clientHeight > el.scrollHeight - 600 && limit < rows.length)
                more(limit + 100);
            }}
          >
            {!album && settings.split && names.length > 0 && (
              <>
                {artist ? (
                  <b className="group-heading">Albums</b>
                ) : (
                  groupSelect
                )}
                <GroupStrip
                  key={page + key}
                  names={names}
                  cards={cards}
                  grouping={grouping}
                  Art={Art}
                  artwork={key === "album"}
                  choose={choose}
                  included={included}
                  strip={strip}
                  left={resume?.left || 0}
                />
                <small>
                  {included.length || names.length}/{names.length} {grouping}
                </small>
              </>
            )}
            {album && included.length > 0 && (
              <small>
                {included.length}/{names.length} {grouping}
              </small>
            )}
            <small>{count(rows)}</small>
            <header ref={toolbar}>
              <b />
              {tools}
            </header>
            {rows.slice(0, limit).map((t, i) => (
              <div
                key={t.id}
                className={"track " + (current === t.id ? "on" : "")}
                data-selected={selected.has(t.id)}
              >
                <button
                  className="row"
                  {...hold(() => toggle(t.id))}
                  onClick={() =>
                    chosen.length
                      ? toggle(t.id)
                      : play(
                          rows.map((r) => r.id),
                          i,
                        )
                  }
                >
                  {selected.has(t.id) ? <Check /> : <Art t={t} id={t.id} />}
                  <span>
                    {t.title}
                    {!artist && <small>{t.artist}</small>}
                    {!album && <small>{t.album || "Unknown"}</small>}
                  </span>
                  <aside>
                    {!!db.counts[t.id] && <em>{db.counts[t.id]}</em>}
                    <small>{duration([t])}</small>
                  </aside>
                </button>
                <button aria-label={"Options for " + t.title} onClick={() => menu(t.id)}>
                  <Ellipsis />
                </button>
              </div>
            ))}
            {!rows.length && <p>No songs found</p>}
          </div>
          {chosen.length > 0 && (
            <div className="album-selection">
              {count(scope)} selected
              <div>
                <button onClick={() => options(page)}>Options</button>
                <button onClick={() => show("Advanced select")}>Advanced select</button>
                <button onClick={() => select([])}>Cancel</button>
              </div>
            </div>
          )}
          {settings.quick && <footer className="album-bar">{box}</footer>}
        </>
      )}
      {dialog && (
        <div className="shade" onClick={close}>
          <section
            ref={(el) => {
              if (el && dialog.startsWith("Sort ") && !el.dataset.ready) {
                el.dataset.ready = "true";
                el.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: "nearest" });
              }
            }}
            className="dialog album-dialog"
            key={dialog}
            onClick={(e) => e.stopPropagation()}
          >
            <header>
              <b>{dialog === "Album options" ? name : dialog}</b>
              <button aria-label="Close" onClick={close}>
                <X />
              </button>
            </header>
            {dialog === section && (
              <>
                {album && (
                  <>
                    {action(
                      Settings,
                      "Album view mode",
                      () => show("Album view mode"),
                      modes[settings.mode],
                    )}
                    <fieldset disabled={settings.mode !== 2}>
                      {action(Settings, "Grid size", () => show("Grid size"), sizes[settings.size])}
                    </fieldset>
                  </>
                )}
                {action(Settings, "Show extra info in the list of " + storage, () =>
                  show("Show extra info"),
                )}
                {album &&
                  action(
                    EyeOff,
                    "Hide albums with few songs",
                    async () => {
                      const value = await prompt(
                        "Hide albums with fewer songs than (0 shows all)",
                        String(settings.minimum),
                      );
                      if (value !== undefined && +value >= 0) change({ minimum: Math.ceil(+value) });
                    },
                    settings.minimum
                      ? "Fewer than " + settings.minimum + (settings.minimum === 1 ? " song" : " songs")
                      : "Off",
                  )}
                {(["split", "quick"] as const).map((k) => (
                  <div key={k}>
                    {artist && k === "quick" && (
                      <fieldset disabled={!settings.split}>
                        {action(
                          Settings,
                          "Sort albums of an artist, album-artist or composer",
                          () => show("Sort albums within artist"),
                        )}
                      </fieldset>
                    )}
                    <label>
                      {k === "split"
                        ? artist
                          ? "Split songs of each artist, album-artist or composer into albums"
                          : genre
                            ? "Split songs of each genre into albums, artists, album-artists or composers"
                            : "Filter songs of each album by artist, album-artist or composer"
                        : "Quick search box"}
                      <input
                        type="checkbox"
                        checked={settings[k]}
                        onChange={() => change({ [k]: !settings[k] })}
                      />
                    </label>
                  </div>
                ))}
              </>
            )}
            {dialog === "Album view mode" &&
              modes.map((v, i) =>
                radio(v, settings.mode === i, () => {
                  change({ mode: i });
                  close();
                }),
              )}
            {dialog === "Grid size" &&
              sizes.map((v, i) =>
                radio(v, settings.size === i, () => {
                  change({ size: i });
                  close();
                }),
              )}
            {dialog === "Show extra info" && (
              <>
                {Object.entries({
                  auto: "Decide automatically by sorting type",
                  none: "None",
                }).map(([k, v]) =>
                  radio(v, settings.info === k, () => {
                    change({ info: k });
                    close();
                  }),
                )}
                {Object.entries(infoFields).map(([k, v]) => {
                  const on = settings.info.split(",").includes(k);
                  return (
                    <button
                      key={k}
                      className="row"
                      role="checkbox"
                      aria-checked={on}
                      onClick={() =>
                        change({ info: toggleInfo(Object.keys(infoFields), settings.info, k) })
                      }
                    >
                      {on ? <SquareCheck /> : <Square />}
                      <span>{v}</span>
                    </button>
                  );
                })}
              </>
            )}
            {dialog.startsWith("Sort ") &&
              Object.entries(
                sorting === "cardOrder"
                  ? { name: "Name", year: "Year" }
                  : sorting === "albumOrder"
                    ? fields
                    : songFields,
              ).flatMap(([k, v]) =>
                ["", "-"].map((sign) =>
                  radio(
                    k === "counts"
                      ? sign
                        ? "Most played first"
                        : "Least played first"
                      : v + (sign ? " - descending" : " - ascending"),
                    settings[sorting] === sign + k,
                    () => {
                      change({ [sorting]: sign + k });
                      close();
                    },
                  ),
                ),
              )}
            {artist &&
              dialog.startsWith("Sort ") &&
              sorting !== "cardOrder" &&
              action(ListFilter, "Reset", () => {
                change({ [sorting]: sorting === "albumOrder" ? "name" : "title" });
                close();
              })}
            {dialog === "Filter songs" && (
              <>
                {groupSelect}
                <p className="note">Tap to hide or show. Hold to show only one.</p>
                {(names.length > 1 ? ["", ...names] : names).map((n) => {
                  const on = n ? !included.length || included.includes(n) : !included.length;
                  return (
                    <button
                      key={n}
                      className="row"
                      role="checkbox"
                      aria-checked={on}
                      {...hold(() => choose(n && names.length > 1 ? [n] : []))}
                      onClick={() => choose(toggleGroup(names, included, n))}
                    >
                      {on ? <SquareCheck /> : <Square />}
                      <span>{n || "All " + grouping}</span>
                    </button>
                  );
                })}
              </>
            )}
            {dialog === "Start selection" && (
              <>
                {action(SquareDashed, "Select all", () => {
                  select(ids);
                  close();
                })}
                {rows.map((t) =>
                  action(
                    Circle,
                    t.title,
                    () => {
                      select([t.id]);
                      close();
                    },
                    t.artist,
                  ),
                )}
              </>
            )}
            {dialog === "Advanced select" &&
              ["Select all", "Deselect all", "Select range", "Invert selection"].map((label) =>
                action(
                  SquareDashed,
                  label,
                  () => {
                    select(selection(rows, chosen, label));
                    close();
                  },
                  label === "Select range" ? "Between first and last selected songs" : undefined,
                ),
              )}
            {dialog === "Album options" && (
              <>
                {phone &&
                  action(Smartphone, "Add shortcut to Home screen", () => {
                    send("shortcut", { name, kind });
                    close();
                  })}
                {ids.length > 1 && action(Shuffle, "Shuffle and play", () => play(random(ids)))}
                {action(Shuffle, "Advanced shuffle", () => show("Advanced shuffle"))}
                {action(Play, "Play", () => play(ids))}
                {db.queues[active] &&
                  action(SkipForward, "Play after current song", () => enqueue(active, true))}
                {db.queues[active] &&
                  action(ListPlus, "Add to currently playing queue", () => enqueue(active))}
                {action(ListPlus, "Add to a queue", () => show("Add to a queue"))}
                {action(ListMusic, "Add to playlists", () => show("Add to playlists"))}
                {action(Pencil, "Edit tags", () => {
                  if (ids.length === 1) {
                    close();
                    menu(ids[0], "Edit tags");
                  } else show("Edit tags");
                })}
                {action(AudioLines, "Read/Calculate RG", () => show("ReplayGain"))}
                {action(AudioLines, "Play speed and pitch", () => {
                  close();
                  menu(ids[0], "Speed and pitch");
                })}
                {phone &&
                  action(Share2, "Share", () => {
                    send("share", { name: ids[0], ids });
                    close();
                  })}
                {!chosen.length &&
                  action(
                    SquareDashed,
                    page ? "Select multiple" : "Select all songs of this " + singular,
                    () => {
                      if (!page) {
                        pendingSelection.current = ids;
                        open(name);
                      } else show("Start selection");
                      if (!page) close();
                    },
                  )}
              </>
            )}
            {dialog === "Advanced shuffle" &&
              Object.entries({
                album: "albums",
                artist: "artists",
                album_artist: "album-artists",
                composer: "composers",
                genre: "genres",
                folder: "folders",
              }).map(([k, v]) =>
                action(Shuffle, "Shuffle " + v, () => {
                  const blocks = groupSongs(scope, (t) => t[k] || "Unknown");
                  play(random([...blocks.keys()]).flatMap((n) => blocks.get(n)!.map((t) => t.id)));
                }),
              )}
            {dialog === "Add to a queue" && (
              <>
                {action(Plus, "New queue", async () => {
                  const n = (await prompt("Queue name"))?.trim();
                  if (n) enqueue(n);
                })}
                {Object.keys(db.queues).map((n) => action(ListMusic, n, () => enqueue(n)))}
              </>
            )}
            {dialog === "Add to playlists" && (
              <>
                {action(Plus, "New playlist", async () => {
                  const n = (await prompt("Playlist name"))?.trim();
                  if (n) {
                    if (n in db.lists || reserved.includes(n))
                      return notice("Playlist already exists");
                    send("list", { name: n, ids });
                    close();
                  }
                })}
                {Object.keys(db.lists).filter((n) => n !== "Favorites").map((n) => {
                  const existing = db.lists[n],
                    done = ids.every((id) => existing.includes(id));
                  return action(done ? Check : ListPlus, n, () => {
                    if (!done) send("list", { name: n, ids: [...new Set([...existing, ...ids])] });
                  });
                })}
              </>
            )}
            {dialog === "ReplayGain" &&
              [false, true].map((reload) =>
                action(
                  AudioLines,
                  reload ? "Recalculate" : "Read tags or calculate missing gains",
                  () => {
                    close();
                    batch(ids, undefined, reload);
                  },
                  ids.length + " songs",
                ),
              )}
            {dialog === "Edit tags" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  const patch = Object.fromEntries(
                    [...data].filter(([, v]) => String(v).trim()),
                  ) as Record<string, string>;
                  if (Object.keys(patch).length) {
                    close();
                    batch(ids, patch);
                  }
                }}
              >
                <p>Only filled fields will change for these {ids.length} songs.</p>
                {["album", "album_artist", "artist", "composer", "genre", "year"].map((k) => (
                  <TagField
                    key={k}
                    name={k}
                    label={k.replace("_", " ")}
                    songs={all}
                    placeholder="Keep existing"
                  />
                ))}
                <button>Save tags</button>
              </form>
            )}
          </section>
        </div>
      )}
    </>
  );
}
