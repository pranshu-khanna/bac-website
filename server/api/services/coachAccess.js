/**
 * Coach access to enrichment programs.
 *
 * A signed-in user is treated as a coach when their account email matches the email on an active record in
 * enr_coaches (records that only an admin can create or edit). They may then edit only the programs that
 * record is assigned to through enr_offering_coaches.
 */
const { getDb } = require("../db/pg");
const { publicUser } = require("./authService");

function isAdminYes(value) {
  return String(value || "").trim().toLowerCase() === "yes";
}

/** Active coach records whose email equals the user's email (case/space-insensitive). */
async function findCoachIdsForEmail(email) {
  const normalized = String(email || "").trim().toLowerCase();
  if (!normalized) return [];
  const rows = await getDb()
    .prepare(
      `SELECT id FROM enr_coaches
       WHERE is_active = TRUE
         AND email IS NOT NULL
         AND lower(trim(email)) = ?
       ORDER BY id`,
    )
    .all(normalized);
  return rows.map((r) => Number(r.id));
}

/** Non-archived programs assigned to any of these coach records. */
async function countAssignedPrograms(coachIds) {
  if (!coachIds?.length) return 0;
  const r = await getDb()
    .prepare(
      `SELECT COUNT(DISTINCT o.id) AS n
       FROM enr_offerings o
       JOIN enr_offering_coaches oc ON oc.offering_id = o.id
       WHERE oc.coach_id = ANY(?)
         AND (o.status IS NULL OR o.status != 'archived')`,
    )
    .get([coachIds]); // wrapped: a lone array argument would be read as the whole parameter list
  return Number(r?.n) || 0;
}

/** True when the offering is assigned to one of the coach records and is not archived. */
async function isAssignedProgram(offeringId, coachIds) {
  const id = Number(offeringId);
  if (!Number.isInteger(id) || id <= 0 || !coachIds?.length) return false;
  const r = await getDb()
    .prepare(
      `SELECT 1 AS ok
       FROM enr_offerings o
       JOIN enr_offering_coaches oc ON oc.offering_id = o.id
       WHERE o.id = ?
         AND oc.coach_id = ANY(?)
         AND (o.status IS NULL OR o.status != 'archived')
       LIMIT 1`,
    )
    .get(id, coachIds);
  return Boolean(r);
}

/**
 * What this user may do in the enrichment portal.
 * `{ isAdmin: true }` = full access; `{ isAdmin: false, coachIds }` = coach with at least one program;
 * `null` = no access.
 */
async function resolveEnrichmentAccess(userRow) {
  if (!userRow || !userRow.email_verified) return null;
  if (isAdminYes(userRow.is_enrichment_admin)) return { isAdmin: true, coachIds: null, programCount: null };
  const coachIds = await findCoachIdsForEmail(userRow.email);
  const programCount = await countAssignedPrograms(coachIds);
  if (!programCount) return null;
  return { isAdmin: false, coachIds, programCount };
}

/** publicUser() plus `is_enrichment_coach: "yes"` for non-admin coaches with assigned programs. */
async function publicUserWithAccess(row) {
  const user = publicUser(row);
  if (!user) return user;
  let coach = null;
  if (!isAdminYes(row.is_enrichment_admin)) {
    try {
      coach = (await countAssignedPrograms(await findCoachIdsForEmail(row.email))) > 0 ? "yes" : null;
    } catch (err) {
      console.error("coach lookup failed:", err);
    }
  }
  return { ...user, is_enrichment_coach: coach };
}

module.exports = {
  findCoachIdsForEmail,
  countAssignedPrograms,
  isAssignedProgram,
  resolveEnrichmentAccess,
  publicUserWithAccess,
};
