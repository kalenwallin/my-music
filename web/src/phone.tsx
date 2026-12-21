import { createRoot } from "react-dom/client";
import Player from "./Player";
// The page draws under the status and navigation bars. App.tsx passes their heights in the address
// for the first paint and injects --top and --bottom again when they change.
const bars = new URLSearchParams(location.search);
for (const side of ["top", "bottom"])
  document.documentElement.style.setProperty("--" + side, (Number(bars.get(side)) || 0) + "px");
createRoot(document.getElementById("mount")!).render(<Player phone />);
