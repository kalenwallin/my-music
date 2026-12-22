// Draw the phone controls in a 24-unit grid. Solid paths avoid the rounded
// stroke caps and doubled edges of a filled outline icon.
function glyph(path: string) {
  return function PlayerGlyph() {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className="glyph">
        <path fillRule="evenodd" d={path} />
      </svg>
    );
  };
}
const dot = "M12 10a2 2 0 1 0 0 4a2 2 0 1 0 0-4Z";
export const controls = {
  Previous: glyph("M4 4H6.7V20H4ZM7 12L20 3.5V20.5Z"),
  Next: glyph("M20 4H17.3V20H20ZM17 12L4 3.5V20.5Z"),
  Back: glyph("M2 12L12 5.3V18.7ZM12 12L22 5.3V18.7Z"),
  Forward: glyph("M22 12L12 5.3V18.7ZM12 12L2 5.3V18.7Z"),
  Play: glyph("M7 4V20L19.6 12Z"),
  Pause: glyph("M5 4h5v16H5ZM14 4h5v16h-5Z"),
  Volume: glyph("M3 9H7L12 4V20L7 15H3ZM14 8c4 1.5 4 6.5 0 8Z"),
  Levels: glyph("M4 10H8V18H4ZM10 2H14V18H10ZM16 7H20V18H16Z"),
  // Two bars, like a Material drag handle.
  Drag: glyph("M4 8.5H20V10.5H4ZM4 13.5H20V15.5H4Z"),
  Options: glyph(
    "M7 2H17Q22 2 22 7V17Q22 22 17 22H7Q2 22 2 17V7Q2 2 7 2ZM6 10a2 2 0 1 0 0 4a2 2 0 1 0 0-4Z" +
      dot +
      "M18 10a2 2 0 1 0 0 4a2 2 0 1 0 0-4Z",
  ),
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
