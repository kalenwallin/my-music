import { play } from "./player.mjs";

// Map Android's playback head back to the original waveform, omitting gaps.
export function timeline(blocks, start, rate) {
  let length = 0;
  const clips = [];
  for (const b of blocks) {
    const first = Math.round(Math.max(start, b.start) * rate);
    const count = Math.round(b.end * rate) - first;
    if (count <= 0) continue;
    clips.push({ b, first, offset: length, end: length + count });
    length += count;
  }
  const position = (frame) => {
    const c = clips.find((c) => frame < c.end);
    return c ? (c.first + frame - c.offset) / rate : blocks.at(-1).end;
  };
  function samples(buffer, from, to) {
    const left = buffer.getChannelData(0);
    const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
    const data = new Int16Array((to - from) * 2);
    for (const { b, first, offset, end } of clips) {
      for (let f = Math.max(from, offset); f < Math.min(end, to); f++) {
        const i = first + f - offset,
          t = i / rate;
        const gain =
          Math.max(0, b.in ? Math.min(1, (t - b.start) / b.in) : 1) *
          Math.max(0, b.out ? Math.min(1, (b.end - t) / b.out) : 1);
        const j = 2 * (f - from);
        data[j] = Math.round(32767 * Math.max(-1, Math.min(1, left[i] * gain)));
        data[j + 1] = Math.round(32767 * Math.max(-1, Math.min(1, right[i] * gain)));
      }
    }
    return new Uint8Array(data.buffer);
  }
  return { length, position, samples };
}

function encode(bytes) {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192)
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}

export function preview(ctx, buffer, blocks, start, onTime, onEnd, onError, pausePhone) {
  const rate = buffer.sampleRate,
    session = crypto.randomUUID();
  let stopped = false,
    local,
    timer,
    frame;
  async function request(op, data = {}) {
    const result = await fetch("/api/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify({ op, session, ...data }),
      keepalive: op === "stop",
      signal: AbortSignal.timeout(5000),
    });
    if (!result.ok) throw Error("Cannot reach MyMusic on Android.");
    return result.json();
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    if (local) local();
    else if (!pausePhone) request("stop").catch(() => {});
  }
  async function begin() {
    if (pausePhone) {
      await pausePhone();
      if (!stopped) local = play(ctx, buffer, blocks, start, onTime, onEnd);
      return;
    }
    const state = await request("begin", { rate });
    if (stopped) {
      if (!state.mac) await request("stop");
      return;
    }
    if (state.mac) {
      local = play(ctx, buffer, blocks, start, onTime, onEnd);
      return;
    }
    if (state.frames === undefined)
      throw Error("Update MyMusic on Android to preview on the phone.");
    const edit = timeline(blocks, start, rate);
    let sent = 0,
      head = 0,
      measured = performance.now();
    function tick() {
      const estimate = head + ((performance.now() - measured) * rate) / 1000;
      onTime(edit.position(Math.min(sent, estimate)));
      frame = requestAnimationFrame(tick);
    }
    tick();
    while (!stopped) {
      const count = Math.min(edit.length - sent, Math.floor(rate / 4));
      const result =
        count && sent - head < rate / 2
          ? await request("write", { pcm: encode(edit.samples(buffer, sent, sent + count)) })
          : await request("status");
      if (stopped) return;
      if (result.stopped) {
        stop();
        onEnd();
        return;
      }
      sent += result.accepted;
      head = result.frames;
      measured = performance.now();
      if (head >= edit.length) {
        stop();
        onEnd();
        return;
      }
      if (sent - head >= rate / 2 || sent === edit.length || !result.accepted)
        await new Promise((resolve) => {
          timer = setTimeout(resolve, 100);
        });
    }
  }
  begin().catch((error) => {
    if (stopped) return;
    stop();
    onError(error.message);
  });
  return stop;
}
