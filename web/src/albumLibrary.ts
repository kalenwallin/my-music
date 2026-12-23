export type Song = Record<string, string>;
export const credits = { artist: "Artists", album_artist: "Album-Artists", composer: "Composers" };
export const albumFields = {
  name: "Name",
  count: "Number of songs",
  duration: "Duration",
  year: "Year",
  date_modified: "Date updated",
  artist: "Artist",
  album_artist: "Album-Artist",
  composer: "Composer",
};
export const songFields = {
  title: "Title",
  file: "File name",
  path: "File address",
  directory: "Folder name",
  folder: "Folder address",
  album: "Album",
  artist: "Artist",
  album_artist: "Album-Artist",
  composer: "Composer",
  genre: "Genre",
  track: "Track Number",
  duration: "Duration",
  year: "Year",
  date_modified: "Date modified",
  date_added: "Date added to library",
  recent: "Date last played",
  counts: "Play count",
};
export const modes = ["List without thumbnail", "List with thumbnail", "Grid view"];
export const sizes = ["Smaller", "Small", "Medium", "Big", "Bigger"];
export const defaults = {
  mode: 1,
  size: 2,
  info: "artist",
  split: true,
  quick: true,
  credit: "artist",
  albumOrder: "name",
  cardOrder: "name",
  songOrder: "track",
  // Albums with fewer songs than this stay out of the list.
  minimum: 0,
};
export const albumName = (s: Song) => s.album?.trim() || "Unknown";
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
export const compare = collator.compare;
export function duration(songs: Song[]) {
  const sec = Math.floor(songs.reduce((sum, t) => sum + (Number(t.duration) || 0), 0) / 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    (sec >= 3600
      ? Math.floor(sec / 3600) + ":" + pad(Math.floor(sec / 60) % 60)
      : Math.floor(sec / 60)) +
    ":" +
    pad(sec % 60)
  );
}
export function groupSongs(songs: Song[], key: (s: Song) => string) {
  const groups = new Map<string, Song[]>();
  for (const t of songs) {
    const n = key(t);
    if (!groups.has(n)) groups.set(n, []);
    groups.get(n)!.push(t);
  }
  return groups;
}
export function ordered<T>(
  items: T[],
  order: string,
  value: (item: T, key: string) => number | string,
) {
  const desc = order.startsWith("-"),
    key = desc ? order.slice(1) : order;
  return items.slice().sort((a, b) => {
    const x = value(a, key),
      y = value(b, key);
    return (
      (desc ? -1 : 1) *
      (typeof x === "number" && typeof y === "number" ? x - y : compare(String(x), String(y)))
    );
  });
}
export function sortSongs(
  songs: Song[],
  order: string,
  db: { counts: Record<string, number>; recent: Record<string, number> },
) {
  return ordered(songs, order, (s, k) => {
    switch (k) {
      case "file":
        return s.path.split("/").pop() || "";
      case "directory":
        return s.folder.split("/").pop() || "";
      case "recent":
      case "counts":
        return db[k]?.[s.id] || 0;
      case "track":
      case "duration":
      case "year":
      case "date_modified":
      case "date_added":
        return parseInt(s[k], 10) || 0;
      default:
        return s[k] || "";
    }
  });
}
export function summarize(
  name: string,
  songs: Song[],
  split: (name: string) => string[],
  includeCredits = true,
) {
  const values: Record<string, string | number> = {
    name,
    count: songs.length,
    duration: 0,
    date_modified: 0,
    year: 0,
  };
  for (const t of songs) {
    values.duration = +values.duration + (+t.duration || 0);
    for (const key of ["year", "date_modified"]) values[key] = Math.max(+values[key], +t[key] || 0);
  }
  if (includeCredits)
    for (const [key, label] of Object.entries(credits)) {
      const names = new Set(songs.flatMap((t) => split(t[key])));
      values[key] = names.size > 1 ? "Various " + label.toLowerCase() : [...names][0];
    }
  return { name, songs, values };
}
export function subtitle(
  { values: v, songs }: ReturnType<typeof summarize>,
  info: string,
  order: string,
) {
  const k = info === "auto" ? order.replace(/^-/, "") : info;
  if (k === "duration") return duration(songs);
  if (k === "count") return songs.length + (songs.length === 1 ? " song" : " songs");
  if (k === "date_modified") return v[k] ? new Date(+v[k] * 1000).toLocaleDateString() : "";
  return String(v[k === "name" ? "artist" : k] || "");
}
// The info setting is "auto", "none" or the chosen fields joined by commas, each shown on its own line.
export function subtitles(a: ReturnType<typeof summarize>, info: string, order: string) {
  return info
    .split(",")
    .map((k) => subtitle(a, k, order))
    .filter(Boolean);
}
// Fields keep the order they are listed in, however they were picked. "auto" and "none" aren't
// fields, so picking one replaces them, and clearing the last one leaves "none".
export function toggleInfo(fields: string[], info: string, field: string) {
  const chosen = info.split(",");
  return (
    fields.filter((k) => (k === field ? !chosen.includes(k) : chosen.includes(k))).join(",") ||
    "none"
  );
}
export function selection(songs: Song[], chosen: string[], action: string) {
  const ids = songs.map((t) => t.id),
    selected = new Set(chosen);
  const visible = ids.filter((id) => selected.has(id));
  if (action === "Invert selection") return ids.filter((id) => !selected.has(id));
  if (action === "Select range")
    return visible.length
      ? ids.slice(ids.indexOf(visible[0]), ids.indexOf(visible.at(-1)!) + 1)
      : [];
  return action === "Select all" ? ids : [];
}

// Keep the resume track and position when moving a block within an existing queue.
export function queueBlock(
  q: { ids: string[]; index: number } | undefined,
  ids: string[],
  next: boolean,
) {
  const keep = q?.ids[q.index || 0];
  const add = ids.filter((id) => id !== keep);
  const remove = new Set(add);
  const tracks = (q?.ids || []).filter((id) => !remove.has(id));
  const index = keep ? Math.max(0, tracks.indexOf(keep)) : 0;
  tracks.splice(next && keep ? index + 1 : tracks.length, 0, ...add);
  return { ids: tracks, index };
}

export const categories = { album: "Albums", ...credits, genre: "Genres" };
export type Category = keyof typeof categories;
export const categoryTab = (kind: Category) => (kind === "album" ? 2 : kind === "genre" ? 4 : 3);
export const basicFields = {
  name: "Name",
  count: "Number of songs",
  duration: "Duration",
  date_modified: "Date updated",
};
export function categoryDefaults(kind: Category) {
  if (kind === "album") return defaults;
  const genre = kind === "genre";
  return {
    ...defaults,
    mode: 0,
    info: "auto",
    albumOrder: genre ? "name" : "-count",
    songOrder: genre ? "title" : "-counts",
    credit: genre ? "artist" : "album",
  };
}
export function categoryGroups(songs: Song[], kind: Category, split: (tag: string) => string[]) {
  if (kind === "album") return groupSongs(songs, albumName);
  const result = new Map<string, Song[]>();
  for (const song of songs) {
    for (const name of split(song[kind]?.trim() || "<unknown>")) {
      if (!result.has(name)) result.set(name, []);
      result.get(name)!.push(song);
    }
  }
  return result;
}
// Empty means all. Holding one of several highlighted cards removes only that card.
export function toggleGroup(names: string[], included: string[], name: string) {
  if (!name) return [];
  const group = new Set(included.length ? included : names);
  if (group.has(name)) group.delete(name);
  else group.add(name);
  return group.size === names.length ? [] : [...group];
}
export function filterGroups(songs: Song[], groups: Map<string, Song[]>, included: string[]) {
  if (!included.length) return songs;
  const matching = new Set(included.flatMap((n) => groups.get(n) || []));
  return songs.filter((song) => matching.has(song));
}
