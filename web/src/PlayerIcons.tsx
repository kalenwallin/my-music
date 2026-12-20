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
};
