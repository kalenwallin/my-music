export default function Cutter(props: {
  songId: string;
  accent: string;
  close: (replacedId: string) => void;
}): React.JSX.Element;
