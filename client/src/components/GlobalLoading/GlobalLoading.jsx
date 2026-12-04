import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { getLoadingSnapshot, isAdminPortalPath, subscribeLoading } from "../../utils/loadingTracker";
import "./GlobalLoading.scss";

// Fast responses never flash the indicator; once shown it stays up long enough to read.
const SHOW_DELAY_MS = 300;
const MIN_VISIBLE_MS = 500;

/**
 * Admin-portal "working…" indicator (rotating icon + text). Shown only on /admin and paths under it,
 * while an API request is in flight:
 * - reads (page data coming from the database): "Loading…", does not block the page
 * - saves (POST/PUT/PATCH/DELETE) or a screen-specific hold: dims and blocks the page so the user
 *   stays put until the write finishes
 */
export default function GlobalLoading() {
  const { pathname } = useLocation();
  const snap = useSyncExternalStore(subscribeLoading, getLoadingSnapshot, getLoadingSnapshot);
  const onAdmin = isAdminPortalPath(pathname);
  const active = onAdmin && snap.total > 0;
  const [visible, setVisible] = useState(false);
  const shownAt = useRef(0);
  const last = useRef({ blocking: false, label: "Loading…" });

  if (active) {
    last.current = {
      blocking: snap.blocking,
      label: snap.label || (snap.writes > 0 ? "Saving…" : "Loading…"),
    };
  }

  useEffect(() => {
    if (active && !visible) {
      const t = setTimeout(() => {
        shownAt.current = Date.now();
        setVisible(true);
      }, SHOW_DELAY_MS);
      return () => clearTimeout(t);
    }
    if (!active && visible) {
      const wait = Math.max(0, MIN_VISIBLE_MS - (Date.now() - shownAt.current));
      const t = setTimeout(() => setVisible(false), wait);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [active, visible]);

  if (!onAdmin || !visible) return null;

  const { blocking, label } = last.current;
  return createPortal(
    <div className={`bac-loading${blocking ? " is-blocking" : ""}`} role="status" aria-live="polite">
      <div className="bac-loading-card">
        <span className="bac-loading-spinner" aria-hidden="true" />
        <p className="bac-loading-label">{label}</p>
        <p className="bac-loading-hint">
          {blocking
            ? "This can take a few seconds. Please keep this page open."
            : "Getting the latest data…"}
        </p>
      </div>
    </div>,
    document.body,
  );
}
