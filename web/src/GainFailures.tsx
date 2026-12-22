import { useEffect, useState } from "react";

type Track = Record<string, string>;
type Failure = { id: string; reason: string };

// Settings → Library → Calculate missing ReplayGain, when some songs could not be measured: each
// song and why. The phone keeps the reasons, so they are read when the dialog opens.
export function GainFailures({
  load,
  track,
  turnOff,
}: {
  load: () => Promise<Failure[]>;
  track: (id: string) => Track | undefined;
  turnOff: () => void;
}) {
  const [failures, setFailures] = useState<Failure[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    let open = true;
    load().then(
      (x) => {
        if (!open) return;
        // A phone app from before this dialog answers with its playback state instead.
        if (Array.isArray(x)) setFailures(x);
        else setError("Update MyMusic on the phone to see these songs.");
      },
      () => open && setError("Phone unavailable"),
    );
    return () => {
      open = false;
    };
  }, []);
  return (
    <>
      {failures?.length ? (
        <ul className="failures">
          {failures.map(({ id, reason }) => {
            const t = track(id);
            return (
              <li key={id}>
                {t?.title || t?.path?.split("/").pop() || "Unknown song"}
                {t?.artist && <small>{t.artist}</small>}
                <small className="reason">{reason}</small>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="note">{error || (failures ? "All songs are measured." : "Loading…")}</p>
      )}
      <button className="text-action" onClick={turnOff}>
        Turn off
      </button>
    </>
  );
}
