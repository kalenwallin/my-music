import { test, expect } from "bun:test";
import { closestPalette } from "../src/MostPlayedImage";

const pick = (accent: string, light = false) => closestPalette(accent, light).join(" ");

test("the image takes the palette nearest the accent color", () => {
  expect(pick("#9ccbee")).toBe("#194968 #cee7ff");
  expect(pick("#f0aea6")).toBe("#881917 #ffddda");
  expect(pick("#65ffac")).toBe("#092518 #93fbb2");
  expect(pick("#ffbb70")).toBe("#231d18 #f5a640");
  expect(pick("#ceb5fe")).toBe("#261946 #c5adff");
});
test("a palette and its reverse are chosen between by theme", () => {
  expect(pick("#65ffac", true)).toBe("#93fbb2 #08351b");
  expect(pick("#9ccbee", true)).toBe("#cee7ff #194968");
});
