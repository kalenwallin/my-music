import { useEffect, useState } from "react";

type Track = Record<string, string>;
type Failure = { id: string; reason: string };

// Songs that Calculate missing ReplayGain could not measure, or whose tags could not be written, in
// Settings → Library: each song and why. The phone keeps the reasons, so they are read when the
// dialog opens.
export function SongFailures({
  load,
  track,
  empty,
  action,
  run,
}: {
  load: () => Promise<Failure[]>;
  track: (id: string) => Track | undefined;
  empty: string;
  action: string;
  run: () => void;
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
        <p className="note">{error || (failures ? empty : "Loading…")}</p>
      )}
      <button className="text-action" onClick={run}>
        {action}
      </button>
    </>
  );
}
