import React, { useState, useRef, useEffect } from "react";
import {
  ArrowLeft,
  FolderOpen,
  Smartphone,
  Scissors,
  Play,
  Pause,
  SkipBack,
  Undo2,
  Redo2,
  Save,
  Plus,
  Minus,
  X,
  Check,
  Trash2,
  Square,
  FileMusic,
  ChevronRight,
  ChevronDown,
  SplitSquareHorizontal,
} from "lucide-react";
import { block, edit, bound, lengthOf, formats, extension, nearest, stepped } from "./audio.mjs";
import { preview } from "./preview.mjs";
import { peaks } from "./player.mjs";
import { pausePhone, openFile, listPhone, saveFile } from "./files.mjs";
const time = (v) => {
  let cs = Math.round(v * 100);
  return (
    Math.floor(cs / 6000) +
    ":" +
    String(Math.floor(cs / 100) % 60).padStart(2, "0") +
    "." +
    String(cs % 100).padStart(2, "0")
  );
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const presets = [60, 10, 1, 0.25, 0.05, 0.01];
function PresetMenu({ label, size, setSize }) {
  const id = React.useId();
  const trigger = useRef(null);
  const menu = useRef(null);
  const name = label + " step";

  // The top layer lets the menu extend past the rounded, clipped input card.
  useEffect(() => {
    const popup = menu.current;
    function place() {
      if (!popup.matches(":popover-open")) return;
      const rect = trigger.current.getBoundingClientRect();
      const above = rect.top - 14;
      const below = innerHeight - rect.bottom - 14;
      const up = below < popup.scrollHeight + 2 && above > below;
      popup.style.maxHeight = Math.max(40, up ? above : below) + "px";
      popup.style.top = (up ? rect.top - popup.offsetHeight - 6 : rect.bottom + 6) + "px";
      popup.style.left =
        clamp(
          rect.left + (rect.width - popup.offsetWidth) / 2,
          8,
          innerWidth - popup.offsetWidth - 8,
        ) + "px";
    }
    function toggle() {
      if (!popup.matches(":popover-open")) return;
      place();
      popup.querySelector('[aria-checked="true"]').focus({ preventScroll: true });
    }
    popup.addEventListener("toggle", toggle);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place);
    return () => {
      popup.removeEventListener("toggle", toggle);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place);
    };
  }, []);

  function navigate(event) {
    const items = menu.current.children;
    const index = Array.from(items).indexOf(event.target);
    const next = {
      ArrowDown: (index + 1) % items.length,
      ArrowUp: (index + items.length - 1) % items.length,
      Home: 0,
      End: items.length - 1,
    }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      items[next].focus();
    }
  }
  return (
    <>
      <button
        ref={trigger}
        className="size preset-trigger"
        popoverTarget={id}
        aria-haspopup="menu"
        aria-label={name + ", " + size + " s"}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            menu.current.showPopover();
          }
        }}
      >
        {size} s <ChevronDown />
      </button>
      <div
        id={id}
        ref={menu}
        popover="auto"
        className="preset-menu"
        role="menu"
        aria-label={name}
        onKeyDown={navigate}
        onBlur={(event) => {
          if (
            event.relatedTarget &&
            !event.currentTarget.contains(event.relatedTarget) &&
            event.relatedTarget !== trigger.current
          )
            menu.current.hidePopover();
        }}
      >
        {presets.map((seconds) => (
          <button
            key={seconds}
            role="menuitemradio"
            tabIndex={-1}
            aria-checked={size === seconds}
            onClick={() => {
              setSize(seconds);
              menu.current.hidePopover();
              trigger.current.focus({ preventScroll: true });
            }}
          >
            {seconds} {seconds === 1 ? "second" : "seconds"}
            {size === seconds && <Check />}
          </button>
        ))}
      </div>
    </>
  );
}
function Numeric({ label, value, onChange, clock = false, mobile }) {
  const [draft, set] = useState(null),
    [size, setSize] = useState(0.25);
  // Step from the value as shown, so a hidden 3.2499 moves on from 3.25.
  const shown = clock ? Math.round(value * 100) / 100 : +value.toFixed(3);
  function commit() {
    const bits = draft?.trim().split(":").map(Number);
    if (bits?.length <= 2 && bits.every(Number.isFinite))
      onChange(bits.length === 2 ? bits[0] * 60 + bits[1] : bits[0]);
    set(null);
  }
  return (
    <div className={clock ? "numeric time-field" : "numeric"}>
      <label>
        {label}
        <input
          aria-label={label}
          inputMode={clock ? "text" : "decimal"}
          value={draft ?? (clock ? time(value) : shown)}
          onChange={(e) => set(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.target.blur();
          }}
        />
      </label>
      <div className="step">
        <button aria-label={"Decrease " + label} onClick={() => onChange(stepped(shown, size, -1))}>
          <Minus />
        </button>
        {mobile ? (
          <span className="size">
            {size} s
            <ChevronDown />
            <select
              aria-label={label + " step"}
              value={size}
              onChange={(e) => setSize(+e.target.value)}
            >
              {presets.map((s) => (
                <option key={s} value={s}>
                  {s} {s === 1 ? "second" : "seconds"}
                </option>
              ))}
            </select>
          </span>
        ) : (
          <PresetMenu label={label} size={size} setSize={setSize} />
        )}
        <button aria-label={"Increase " + label} onClick={() => onChange(stepped(shown, size, 1))}>
          <Plus />
        </button>
      </div>
    </div>
  );
}
// Blends two #rrggbb colours, p of a and the rest of b, for canvas fills.
function mix(a, b, p) {
  const rgb = (hex) => hex.match(/[0-9a-f]{2}/gi).map((x) => parseInt(x, 16));
  const [x, y] = [rgb(a), rgb(b)];
  return `rgb(${x.map((v, k) => Math.round(v * p + y[k] * (1 - p)))})`;
}
function Wave({ track, blocks, i, range, setEdge, pos, scrub, cut, begin }) {
  const ref = useRef(),
    drag = useRef(),
    [speed, setSpeed] = useState(0);
  const duration = track.buffer.duration,
    pct = (v) => (100 * v) / duration + "%";
  useEffect(() => {
    const canvas = ref.current;
    const draw = () => {
      const w = (canvas.width = canvas.clientWidth * 2),
        h = (canvas.height = canvas.clientHeight * 2),
        c = canvas.getContext("2d");
      const data = track.peaks;
      const accent = getComputedStyle(canvas).getPropertyValue("--accent").trim(),
        selected = mix(accent, "#0a0a0a", 0.92),
        kept = mix(accent, "#0e0e0e", 0.53),
        dropped = mix(accent, "#535353", 0.04);
      for (let x = 0; x < w; x += 5) {
        const t = (x / w) * duration;
        const b = blocks.find((b) => b.start <= t && b.end >= t);
        const excluded = cut && t >= range[0] && t <= range[1];
        const amp = b
          ? Math.min(1, (t - b.start) / (b.in || 1e-9)) * Math.min(1, (b.end - t) / (b.out || 1e-9))
          : 1;
        const y = Math.max(
          3,
          amp *
            h *
            0.88 *
            Math.max(
              ...data.slice(
                Math.floor((x / w) * data.length),
                Math.ceil(((x + 5) / w) * data.length),
              ),
            ),
        );
        c.fillStyle = excluded ? "#ff9c88" : !b ? dropped : b === blocks[i] ? selected : kept;
        c.fillRect(x, (h - y) / 2, 3.6, y);
      }
    };
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    draw();
    return () => observer.disconnect();
  }, [track, blocks, i, range[0], range[1], cut]);
  function at(e) {
    const r = ref.current.getBoundingClientRect();
    return clamp((e.clientX - r.left) / r.width, 0, 1) * duration;
  }
  // A handle knob or the playhead thumb always picks that control. Otherwise
  // the closest line within reach wins, so the playhead can be grabbed right
  // beside a handle. Anywhere else seeks there and keeps scrubbing.
  function down(e) {
    if (drag.current || e.button > 0) return;
    const r = ref.current.getBoundingClientRect();
    const gap = (v) => Math.abs(e.clientX - r.left - (v / duration) * r.width);
    const knob = e.target.dataset.edge;
    const n = knob != null ? +knob : +(gap(range[1]) < gap(range[0]));
    const thumb =
      e.target.classList.contains("thumb") ||
      (knob == null &&
        gap(pos) <= (e.pointerType === "mouse" ? 13 : 22) &&
        gap(pos) < gap(range[n]));
    e.currentTarget.setPointerCapture(e.pointerId);
    if (!thumb && (knob != null || gap(range[n]) <= 13)) {
      begin();
      drag.current = { edge: n };
    } else {
      const v = thumb ? pos : at(e);
      drag.current = { v, x: e.clientX, x0: e.clientX };
      scrub.start(v);
    }
  }
  // The playhead follows the finger's movement rather than jumping to it.
  // Sliding the finger above or below the waveform slows it down.
  function move(e) {
    const d = drag.current;
    if (!d) return;
    if (d.edge != null) return setEdge(d.edge, at(e), true);
    const r = ref.current.getBoundingClientRect();
    const away = Math.max(0, r.top - e.clientY, e.clientY - r.bottom);
    const rate = away < 48 ? 1 : away < 128 ? 1 / 4 : 1 / 16;
    d.v = clamp(d.v + ((e.clientX - d.x) / r.width) * duration * rate, 0, duration);
    d.x = e.clientX;
    if (rate < 1 || Math.abs(e.clientX - d.x0) > 4) setSpeed(rate);
    scrub.move(d.v);
  }
  function up() {
    const d = drag.current;
    drag.current = null;
    setSpeed(0);
    if (d && d.edge == null) scrub.end(d.v);
  }
  return (
    <>
      <div
        className={"wave " + (cut ? "cut" : "")}
        onPointerDown={down}
        onPointerMove={move}
        onLostPointerCapture={up}
      >
        <canvas ref={ref} />
        <div
          className="selection"
          style={{ left: pct(range[0]), width: pct(range[1] - range[0]) }}
        />
        {[0, 1].map((n) => (
          <div key={n} className={"handle h" + n} style={{ left: pct(range[n]) }}>
            <i data-edge={n} />
          </div>
        ))}
        <div className="playhead" style={{ left: pct(pos) }} />
        <div className="thumb" style={{ left: pct(pos) }} />
        {speed > 0 && (
          <div className="scrub">
            <b>{time(pos)}</b>
            {speed === 1 ? "Slide down to fine-tune" : speed === 1 / 4 ? "¼ speed" : "1/16 speed"}
          </div>
        )}
      </div>
      <div className="ticks">
        {[0, 0.25, 0.5, 0.75, 1].map((n) => (
          <span key={n}>{time(duration * n).slice(0, -3)}</span>
        ))}
      </div>
    </>
  );
}
export default function Editor({ mobile = false, song = {} }) {
  const [track, T] = useState(),
    [blocks, B] = useState([]),
    [i, I] = useState(0),
    [cut, C] = useState(null),
    [pos, P] = useState(0),
    [playing, A] = useState(false),
    [busy, W] = useState(""),
    [notice, N] = useState(""),
    [modal, M] = useState(""),
    [rows, R] = useState([]),
    [query, Q] = useState(""),
    [ext, E] = useState("mp3");
  const ctx = useRef(),
    stopper = useRef(),
    undo = useRef([]),
    redo = useRef([]);
  const b = blocks[i],
    range = cut || [b?.start, b?.end];
  function stop() {
    stopper.current?.();
    stopper.current = null;
    A(false);
  }
  useEffect(
    () => () => {
      stopper.current?.();
      ctx.current?.close();
    },
    [],
  );
  function listen(start) {
    stop();
    ctx.current.resume();
    A(true);
    stopper.current = preview(
      ctx.current,
      track.buffer,
      blocks,
      start,
      P,
      () => {
        A(false);
        P(blocks[0].start);
        stopper.current = null;
      },
      (message) => {
        stop();
        N(message);
      },
      mobile ? pausePhone : null,
    );
  }
  function seek(v) {
    const start = nearest(blocks, v);
    P(start);
    if (playing) listen(start);
  }
  // Playback pauses while the playhead is dragged and resumes from where it
  // is released.
  const resume = useRef(false);
  const scrub = {
    start(v) {
      resume.current = playing;
      stop();
      P(nearest(blocks, v));
    },
    move: (v) => P(nearest(blocks, v)),
    end(v) {
      if (resume.current) listen(nearest(blocks, v));
      resume.current = false;
    },
  };
  function remember() {
    stop();
    undo.current = [...undo.current.slice(-79), { blocks, i }];
    redo.current = [];
    N("");
  }
  function change(next, index = i, drag = false) {
    if (!drag) remember();
    B(next);
    I(index);
    P(next[0].start);
    C(null);
  }
  function history(a, z) {
    if (!a.current.length) return;
    z.current.push({ blocks, i });
    const last = a.current.pop();
    stop();
    change(last.blocks, last.i, true);
  }
  function edge(n, v, drag) {
    const next = [...range];
    const gap = Math.min(0.02, range[1] - range[0]);
    const low = cut ? b.start : (blocks[i - 1]?.end ?? 0),
      high = cut ? b.end : (blocks[i + 1]?.start ?? track.buffer.duration);
    next[n] = n ? clamp(v, next[0] + gap, high) : clamp(v, low, next[1] - gap);
    if (cut) C(next);
    else change(blocks.with(i, bound({ ...b, start: next[0], end: next[1] })), i, drag);
  }
  function apply(action) {
    try {
      const next = edit(blocks, i, ...(cut || [pos, b.end]), action);
      if (next.length > 100) throw Error("Maximum 100 blocks");
      change(next, Math.min(next.length - 1, i));
    } catch (e) {
      N(e.message);
    }
  }
  async function run(msg, fn) {
    stop();
    N("");
    W(msg);
    try {
      await fn();
    } catch (e) {
      if (e.name !== "AbortError") N(e.message || "Could not process this track");
    } finally {
      W("");
    }
  }
  useEffect(() => {
    if (notice && !modal) window.scrollTo({ top: 0, behavior: "smooth" });
  }, [notice, modal]);
  async function load(file) {
    ctx.current ??= new AudioContext();
    window.scrollTo(0, 0);
    M("");
    if (mobile) {
      T(null);
      B([]);
    }
    const buffer = await ctx.current.decodeAudioData(file.data);
    if (buffer.duration < 0.05) throw Error("Track too short");
    T({ ...file, data: null, buffer, peaks: peaks(buffer) });
    B([block(0, buffer.duration)]);
    I(0);
    C(null);
    P(0);
    undo.current = [];
    redo.current = [];
    E(Object.hasOwn(formats, extension(file.name)) ? extension(file.name) : "mp3");
  }
  function open(row) {
    run("Opening audio…", async () => {
      ctx.current ??= new AudioContext();
      const file = await openFile(mobile, row);
      if (file) await load(file);
    });
  }
  useEffect(() => {
    open(song);
    window.addEventListener("pagehide", stop);
    return () => window.removeEventListener("pagehide", stop);
  }, []);
  function phone() {
    run("Looking for audio…", async () => {
      R(await listPhone());
      Q("");
      M("phone");
    });
  }
  function returnToMusic(message = "", replacedId = "") {
    stop();
    if (mobile)
      window.ReactNativeWebView.postMessage(JSON.stringify({ op: "close", message, replacedId }));
    else window.parent.postMessage({ op: "close-cutter", message, replacedId }, location.origin);
  }
  function save(replace) {
    run(
      replace && track.libraryId
        ? "Replacing song… Check Android for a permission prompt."
        : "Rendering audio…",
      async () => {
        const message = await saveFile(mobile, track, blocks, ext, replace);
        if (message) returnToMusic(message, replace ? track.libraryId : "");
      },
    );
  }
  const actions = (
    <div className="actions">
      <button className="green" onClick={() => open()}>
        <FolderOpen />
        {mobile ? "Open audio" : "Open Mac file"}
      </button>
      {!mobile && (
        <button onClick={phone}>
          <Smartphone />
          Browse phone
        </button>
      )}
    </div>
  );
  return (
    <main>
      <header>
        <button
          id="close-cutter"
          aria-label="Back to MyMusic"
          disabled={!!busy}
          onClick={() => returnToMusic()}
        >
          <ArrowLeft />
        </button>
        <strong>Audio cutter</strong>
      </header>
      {notice && (
        <aside role="status">
          {notice}
          <button onClick={() => N("")}>
            <X />
          </button>
        </aside>
      )}
      {!track ? (
        <section className="empty">
          <div className="graphic">
            {Array.from({ length: 77 }, (_, i) => (
              <i
                key={i}
                style={{
                  height:
                    Math.round(
                      (6 + Math.abs(Math.sin(i * 31) * Math.cos(i * 0.21)) * 88) *
                        Math.sin((Math.PI * (i + 1)) / 78),
                    ) + "%",
                }}
              />
            ))}
            <span>
              <Scissors />
            </span>
          </div>
          <h1>Cut your audio</h1>
          <p>Trim a track, remove sections, and fade each block.</p>
          {actions}
          <small>MP3 · M4A · WAV · FLAC · OGG · AAC · OPUS</small>
        </section>
      ) : (
        <>
          <div className="title">
            <FileMusic />
            <div>
              <h2>{track.name}</h2>
              <small>
                {track.model || (mobile ? "Android" : "Mac")} · {time(track.buffer.duration)}{" "}
                original
              </small>
            </div>
            <button
              aria-label="Undo"
              disabled={!undo.current.length}
              onClick={() => history(undo, redo)}
            >
              <Undo2 />
            </button>
            <button
              aria-label="Redo"
              disabled={!redo.current.length}
              onClick={() => history(redo, undo)}
            >
              <Redo2 />
            </button>
          </div>
          <section className="panel">
            <Wave
              {...{ track, blocks, i, range, pos, scrub, cut }}
              begin={() => (cut ? stop() : remember())}
              setEdge={edge}
            />
            <div className="transport">
              <button aria-label="Restart" onClick={() => seek(0)}>
                <SkipBack />
              </button>
              <button
                className="green round"
                aria-label={playing ? "Pause" : "Play"}
                onClick={() =>
                  playing ? stop() : listen(pos < blocks.at(-1).end ? pos : blocks[0].start)
                }
              >
                {playing ? <Pause /> : <Play fill="currentColor" />}
              </button>
              <button
                aria-label="Stop"
                onClick={() => {
                  stop();
                  P(blocks[0].start);
                }}
              >
                <Square />
              </button>
              <output>{time(pos)}</output>
            </div>
          </section>
          <div className="workspace">
            <section>
              <div className="row">
                <h3>{cut ? "Remove range" : "Trim block " + (i + 1)}</h3>
                {cut ? (
                  <>
                    <button onClick={() => C(null)}>Cancel</button>
                    <button className="danger" onClick={() => apply("cut")}>
                      <Scissors />
                      Cut
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={() => apply("split")}
                      disabled={pos <= b.start || pos >= b.end}
                    >
                      <SplitSquareHorizontal />
                      Split
                    </button>
                    <button
                      onClick={() => {
                        stop();
                        C([b.start + (b.end - b.start) / 3, b.end - (b.end - b.start) / 3]);
                      }}
                    >
                      <Scissors />
                      Cut out
                    </button>
                  </>
                )}
              </div>
              <div className="pair">
                {["Start", "End"].map((label, n) => (
                  <Numeric
                    mobile={mobile}
                    key={label}
                    label={label}
                    clock
                    value={range[n]}
                    onChange={(v) => edge(n, v)}
                  />
                ))}
              </div>
              {!cut && (
                <div className="pair">
                  {["in", "out"].map((k) => (
                    <Numeric
                      mobile={mobile}
                      key={k}
                      label={"Fade " + k + " (s)"}
                      value={b[k]}
                      onChange={(v) => change(blocks.with(i, bound({ ...b, [k]: Math.max(0, v) })))}
                    />
                  ))}
                </div>
              )}
            </section>
            <section>
              <div className="row">
                <h3>Kept blocks</h3>
                <small>{time(lengthOf(blocks))} total</small>
              </div>
              <div className="blocks">
                {blocks.map((x, j) => (
                  <div key={j} className={j === i ? "active" : ""}>
                    <button
                      disabled={!!cut}
                      onClick={() => {
                        stop();
                        I(j);
                        P(x.start);
                      }}
                    >
                      <b>{j + 1}</b>
                      {time(x.start)} – {time(x.end)}
                      <ChevronRight />
                    </button>
                    {blocks.length > 1 && (
                      <button
                        aria-label={"Remove block " + (j + 1)}
                        disabled={!!cut}
                        onClick={() => change(blocks.toSpliced(j, 1), 0)}
                      >
                        <Trash2 />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <button
                className="green full"
                disabled={!!cut}
                onClick={() => {
                  stop();
                  N("");
                  M("save");
                }}
              >
                <Save />
                Save audio
              </button>
            </section>
          </div>
        </>
      )}
      {modal && (
        <div className="shade">
          <section className="dialog">
            <div className="row">
              <h3>
                {modal === "phone"
                  ? "Phone audio"
                  : modal === "confirm"
                    ? "Replace original?"
                    : "Save audio"}
              </h3>
              <button aria-label="Close" onClick={() => M("")}>
                <X />
              </button>
            </div>
            {modal === "phone" ? (
              <>
                <input
                  type="search"
                  value={query}
                  placeholder="Search phone files"
                  onChange={(e) => Q(e.target.value)}
                />
                {!rows.length && <p>No audio found in the phone’s media folders.</p>}
                {rows
                  .filter((r) => r.path.toLowerCase().includes(query.toLowerCase()))
                  .map((r) => (
                    <button className="file" key={r.id} onClick={() => open(r)}>
                      {r.model} · {r.path}
                    </button>
                  ))}
              </>
            ) : modal === "confirm" ? (
              <>
                <p>
                  This overwrites {track.name} with the edited audio. This cannot be undone. The song keeps its tags and artwork.
                </p>
                {track.libraryId && (
                  <small>
                    Approve the write on Android if prompted. If MyMusic is in the background, tap
                    its edit notification.
                  </small>
                )}
                <button className="danger full" onClick={() => save(true)}>
                  Replace original
                </button>
              </>
            ) : (
              <>
                <p>
                  {time(lengthOf(blocks))} · {blocks.length} kept{" "}
                  {blocks.length === 1 ? "block" : "blocks"}
                </p>
                <label>
                  Format
                  <select value={ext} onChange={(e) => E(e.target.value)}>
                    {Object.entries(formats).map(([key, f]) => (
                      <option key={key} value={key}>
                        {key.toUpperCase()} · {f[2] ? f[2] + "bps" : "Lossless"}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="green full" onClick={() => save(false)}>
                  <Save />
                  Save as new
                </button>
                <button
                  className="full"
                  disabled={!track.replace || ext !== extension(track.name)}
                  onClick={() => M("confirm")}
                >
                  Replace original
                </button>
                {!track.replace ? (
                  <small>Use Chrome or Edge for in-place editing.</small>
                ) : (
                  ext !== extension(track.name) && (
                    <small>Match the original format to replace.</small>
                  )
                )}
              </>
            )}
            {notice && <p>{notice}</p>}
          </section>
        </div>
      )}
      {busy && (
        <div className="shade">
          <strong>{busy}</strong>
        </div>
      )}
    </main>
  );
}
