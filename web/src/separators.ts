// Artist and genre tags can name several people or styles. Settings lists the separators with
// spaces between them, such as "; / & feat. x". Punctuation splits a tag anywhere, as each
// character always has. A word only splits between spaced names, so Alex and Malcolm X stay whole.
export function nameSplitter(setting: string) {
  const tokens = setting.split(/\s+/).filter(Boolean);
  const word = (token: string) => /[\p{L}\p{N}]/u.test(token);
  const parts = tokens
    .filter(word)
    .map((token) => "\\s" + token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?=\\s)");
  const marks = tokens.filter((token) => !word(token)).join("");
  if (marks) parts.push("[" + marks.replace(/[\\\]\-^]/g, "\\$&") + "]");
  const at = parts.length ? new RegExp(parts.join("|"), "i") : undefined;
  return (value = "") => {
    const names = (at ? value.split(at) : [value]).map((name) => name.trim()).filter(Boolean);
    return names.length ? Array.from(new Set(names)) : ["Unknown"];
  };
}
