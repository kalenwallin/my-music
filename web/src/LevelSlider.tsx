import { useEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";

// A setting on a slider between − and + buttons, with a button that resets it.
export function LevelSlider({
  id,
  label,
  value,
  min,
  max,
  initial,
  format,
  less,
  more,
  reset,
  note,
  save,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  initial: number;
  format: (level: number) => string;
  less: string;
  more: string;
  reset: string;
  note: string;
  save: (level: number) => void;
}) {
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
    pending.current = Math.max(min, Math.min(max, next));
    setLevel(pending.current);
  }
  return (
    <>
      <label htmlFor={id}>
        {label} · <span style={{ textTransform: "none" }}>{format(level)}</span>
      </label>
      <div className="volume">
        <button
          aria-label={less}
          title={less}
          disabled={level <= min}
          onClick={() => change(level - 1)}
        >
          <Minus />
        </button>
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          value={level}
          aria-valuetext={format(level)}
          onChange={(e) => change(+e.target.value)}
        />
        <button
          aria-label={more}
          title={more}
          disabled={level >= max}
          onClick={() => change(level + 1)}
        >
          <Plus />
        </button>
      </div>
      <p>{note}</p>
      <button
        className="gain-reset"
        disabled={level === initial}
        onClick={() => change(initial)}
      >
        {reset}
      </button>
    </>
  );
}
