import { Tag } from "lucide-react";

// Settings → Library → Separator exceptions: artists and genres that stay whole although their
// name contains a separator.
export function SeparatorExceptions({
  names,
  change,
  add,
}: {
  names: string[];
  change: (names: string[]) => void;
  add: () => void;
}) {
  return (
    <>
      <p className="note">
        These artists and genres stay whole, although their name contains a separator.
      </p>
      {names.map((name) => (
        <div key={name} className="folder">
          <div className="row">
            <Tag />
            <span>{name}</span>
          </div>
          <button
            className="text-action"
            aria-label={"Remove " + name}
            onClick={() => change(names.filter((v) => v !== name))}
          >
            Remove
          </button>
        </div>
      ))}
      {!names.length && <p className="note">No exceptions</p>}
      <button className="text-action" onClick={add}>
        Add name
      </button>
    </>
  );
}
