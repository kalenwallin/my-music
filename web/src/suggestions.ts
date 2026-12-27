type Song = Record<string, string>;

// Every distinct value a tag has in the library, most used first.
export function tagValues(songs: Song[], field: string) {
  const counts = new Map<string, number>();
  for (const song of songs) {
    const value = song[field]?.trim();
    if (value && value !== "<unknown>") counts.set(value, (counts.get(value) || 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], undefined, { numeric: true }))
    .map(([value]) => value);
}

// Values starting with the typed text come first, then those with a word starting with it, then
// the rest containing it. The order of values is kept within each group.
export function suggest(values: string[], typed: string, limit = 8) {
  const text = typed.trim().toLowerCase();
  if (!text) return [];
  const groups: string[][] = [[], [], []];
  for (const value of values) {
    if (value === typed.trim()) continue;
    const lower = value.toLowerCase();
    let at = lower.indexOf(text);
    if (at < 0) continue;
    let rank = at === 0 ? 0 : 2;
    for (; rank === 2 && at > 0; at = lower.indexOf(text, at + 1))
      if (!/[\p{L}\p{N}]/u.test(lower[at - 1])) rank = 1;
    groups[rank].push(value);
  }
  return groups.flat().slice(0, limit);
}
