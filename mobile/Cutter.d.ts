export default function Cutter(props: {
  songId: string;
  accent: string;
  close: (replacedId: string) => void;
  ref?: React.Ref<{ back(): void }>;
}): React.JSX.Element;
