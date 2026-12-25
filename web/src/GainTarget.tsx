import { useEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";

export const defaultTarget = -14;
const lowest = -23;
const highest = -5;
export const lufs = (level: number) => String(level).replace("-", "−") + " LUFS";

// Settings → ReplayGain level: how loud songs play once ReplayGain has turned them down.
export function GainTarget({ value, save }: { value: number; save: (level: number) => void }) {
  const [level, setLevel] = useState(value);
  // Save once the level settles, with the newest settings, also when the dialog closes first.
  const pending = useRef<number | undefined>(undefined);
  const latest = useRef(save);
  latest.current = save;
  const flush = () => {
    if (pending.current === undefined) return;
    const next = pending.current;
    pending.current = undefined;
    latest.current(next);
  };
  useEffect(() => {
    const timer = setTimeout(flush, 300);
    return () => clearTimeout(timer);
  }, [level]);
  useEffect(() => flush, []);
  function change(next: number) {
    pending.current = Math.max(lowest, Math.min(highest, next));
    setLevel(pending.current);
  }
  return (
    <>
      <label htmlFor="gain-target">Target level · {lufs(level)}</label>
      <div className="volume">
        <button
          aria-label="Quieter"
          title="Quieter"
          disabled={level <= lowest}
          onClick={() => change(level - 1)}
        >
          <Minus />
        </button>
        <input
          id="gain-target"
          type="range"
          min={lowest}
          max={highest}
          value={level}
          aria-valuetext={lufs(level)}
          onChange={(e) => change(+e.target.value)}
        />
        <button
          aria-label="Louder"
          title="Louder"
          disabled={level >= highest}
          onClick={() => change(level + 1)}
        >
          <Plus />
        </button>
      </div>
      <p>
        {lufs(defaultTarget)} is about as loud as Spotify and YouTube Music. Higher levels are
        louder, but songs quieter than the level are not turned up, so volume varies more.
      </p>
      <button
        className="gain-reset"
        disabled={level === defaultTarget}
        onClick={() => change(defaultTarget)}
      >
        Reset to {lufs(defaultTarget)}
      </button>
    </>
  );
}
