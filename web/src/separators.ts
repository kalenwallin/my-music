// Artist and genre tags can name several people or styles. Settings lists the separators with
// spaces between them, such as "; / & feat. x". Punctuation splits a tag anywhere, as each
// character always has. A word only splits between spaced names, so Alex and Malcolm X stay whole.
// Names in keep, such as "Tyler, The Creator", stay whole although they contain a separator.
export function nameSplitter(setting: string, keep: string[] = []) {
  const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tokens = setting.split(/\s+/).filter(Boolean);
  const word = (token: string) => /[\p{L}\p{N}]/u.test(token);
  const parts = tokens.filter(word).map((token) => "\\s" + literal(token) + "(?=\\s)");
  const marks = tokens.filter((token) => !word(token)).join("");
  if (marks) parts.push("[" + marks.replace(/[\\\]\-^]/g, "\\$&") + "]");
  const separator = parts.join("|");
  const at = separator ? new RegExp(separator, "i") : undefined;
  // A kept name must fill the space between separators, so "T & Sugah" does not match in
  // "Matt & Sugah". The longest comes first, as one kept name can start with another.
  const names = keep
    .map((name) => name.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((name) => literal(name).replace(/\s+/g, "\\s+"));
  const whole =
    at && names.length
      ? new RegExp(`^\\s*(${names.join("|")})(?=\\s*$|\\s*(?:${separator})|${separator})`, "i")
      : undefined;
  const split = (value: string) => {
    if (!at || !whole) return at ? value.split(at) : [value];
    const found: string[] = [];
    for (let rest = value; ; ) {
      const kept = whole.exec(rest);
      if (kept) {
        found.push(kept[1]);
        rest = rest.slice(kept[0].length);
      }
      const next = at.exec(rest);
      if (!kept) found.push(next ? rest.slice(0, next.index) : rest);
      if (!next) return found;
      rest = rest.slice(next.index + next[0].length);
    }
  };
  return (value = "") => {
    const names = split(value).map((name) => name.trim()).filter(Boolean);
    return names.length ? Array.from(new Set(names)) : ["Unknown"];
  };
}
