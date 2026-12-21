import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import {
  block,
  edit,
  renderArgs,
  lengthOf,
  loudnessArgs,
  replayGain,
  bound,
  nearest,
  stepped,
} from "../src/audio.mjs";
test("the play position stays inside kept audio", () => {
  const blocks = [block(1, 2), block(4, 6)];
  assert.equal(nearest(blocks, 0), 1);
  assert.equal(nearest(blocks, 1.5), 1.5);
  assert.equal(nearest(blocks, 2.9), 2);
  assert.equal(nearest(blocks, 3.1), 4);
  assert.equal(nearest(blocks, 5.25), 5.25);
  assert.equal(nearest(blocks, 9), 6);
});
test("steps snap to the next multiple of the step", () => {
  assert.equal(stepped(3.24, 0.25, 1), 3.25);
  assert.equal(stepped(3.25, 0.25, 1), 3.5);
  assert.equal(stepped(3.24, 0.25, -1), 3);
  assert.equal(stepped(3, 0.25, -1), 2.75);
  assert.equal(stepped(0.3, 0.5, 1), 0.5);
  assert.equal(stepped(0.5, 0.5, -1), 0);
  assert.equal(stepped(0.1 + 0.2, 0.1, 1), 0.4);
});
test("two cuts keep the outer fades and the correct source positions", () => {
  let blocks = [{ ...block(1, 9), in: 0.25, out: 0.5 }];
  blocks = edit(blocks, 0, 2, 4, "cut");
  blocks = edit(blocks, 1, 6, 7, "cut");
  assert.deepEqual(blocks, [
    { ...block(1, 2), in: 0.25 },
    block(4, 6),
    { ...block(7, 9), out: 0.5 },
  ]);
  assert.equal(lengthOf(blocks), 5);
  assert.throws(() => edit([block(1, 2)], 0, 1, 2, "cut"));
  assert.equal(bound({ ...block(2, 3), out: 5 }).out, 1);
});
test("reject invalid ranges, overlapping blocks and invalid exports", () => {
  for (const blocks of [
    [],
    [block(1, 1)],
    [block(0, 2), block(1, 4)],
    [block(-1, 9)],
    [block(NaN, 4)],
  ])
    assert.throws(() => renderArgs("in", "out", blocks, "mp3"));
  assert.throws(() => renderArgs("in", "out", [block(0, 1)], "bad"));
});
test("rendered PCM excludes both gaps and applies fades only to the middle block", (t) => {
  const dir = mkdtempSync(tmpdir() + "/cutter-test-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const input = dir + "/original.wav",
    output = dir + "/edited.wav";
  function ff(...args) {
    return execFileSync("ffmpeg", ["-v", "error", ...args]);
  }
  ff("-f", "lavfi", "-i", "aevalsrc=0.1*t:s=44100:d=7", input);
  const blocks = [
    block(1, 2),
    { ...block(3, 4), in: 0.25, out: 0.25 },
    block(5, 6),
  ];
  ff(...renderArgs(input, output, blocks, "wav"));
  const data = ff("-i", output, "-f", "f32le", "-");
  assert.equal(data.length, 44100 * 3 * 4);
  for (const [sec, value] of [
    [0, 0.1],
    [1, 0],
    [1.125, 0.15625],
    [1.5, 0.35],
    [1.875, 0.19375],
    [2, 0.5],
    [2.99, 0.599],
  ]) {
    assert.ok(
      Math.abs(data.readFloatLE(Math.round(sec * 44100) * 4) - value) < 0.001,
      "at " + sec,
    );
  }
});

test("replacement keeps the embedded picture byte for byte", (t) => {
  const dir = mkdtempSync(tmpdir() + "/cutter-art-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const ff = (...args) => execFileSync("ffmpeg", ["-v", "error", ...args]);
  const picture = (path) => ff("-i", path, "-map", "0:v:0", "-c", "copy", "-f", "image2pipe", "-");
  for (const ext of ["mp3", "flac", "m4a"]) {
    const input = dir + "/source." + ext;
    const output = dir + "/cut." + ext;
    ff("-f", "lavfi", "-i", "sine=d=2", "-f", "lavfi", "-i", "color=red:s=64x64:d=0.04",
      "-map", "0:a", "-map", "1:v", "-c:v", "mjpeg", "-disposition:v", "attached_pic", input);
    ff(...renderArgs(input, output, [block(0, 1)], ext, true));
    const original = picture(input);
    assert.ok(original.length > 0);
    assert.deepEqual(picture(output), original);
  }
});

test("ReplayGain 2.0 measures the rendered file against -18 LUFS", (t) => {
  const dir = mkdtempSync(tmpdir() + "/cutter-gain-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const input = dir + "/source.flac";
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=f=1000:d=6,volume=0.5", input]);
  const log = (file) =>
    spawnSync("ffmpeg", loudnessArgs(file), { encoding: "utf8" }).stderr;
  const value = replayGain(log(input));
  const [gain, peak] = value.split("|");
  // A 1 kHz sine at -24.1 dBFS peak reads about -27.1 LUFS, so it needs about +9.1 dB.
  assert.match(gain, /^\d+\.\d{2} dB$/);
  assert.ok(Math.abs(parseFloat(gain) - 9.1) < 0.3, gain);
  assert.ok(Math.abs(Number(peak) - 0.0625) < 0.001, peak);
  // Silence has no usable loudness.
  const silent = dir + "/silent.flac";
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "anullsrc=d=2", silent]);
  assert.equal(replayGain(log(silent)), "");
});
