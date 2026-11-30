import { useEffect } from "react";
import { holdLoading } from "../../utils/loadingTracker";

/** Small rotating ring; inherits the surrounding text color. Use inside buttons. */
export function Spinner({ className = "" }) {
  return <span className={`enr-adm-spinner ${className}`.trim()} aria-hidden="true" />;
}

/**
 * Gives a slow multi-step save its own label ("Publishing…", "Archiving…") in the app-wide
 * loading indicator (components/GlobalLoading). Renders nothing itself: while `show` is true it
 * holds the indicator up, blocking the page so the form can't be submitted twice.
 */
export default function BusyOverlay({ show, label = "Saving…" }) {
  useEffect(() => {
    if (!show) return undefined;
    return holdLoading(label, { blocking: true });
  }, [show, label]);
  return null;
}
