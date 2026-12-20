import test from "node:test";
import assert from "node:assert/strict";
import { timeline } from "../src/preview.mjs";

test("Android preview skips gaps, preserves stereo and fades after seeking", () => {
  const edit = timeline(
    [
      { start: 0, end: 1, in: 1, out: 0 },
      { start: 2, end: 3, in: 0, out: 1 },
    ],
    0.5,
    4,
  );
  const buffer = {
    numberOfChannels: 2,
    getChannelData: (i) => new Float32Array(12).fill(i ? -1 : 1),
  };
  assert.equal(edit.length, 6);
  assert.equal(edit.position(0), 0.5);
  assert.equal(edit.position(2), 2);
  assert.deepEqual(
    [...new Int16Array(edit.samples(buffer, 1, 5).buffer)],
    [24575, -24575, 32767, -32767, 24575, -24575, 16384, -16383],
  );
});

test("a seek into a removed section starts at the next kept frame", () => {
  const edit = timeline([{ start: 1, end: 2, in: 0, out: 0 }], 0.75, 4);
  assert.equal(edit.position(0), 1);
  const mono = { numberOfChannels: 1, getChannelData: () => new Float32Array(8).fill(1) };
  assert.deepEqual([...new Int16Array(edit.samples(mono, 0, 1).buffer)], [32767, 32767]);
});
