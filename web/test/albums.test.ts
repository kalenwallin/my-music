import { test, expect } from "bun:test";
import {
  albumName,
  groupSongs,
  sortSongs,
  selection,
  subtitle,
  summarize,
  duration,
} from "../src/albumLibrary";
import { nameSplitter } from "../src/separators";
const songs = ["10", "2", "3"].map((track, i) => ({
  id: track,
  album: " Mix ",
  artist: i ? "B" : "A; B",
  duration: "62000",
  date_modified: String(100 + i),
  track,
}));
test("compilations group by trimmed name and use the newest modification", () => {
  const groups = groupSongs(songs, albumName);
  expect(groups.size).toBe(1);
  const album = summarize("Mix", groups.get("Mix")!, nameSplitter(";"));
  expect(album.values.artist).toBe("Various artists");
  expect(album.values.date_modified).toBe(102);
  expect(subtitle(album, "auto", "-duration")).toBe("3:06");
  expect(subtitle(album, "none", "name")).toBe("");
  expect(duration([{ duration: "90000000" }])).toBe("25:00:00");
});
test("album play order respects numeric tracks and play history", () => {
  const db = { counts: { "2": 1, "3": 4 }, recent: { "10": 100 } };
  expect(sortSongs(songs, "track", db).map((t) => t.id)).toEqual(["2", "3", "10"]);
  expect(sortSongs(songs, "-counts", db).map((t) => t.id)).toEqual(["3", "2", "10"]);
  expect(sortSongs(songs, "-recent", db)[0].id).toBe("10");
});
test("range and inverse follow visible order", () => {
  expect(selection(songs, ["3", "10"], "Select range")).toEqual(["10", "2", "3"]);
  expect(selection(songs, ["3", "10"], "Invert selection")).toEqual(["2"]);
});
import { queueBlock } from "../src/albumLibrary";
test("moving an album next keeps the playing song once and preserves the rest", () => {
  const queue = { ids: ["a", "b", "c", "d", "e"], index: 2 };
  expect(queueBlock(queue, ["a", "c", "e"], true)).toEqual({
    ids: ["b", "c", "a", "e", "d"],
    index: 1,
  });
  expect(queueBlock(queue, ["a", "c", "e"], false)).toEqual({
    ids: ["b", "c", "d", "a", "e"],
    index: 1,
  });
  expect(queueBlock(undefined, ["c", "a"], true)).toEqual({ ids: ["c", "a"], index: 0 });
});
