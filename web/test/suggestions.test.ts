import { expect, test } from "bun:test";
import { suggest, tagValues } from "../src/suggestions";

test("tag values are distinct, most used first, without blanks", () => {
  const songs = ["B", "A", " B ", "", "<unknown>", "C"].map((album) => ({ album }));
  expect(tagValues([...songs, {}] as Record<string, string>[], "album")).toEqual(["B", "A", "C"]);
});

test("suggestions rank starts, then word starts, then other matches", () => {
  const values = ["Unfrieren", "The Frieren OST", "Frieren OST", "Bliss", "frieren: Beyond"];
  expect(suggest(values, "FRIER")).toEqual([
    "Frieren OST",
    "frieren: Beyond",
    "The Frieren OST",
    "Unfrieren",
  ]);
});

test("a later word start counts even when the text also appears earlier", () => {
  expect(suggest(["Cart", "Smart Art"], "art")).toEqual(["Smart Art", "Cart"]);
});

test("nothing is suggested for blank text or the value already entered", () => {
  expect(suggest(["Rock"], " ")).toEqual([]);
  expect(suggest(["Rock", "Rock Pop"], "Rock")).toEqual(["Rock Pop"]);
  expect(suggest(["Rock", "Rock Pop", "Rocky"], "r", 2)).toEqual(["Rock", "Rock Pop"]);
});
