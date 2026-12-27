import { LevelSlider } from "./LevelSlider";

export const defaultTarget = -14;
export const lufs = (level: number) => String(level).replace("-", "−") + " LUFS";

// Settings → ReplayGain level: how loud songs play once ReplayGain has turned them down.
export function GainTarget({ value, save }: { value: number; save: (level: number) => void }) {
  return (
    <LevelSlider
      id="gain-target"
      label="Target level"
      value={value}
      min={-23}
      max={-5}
      initial={defaultTarget}
      format={lufs}
      less="Quieter"
      more="Louder"
      reset={"Reset to " + lufs(defaultTarget)}
      note={
        lufs(defaultTarget) +
        " is about as loud as Spotify and YouTube Music. Higher levels are louder, but songs quieter than the level are not turned up, so volume varies more."
      }
      save={save}
    />
  );
}
