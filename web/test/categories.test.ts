import { expect, test } from "bun:test";
import {
  categoryGroups,
  categoryDefaults,
  filterGroups,
  toggleGroup,
  ordered,
  sortSongs,
  summarize,
  subtitle,
  subtitles,
  toggleInfo,
} from "../src/albumLibrary";
import { nameSplitter } from "../src/separators";
const split = nameSplitter(";");
const tracks = [
  {
    id: "1",
    title: "Two",
    artist: "A; B",
    album_artist: "B",
    composer: "C",
    genre: "Rock; Pop",
    album: "Mix",
  },
  {
    id: "2",
    title: "One",
    artist: "A",
    album_artist: "A",
    composer: "C",
    genre: "Pop",
    album: "Other",
  },
  {
    id: "3",
    title: "Three",
    artist: "D",
    album_artist: "A",
    composer: "",
    genre: "Jazz",
    album: "Mix",
  },
];
test("role tabs use their own tags and preserve multi-value membership", () => {
  expect(categoryGroups(tracks, "artist", split).get("B")).toEqual([tracks[0]]);
  expect(categoryGroups(tracks, "album_artist", split).get("A")).toEqual(tracks.slice(1));
  expect(categoryGroups(tracks, "composer", split).get("<unknown>")).toEqual([tracks[2]]);
  expect(categoryGroups(tracks, "genre", split).get("Pop")).toEqual(tracks.slice(0, 2));
});
test("holding cards adds or removes a filter without duplicating shared songs", () => {
  const groups = categoryGroups(tracks, "artist", split);
  const names = [...groups.keys()];
  expect(toggleGroup(names, [], "A")).toEqual(["B", "D"]);
  const picked = toggleGroup(names, ["B"], "A");
  expect(filterGroups(tracks, groups, picked)).toEqual(tracks.slice(0, 2));
  expect(toggleGroup(names, picked, "D")).toEqual([]);
  expect(toggleGroup(names, picked, "")).toEqual([]);
});
test("artist and genre list and song defaults are independent", () => {
  const db = { counts: { "3": 10 }, recent: {} };
  for (const kind of ["artist", "genre"] as const) {
    const prefs = categoryDefaults(kind);
    const items = [...categoryGroups(tracks, kind, split)].map(([name, songs]) =>
      summarize(name, songs, split, false),
    );
    const first = ordered(items, prefs.albumOrder, (item, k) => item.values[k])[0];
    expect(first.name).toBe(kind === "artist" ? "A" : "Jazz");
    expect(subtitle(first, prefs.info, prefs.albumOrder)).toBe(kind === "artist" ? "2 songs" : "");
    expect(sortSongs(tracks, prefs.songOrder, db)[0].id).toBe(kind === "artist" ? "3" : "2");
  }
});
test("missing tags join Android's unknown category", () => {
  const groups = categoryGroups(
    [
      { id: "1", composer: "<unknown>" },
      { id: "2", composer: "" },
    ],
    "composer",
    split,
  );
  expect(groups.size).toBe(1);
  expect(groups.get("<unknown>")?.length).toBe(2);
});
test("extra info stacks the chosen fields in list order", () => {
  const fields = ["count", "year", "artist"];
  expect(toggleInfo(fields, "artist", "count")).toBe("count,artist");
  expect(toggleInfo(fields, "count,artist", "count")).toBe("artist");
  expect(toggleInfo(fields, "artist", "artist")).toBe("none");
  expect(toggleInfo(fields, "auto", "year")).toBe("year");
  const mix = summarize("Mix", [tracks[0], tracks[2]], split);
  expect(subtitles(mix, "count,artist", "name")).toEqual(["2 songs", "Various artists"]);
  // Missing values leave no blank line.
  expect(subtitles(mix, "count,year", "name")).toEqual(["2 songs"]);
  expect(subtitles(mix, "none", "name")).toEqual([]);
});
