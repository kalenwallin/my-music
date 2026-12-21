// A song's folder, from its path relative to the phone's shared storage. Songs at the top level
// are in "Storage".
export const folderOf = (path: string) => path.split("/").slice(0, -1).join("/") || "Storage";

// Excluding a folder excludes its subfolders too. The phone's scan applies the same rule
// (isExcluded in Music.kt), so excluded songs never reach either client.
export const isExcluded = (folder: string, excluded: string[]) =>
  excluded.some((p) => folder === p || folder.startsWith(p + "/"));

// The excluded folders with one more, which replaces any exclusions of its subfolders.
export const exclude = (excluded: string[], folder: string) =>
  [...excluded.filter((p) => !isExcluded(p, [folder])), folder].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }),
  );

// Every folder holding songs, with its parent folders, counting the songs in each and below.
export type FolderNode = { songs: number; sub: boolean };
export function folderTree(folders: string[]) {
  const nodes = new Map<string, FolderNode>();
  for (const folder of folders) {
    const parts = folder.split("/");
    for (let i = 1; i <= parts.length; i++) {
      const path = parts.slice(0, i).join("/");
      const node = nodes.get(path) || { songs: 0, sub: false };
      node.songs++;
      if (i < parts.length) node.sub = true;
      nodes.set(path, node);
    }
  }
  return nodes;
}

// The folder containing this one, or null at the top level.
export const parentOf = (path: string) =>
  path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : null;
// The folder's own name; a card's absolute path starts from "/".
export const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1) || "/";
