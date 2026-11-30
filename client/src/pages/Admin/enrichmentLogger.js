/**
 * Shared enrichment admin action logger.
 * Call enrichmentLogger.log(buttonKey, context) from any button handler.
 * Server honors Settings → Logging checkboxes (Log to DB / Log to S3).
 * Payload columns are stubbed until field config is defined.
 */
import api from "../../axios";

class EnrichmentLogger {
  /**
   * @param {string} buttonKey — matches enr_log_button_config.button_key
   * @param {Record<string, unknown>} [context] — stub context fields (TBD)
   */
  async log(buttonKey, context = {}) {
    const key = String(buttonKey || "").trim();
    if (!key) return { ok: false, skipped: true, reason: "missing_button_key" };

    try {
      const { data } = await api.post(
        "/enrichment/admin/logging/events",
        {
          buttonKey: key,
          // Stub: concrete columns will be configured later
          context: {
            stub: true,
            ...context,
          },
        },
        // Fire-and-forget audit event: must not trigger the "Saving…" overlay.
        { silent: true },
      );
      return data;
    } catch (err) {
      // Logging must never block the primary action
      console.warn("[EnrichmentLogger] failed", key, err?.response?.data || err.message);
      return { ok: false, error: true };
    }
  }

  /** Fire-and-forget wrapper for click handlers. */
  track(buttonKey, context = {}) {
    void this.log(buttonKey, context);
  }
}

export const enrichmentLogger = new EnrichmentLogger();
export default EnrichmentLogger;
