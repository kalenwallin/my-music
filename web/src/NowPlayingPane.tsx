import { useEffect, useRef, useState, type ReactNode } from "react";

const storageKey = "mymusic:now-playing-width";
const minimum = 316;
const libraryMinimum = 376;

export function NowPlayingPane({ children }: { children: ReactNode }) {
  const panel = useRef<HTMLElement>(null);
  const drag = useRef<{ id: number; offset: number } | null>(null);
  const [preferred, setPreferred] = useState<number>();
  const [viewport, setViewport] = useState(0);

  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(storageKey));
      if (Number.isFinite(saved) && saved >= minimum) setPreferred(saved);
    } catch {
      // Resizing still works when storage is disabled.
    }
    const measure = () => setViewport(panel.current!.parentElement!.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(panel.current!.parentElement!);
    return () => observer.disconnect();
  }, []);

  const max = Math.max(minimum, viewport - 218 - libraryMinimum);
  const clamp = (value: number) => Math.max(minimum, Math.min(max, Math.round(value)));
  const width = clamp(preferred ?? Math.min(510, viewport * 0.34));
  function commit(value?: number) {
    setPreferred(value);
    try {
      if (value === undefined) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, String(value));
    } catch {
      // Keep the in-memory preference.
    }
  }

  return (
    <aside className="right resizable" ref={panel} style={viewport ? { width } : undefined}>
      <div
        className="player-divider"
        role="separator"
        aria-label="Now playing width"
        aria-orientation="vertical"
        aria-valuemin={minimum}
        aria-valuemax={max}
        aria-valuenow={width}
        aria-valuetext={width + " pixels"}
        tabIndex={0}
        title="Drag to resize Now playing · Double-click to reset"
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { id: event.pointerId, offset: event.clientX + width };
        }}
        onPointerMove={(event) => {
          if (drag.current?.id === event.pointerId)
            setPreferred(clamp(drag.current.offset - event.clientX));
        }}
        onLostPointerCapture={(event) => {
          if (drag.current?.id !== event.pointerId) return;
          drag.current = null;
          if (preferred !== undefined) commit(preferred);
        }}
        onDoubleClick={() => commit()}
        onKeyDown={(event) => {
          const step = event.shiftKey ? 64 : 16;
          const next: Record<string, number> = {
            ArrowLeft: width + step,
            ArrowRight: width - step,
            Home: minimum,
            End: max,
          };
          if (event.key === "Enter") commit();
          else if (Object.hasOwn(next, event.key)) commit(clamp(next[event.key]));
          else return;
          event.preventDefault();
        }}
      />
      {children}
    </aside>
  );
}
