import { createRoot } from "react-dom/client";
import Editor from "./Editor";
const query = new URLSearchParams(location.search);
// The editor's palette is mixed from --accent, so it matches the player's accent colour.
const accent = query.get("accent");
if (/^#[0-9a-f]{6}$/i.test(accent)) document.documentElement.style.setProperty("--accent", accent);
createRoot(document.getElementById("app")).render(
  <Editor song={{ libraryId: query.get("id"), name: query.get("name") }} />,
);
