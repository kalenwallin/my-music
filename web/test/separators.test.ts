import { expect, test } from "bun:test";
import { nameSplitter } from "../src/separators";

const setting = ", ; / | & ft. feat. x";
const split = nameSplitter(setting, [
  "Tyler, The Creator",
  "Angels & Airwaves",
  "T & Sugah",
  "Earth, Wind & Fire",
  "Earth, Wind",
  "AC/DC",
]);
test("exceptions stay whole anywhere in a tag", () => {
  expect(split("The Game, Lil Wayne, Tyler, The Creator")).toEqual([
    "The Game",
    "Lil Wayne",
    "Tyler, The Creator",
  ]);
  expect(split("ILLENIUM, Tom DeLonge, Angels & Airwaves")).toEqual([
    "ILLENIUM",
    "Tom DeLonge",
    "Angels & Airwaves",
  ]);
  expect(split("T & Sugah, Ayve")).toEqual(["T & Sugah", "Ayve"]);
  expect(split("AC/DC;Queen")).toEqual(["AC/DC", "Queen"]);
  expect(split("Tyler, The Creator feat. Jaden")).toEqual(["Tyler, The Creator", "Jaden"]);
  expect(split("tyler, the creator x Jaden")).toEqual(["tyler, the creator", "Jaden"]);
});
test("the longest exception wins", () => {
  expect(split("Earth, Wind & Fire")).toEqual(["Earth, Wind & Fire"]);
});
test("part of a longer name is not an exception", () => {
  expect(split("Matt & Sugah")).toEqual(["Matt", "Sugah"]);
  expect(split("T & Sugahs")).toEqual(["T", "Sugahs"]);
});
test("names split as before without exceptions", () => {
  const plain = nameSplitter(setting);
  for (const by of [plain, nameSplitter(setting, [" "]), split]) {
    expect(by("Jeremih, J. Cole & YG")).toEqual(["Jeremih", "J. Cole", "YG"]);
    expect(by("Malcolm X")).toEqual(["Malcolm X"]);
    expect(by("")).toEqual(["Unknown"]);
    expect(by("A, A")).toEqual(["A"]);
  }
  expect(plain("Tyler, The Creator")).toEqual(["Tyler", "The Creator"]);
});
