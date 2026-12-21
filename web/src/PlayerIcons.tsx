// Draw the phone controls in a 24-unit grid. Solid paths avoid the rounded
// stroke caps and doubled edges of a filled outline icon.
function glyph(path: string, grid = 24) {
  return function PlayerGlyph() {
    return (
      <svg aria-hidden="true" viewBox={`0 0 ${grid} ${grid}`} className="glyph">
        <path fillRule="evenodd" d={path} />
      </svg>
    );
  };
}
const circle = "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20Z";
const dot = "M12 10a2 2 0 1 0 0 4a2 2 0 1 0 0-4Z";
export const phoneTabs = [
  glyph("M2 6h13v2H2zM2 10h13v2H2zM2 14h8v2H2zM17 6h5v2h-3v9a3.5 3.5 0 1 1-2-3.16z"),
  glyph(circle + "M10 7v10l6-5z"),
  glyph(circle + "M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8Z M12 11a1 1 0 1 0 0 2a1 1 0 1 0 0-2Z"),
  glyph("M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8ZM4 20v-2c0-5.3 16-5.3 16 0v2Z"),
  glyph(
    "M2 4q0-2 2-2h8l9.4 9.4q1.2 1.2 0 2.4l-7.6 7.6q-1.2 1.2-2.4 0L2 12ZM6.5 5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3Z",
  ),
  glyph("M2 6q0-2 2-2h6l2 2h8q2 0 2 2v10q0 2-2 2H4q-2 0-2-2Z"),
  glyph(
    "M2 6h2v14h14v2H4q-2 0-2-2ZM6 4q0-2 2-2h12q2 0 2 2v12q0 2-2 2H8q-2 0-2-2ZM14 5v5.2a2.6 2.6 0 1 0 2 2.55V7h3V5Z",
  ),
  glyph(
    "M10 3a7 7 0 1 0 4.2 12.6l6.2 6.2 1.4-1.4-6.2-6.2A7 7 0 0 0 10 3ZM10 5a5 5 0 1 0 0 10a5 5 0 1 0 0-10Z",
  ),
  glyph(dot + "M12 4a2 2 0 1 0 0 4a2 2 0 1 0 0-4ZM12 16a2 2 0 1 0 0 4a2 2 0 1 0 0-4Z"),
];
// The repeat marks and order arrows need finer geometry than the navigation icons.
const repeat = [
  "M18 39V18H60L54.5 12.5L59.5 7.5L73 21L59.5 35L54.5 30L60 25H25V39Z",
  "M66 45V66H24L29.5 71.5L24.5 76.5L11 63L24.5 49L29.5 54L24 59H59V45Z",
].join(" ");
export const controls = {
  Previous: glyph("M4 4H6.7V20H4ZM7 12L20 3.5V20.5Z"),
  Next: glyph("M20 4H17.3V20H20ZM17 12L4 3.5V20.5Z"),
  Back: glyph("M2 12L12 5.3V18.7ZM12 12L22 5.3V18.7Z"),
  Forward: glyph("M22 12L12 5.3V18.7ZM12 12L2 5.3V18.7Z"),
  Play: glyph("M7 4V20L19.6 12Z"),
  Pause: glyph("M5 4h5v16H5ZM14 4h5v16h-5Z"),
  Volume: glyph("M3 9H7L12 4V20L7 15H3ZM14 8c4 1.5 4 6.5 0 8Z"),
  Levels: glyph("M4 10H8V18H4ZM10 2H14V18H10ZM16 7H20V18H16Z"),
  Info: glyph(circle + "M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16ZM11 7H13V9H11ZM11 11H13V17H11Z"),
  Add: glyph("M2 6H14V8H2ZM2 10H14V12H2ZM2 14H10V16H2ZM16 10H18V14H22V16H18V20H16V16H12V14H16Z"),
  // Two bars, like a Material drag handle.
  Drag: glyph("M4 8.5H20V10.5H4ZM4 13.5H20V15.5H4Z"),
  Options: glyph(
    "M7 2H17Q22 2 22 7V17Q22 22 17 22H7Q2 22 2 17V7Q2 2 7 2ZM6 10a2 2 0 1 0 0 4a2 2 0 1 0 0-4Z" +
      dot +
      "M18 10a2 2 0 1 0 0 4a2 2 0 1 0 0-4Z",
  ),
  RepeatOne: glyph(repeat + "M37 35L43 32H47V53H41.5V38L37 40Z", 84),
  RepeatAll: glyph(
    repeat +
      "M42 33C52 33 52 46 46 49L49 52L46 55L42 51C31.5 51 31.5 33 42 33Z" +
      "M42 37C37.5 37 37.5 47 42 47C46.5 47 46.5 37 42 37Z",
    84,
  ),
  Order: glyph("M8 21H54V11L71 24.5L54 38V28H8Z M8 56H54V46L71 59.5L54 73V63H8Z", 84),
  // Album art buttons in the tag editor.
  Edit: glyph(
    "M3 17.25V21h3.75L17.81 9.94l-3.75-3.75ZM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75Z",
  ),
  Delete: glyph("M6 19q0 2 2 2h8q2 0 2-2V7H6ZM19 4h-3.5l-1-1h-5l-1 1H5v2h14Z"),
  // Change album art sources (Material "image" and "language").
  Image: glyph(
    "M21 19V5q0-2-2-2H5Q3 3 3 5v14q0 2 2 2h14q2 0 2-2ZM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5Z",
  ),
  Globe: glyph(
    "M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2Zm6.93 6h-2.95a15.7 15.7 0 0 0-1.38-3.56A8 8 0 0 1 18.92 8ZM12 4.04c.83 1.2 1.48 2.53 1.91 3.96h-3.82c.43-1.43 1.08-2.76 1.91-3.96ZM4.26 14A8 8 0 0 1 4 12c0-.69.1-1.36.26-2h3.38c-.08.66-.14 1.32-.14 2s.06 1.34.14 2Zm.82 2h2.95c.32 1.25.78 2.45 1.38 3.56A8 8 0 0 1 5.08 16Zm2.95-8H5.08a8 8 0 0 1 4.33-3.56A15.7 15.7 0 0 0 8.03 8ZM12 19.96c-.83-1.2-1.48-2.53-1.91-3.96h3.82c-.43 1.43-1.08 2.76-1.91 3.96ZM14.34 14H9.66c-.09-.66-.16-1.32-.16-2s.07-1.35.16-2h4.68c.09.65.16 1.32.16 2s-.07 1.34-.16 2Zm.25 5.56c.6-1.11 1.06-2.31 1.38-3.56h2.95a8 8 0 0 1-4.33 3.56ZM16.36 14c.08-.66.14-1.32.14-2s-.06-1.34-.14-2h3.38c.16.64.26 1.31.26 2s-.1 1.36-.26 2Z",
  ),
};
