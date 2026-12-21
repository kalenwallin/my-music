import { useEffect, useMemo, useState, type RefObject } from "react";
import { ChevronRight, CornerLeftUp, Folder, FolderX, Search, X } from "lucide-react";
import { exclude, folderOf, folderTree, isExcluded, nameOf, parentOf } from "./folders";

type Track = Record<string, string>;
const sort = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
const songs = (n: number) => n + (n === 1 ? " song" : " songs");

// Settings → Library → Excluded folders: the folders left out of the scan, then the library's
// folders to browse and exclude. Back clears the search, then leaves the open folder, before it
// closes the dialog.
export function ExcludedFolders({
  tracks,
  excluded,
  change,
  back,
}: {
  tracks: Track[];
  excluded: string[];
  change: (excluded: string[]) => void;
  back: RefObject<(() => boolean) | undefined>;
}) {
  const [at, setAt] = useState<string | null>(null);
  const [find, setFind] = useState("");
  // The phone leaves excluded songs out of its scan. Hiding them here as well updates the list
  // right away, before that rescan arrives.
  const tree = useMemo(
    () => folderTree(tracks.map((t) => folderOf(t.path)).filter((f) => !isExcluded(f, excluded))),
    [tracks, excluded],
  );
  // Excluding the last subfolder of an open folder leaves nothing to browse there, so go up.
  let level = at;
  while (level !== null && !tree.get(level)?.sub) level = parentOf(level);
  const search = find.trim().toLowerCase();
  const shown = [...tree.keys()]
    .filter(search ? (p) => p.toLowerCase().includes(search) : (p) => parentOf(p) === level)
    .sort(sort);
  useEffect(() => {
    back.current = () => {
      if (find) setFind("");
      else if (level !== null) setAt(parentOf(level));
      else return false;
      return true;
    };
    return () => {
      back.current = undefined;
    };
  });
  return (
    <>
      <p className="note">
        Songs in excluded folders leave the library. Playlists, queues and play counts keep them in
        case you include the folder again.
      </p>
      <h4>Excluded</h4>
      {excluded.length ? (
        excluded.map((p) => (
          <div key={p} className="folder">
            <div className="row">
              <FolderX />
              <span>{p}</span>
            </div>
            <button
              className="text-action"
              aria-label={"Include " + p}
              onClick={() => change(excluded.filter((v) => v !== p))}
            >
              Include
            </button>
          </div>
        ))
      ) : (
        <p className="note">No folders excluded</p>
      )}
      <h4>{search ? "Matching folders" : "Folders"}</h4>
      {!search && level !== null && (
        <button className="row" onClick={() => setAt(parentOf(level))}>
          <CornerLeftUp />
          <span>
            {level}
            <small>Up one folder</small>
          </span>
        </button>
      )}
      {shown.map((p) => {
        const node = tree.get(p)!;
        return (
          <div key={p} className="folder">
            <button
              className="row"
              disabled={!node.sub}
              onClick={() => {
                setAt(p);
                setFind("");
              }}
            >
              <Folder />
              <span>
                {search ? p : nameOf(p)}
                <small>{songs(node.songs)}</small>
              </span>
              {node.sub && <ChevronRight />}
            </button>
            <button
              className="text-action"
              aria-label={"Exclude " + p}
              onClick={() => change(exclude(excluded, p))}
            >
              Exclude
            </button>
          </div>
        );
      })}
      {!shown.length && <p className="note">{search ? "No matching folders" : "No folders"}</p>}
      <div className="dialog-search">
        <Search />
        <input
          aria-label="Search folders"
          placeholder="Search folders…"
          value={find}
          onChange={(e) => setFind(e.target.value)}
        />
        {find && (
          <button aria-label="Clear search" title="Clear search" onClick={() => setFind("")}>
            <X />
          </button>
        )}
      </div>
    </>
  );
}
