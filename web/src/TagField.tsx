import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { suggest, tagValues } from "./suggestions";

// A tag editor field that suggests the library's existing values for that tag while typing.
export function TagField({
  name,
  label = name,
  songs,
  value,
  placeholder,
}: {
  name: string;
  label?: string;
  songs: Record<string, string>[];
  value?: string;
  placeholder?: string;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState("");
  const [active, setActive] = useState(-1);
  const [place, setPlace] = useState({ above: false, height: 0 });
  const values = useMemo(() => (name === "track" ? [] : tagValues(songs, name)), [songs, name]);
  const matches = useMemo(() => suggest(values, typed), [values, typed]);
  const open = matches.length > 0;

  // Open towards the side of the field with room, inside the dialog and clear of the keyboard.
  useLayoutEffect(() => {
    if (!open) return;
    const box = input.current!.closest<HTMLElement>(".dialog")!;
    const measure = () => {
      const field = input.current!.getBoundingClientRect(),
        bounds = box.getBoundingClientRect(),
        header = box.querySelector("header")?.offsetHeight || 0,
        bottom = Math.min(bounds.bottom, window.visualViewport?.height ?? window.innerHeight),
        below = bottom - field.bottom,
        above = field.top - 24 - bounds.top - header,
        up = below < Math.min(matches.length * 44, 220) && above > below;
      setPlace({ above: up, height: Math.max(44, Math.min(264, (up ? above : below) - 8)) });
    };
    measure();
    box.addEventListener("scroll", measure);
    window.addEventListener("resize", measure);
    return () => {
      box.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [open, matches.length]);

  function search(text: string) {
    setTyped(text);
    setActive(-1);
  }
  function choose(text: string) {
    input.current!.value = text;
    search("");
  }

  return (
    <div className="tag-field">
      <label>
        {label}
        <input
          ref={input}
          name={name}
          defaultValue={value}
          placeholder={placeholder}
          autoComplete="off"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
          onChange={(e) => search(e.target.value)}
          onBlur={() => search("")}
          onKeyDown={(e) => {
            if (!open || e.nativeEvent.isComposing) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              const count = matches.length;
              const next =
                e.key === "ArrowDown" ? (active + 1) % count : active > 0 ? active - 1 : count - 1;
              setActive(next);
              document.getElementById(`${id}-${next}`)?.scrollIntoView({ block: "nearest" });
            } else if (e.key === "Enter" && active >= 0) choose(matches[active]);
            else if (e.key === "Escape") search("");
            else return;
            e.preventDefault();
          }}
        />
      </label>
      {open && (
        <div
          id={id}
          role="listbox"
          aria-label={`${label} suggestions`}
          className={"suggestions" + (place.above ? " above" : "")}
          style={{ maxHeight: place.height }}
          // Keep the field focused, so the list stays open until the tap lands.
          onMouseDown={(e) => e.preventDefault()}
        >
          {matches.map((text, i) => (
            <button
              key={text}
              id={`${id}-${i}`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={i === active}
              onClick={() => choose(text)}
            >
              {text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
