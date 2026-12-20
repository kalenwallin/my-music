import { createRoot } from "react-dom/client";
import Editor from "./Editor";
const query = new URLSearchParams(location.search);
createRoot(document.getElementById("app")).render(
  <Editor song={{ libraryId: query.get("id"), name: query.get("name") }} />,
);
