import { LevelSlider } from "./LevelSlider";

// Volume → Boost: makes phone playback louder than the phone's full volume.
export function VolumeBoost({ value, save }: { value: number; save: (level: number) => void }) {
  return (
    <LevelSlider
      id="boost"
      label="Boost on phone"
      value={value}
      min={0}
      max={12}
      initial={0}
      format={(level) => (level ? "+" + level + " dB" : "Off")}
      less="Less boost"
      more="More boost"
      reset="Turn off boost"
      note="Makes music louder than the phone's full volume. High levels can distort. Turn it off before using headphones."
      save={save}
    />
  );
}
