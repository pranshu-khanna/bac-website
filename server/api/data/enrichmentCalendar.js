/**
 * Calendar is served from enr_calendar_occurrences (SQLite).
 * Kept as a thin re-export for any legacy requires / seed tooling.
 */
const { getEnrichmentCalendar } = require("../services/enrichmentStore");

async function buildEnrichmentCalendar() {
  return await getEnrichmentCalendar();
}

module.exports = { buildEnrichmentCalendar };
