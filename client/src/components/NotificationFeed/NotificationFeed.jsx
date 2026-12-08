import { useEffect, useId, useRef, useState } from "react";
import "./NotificationFeed.scss";

/**
 * Bell + opaque Notification Feed panel (empty stub for now).
 * @param {{
 *   buttonClassName?: string,
 *   className?: string,
 *   open?: boolean,
 *   onOpenChange?: (open: boolean) => void,
 * }} props
 */
export default function NotificationFeed({
  buttonClassName = "",
  className = "",
  open: openProp,
  onOpenChange,
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const controlled = openProp !== undefined;
  const open = controlled ? openProp : uncontrolledOpen;
  const wrapRef = useRef(null);
  const titleId = useId();

  const setOpen = (next) => {
    if (!controlled) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, controlled]);

  return (
    <div className={`notif-feed-wrap${className ? ` ${className}` : ""}`} ref={wrapRef}>
      <button
        type="button"
        className={`notif-feed-btn${buttonClassName ? ` ${buttonClassName}` : ""}`}
        aria-label="Notifications"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        🔔
      </button>
      {open ? (
        <div className="notif-feed" role="dialog" aria-labelledby={titleId}>
          <header className="notif-feed-head">
            <h2 id={titleId}>Notification Feed</h2>
          </header>
          <div className="notif-feed-body">
            <p className="notif-feed-empty">No notifications yet.</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
