import { useEffect, useState } from "react";
import { archiveEnrichment, fetchArchivePreview } from "./enrichmentAdminApi";
import { enrichmentLogger } from "./enrichmentLogger";
import BusyOverlay from "./BusyOverlay";

export default function AdminEnrichmentArchiveModal({ enrichmentId, onClose, onArchived, coachMode = false }) {
  const [preview, setPreview] = useState(null);
  const [reason, setReason] = useState("Camp has ended");
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetchArchivePreview(enrichmentId).then((data) => {
      if (!cancelled) {
        setPreview(data);
        if (data?.reasons?.[0]) setReason(data.reasons[0]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [enrichmentId]);

  if (!preview) {
    return (
      <div className="enr-adm-modal-backdrop" role="presentation">
        <div className="enr-adm-modal" role="dialog" aria-modal="true" aria-busy="true">
          <p>Loading…</p>
        </div>
      </div>
    );
  }

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      enrichmentLogger.track("archive_confirm", {
        enrichmentId: preview.id,
        reason,
        notifyFamilies: notify,
      });
      await archiveEnrichment({
        id: preview.id,
        reason,
        notifyFamilies: notify,
      });
      onArchived?.(preview.id);
      onClose?.();
    } catch {
      setError("Could not archive this enrichment.");
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => {
    enrichmentLogger.track("archive_cancel", { enrichmentId: preview?.id ?? enrichmentId });
    onClose?.();
  };

  return (
    <div className="enr-adm-modal-backdrop" role="presentation" onClick={cancel}>
      <BusyOverlay show={busy} label="Archiving…" />
      <div
        className="enr-adm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="enr-adm-archive-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="enr-adm-modal-icon" aria-hidden="true">
          🗑
        </div>
        <h2 id="enr-adm-archive-title">Archive “{preview.title}”?</h2>
        <p className="enr-adm-modal-lead">
          This offering will move to Archived. It stays in your records but is no longer available
          to families.
        </p>

        <ul className="enr-adm-modal-effects">
          {preview.effects
            // Coaches cannot open the Archived screen, so don't promise a restore they can't do.
            .map((line) =>
              coachMode && /restore it/i.test(line)
                ? "An administrator can restore it later from Archived"
                : line,
            )
            .map((line) => (
            <li key={line}>
              <span aria-hidden="true">✓</span>
              {line}
            </li>
          ))}
        </ul>

        <label className="enr-adm-field">
          <span>Reason (optional)</span>
          <select value={reason} onChange={(e) => setReason(e.target.value)}>
            {preview.reasons.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>

        <label className="enr-adm-check">
          <input
            type="checkbox"
            checked={notify}
            onChange={(e) => setNotify(e.target.checked)}
          />
          <span>Notify registered families by email</span>
        </label>

        {error ? <p className="enr-adm-error">{error}</p> : null}

        <div className="enr-adm-modal-actions">
          <button type="button" className="enr-adm-btn-ghost" onClick={cancel} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="enr-adm-btn-danger"
            onClick={confirm}
            disabled={busy}
          >
            🗑 Yes, archive it
          </button>
        </div>
      </div>
    </div>
  );
}
