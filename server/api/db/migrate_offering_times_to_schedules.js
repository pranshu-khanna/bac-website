/**
 * One-time migration: move start/end time columns from enr_offerings → enr_schedules.
 *
 *   node server/api/db/migrate_offering_times_to_schedules.js
 */
const { getDb, DB_PATH } = require("./database");

function columnNames(db, table) {
  return new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
}

function main() {
  const db = getDb();
  const offeringCols = columnNames(db, "enr_offerings");
  const scheduleCols = columnNames(db, "enr_schedules");

  const timeCols = ["start_time_text", "end_time_text", "start_minutes", "end_minutes"];
  const offeringHasTimes = timeCols.every((c) => offeringCols.has(c));
  const scheduleHasTimes = timeCols.every((c) => scheduleCols.has(c));

  if (!offeringHasTimes && scheduleHasTimes) {
    console.log(`Already migrated (${DB_PATH})`);
    return;
  }

  const migrate = db.transaction(() => {
    if (!scheduleHasTimes) {
      db.exec(`
        ALTER TABLE enr_schedules ADD COLUMN start_time_text TEXT;
        ALTER TABLE enr_schedules ADD COLUMN end_time_text TEXT;
        ALTER TABLE enr_schedules ADD COLUMN start_minutes INTEGER;
        ALTER TABLE enr_schedules ADD COLUMN end_minutes INTEGER;
      `);
    }

    if (offeringHasTimes) {
      db.exec(`
        UPDATE enr_schedules
        SET
          start_time_text = (
            SELECT o.start_time_text FROM enr_offerings o WHERE o.id = enr_schedules.offering_id
          ),
          end_time_text = (
            SELECT o.end_time_text FROM enr_offerings o WHERE o.id = enr_schedules.offering_id
          ),
          start_minutes = (
            SELECT o.start_minutes FROM enr_offerings o WHERE o.id = enr_schedules.offering_id
          ),
          end_minutes = (
            SELECT o.end_minutes FROM enr_offerings o WHERE o.id = enr_schedules.offering_id
          )
        WHERE EXISTS (
          SELECT 1 FROM enr_offerings o
          WHERE o.id = enr_schedules.offering_id
            AND (
              o.start_time_text IS NOT NULL
              OR o.end_time_text IS NOT NULL
              OR o.start_minutes IS NOT NULL
              OR o.end_minutes IS NOT NULL
            )
        );
      `);

      // Offerings that have times but no schedule row yet (e.g. incomplete date range).
      db.exec(`
        INSERT INTO enr_schedules (
          offering_id, schedule_kind, timezone, sort_order,
          start_time_text, end_time_text, start_minutes, end_minutes
        )
        SELECT
          o.id, 'weekly', 'America/Los_Angeles', 0,
          o.start_time_text, o.end_time_text, o.start_minutes, o.end_minutes
        FROM enr_offerings o
        WHERE (
          o.start_time_text IS NOT NULL
          OR o.end_time_text IS NOT NULL
          OR o.start_minutes IS NOT NULL
          OR o.end_minutes IS NOT NULL
        )
        AND NOT EXISTS (
          SELECT 1 FROM enr_schedules s WHERE s.offering_id = o.id
        );
      `);

      for (const col of timeCols) {
        db.exec(`ALTER TABLE enr_offerings DROP COLUMN ${col}`);
      }
    }
  });

  migrate();

  const afterOffer = columnNames(db, "enr_offerings");
  const afterSched = columnNames(db, "enr_schedules");
  const withTimes = db
    .prepare(
      `SELECT COUNT(*) AS n FROM enr_schedules
       WHERE start_time_text IS NOT NULL OR start_minutes IS NOT NULL`,
    )
    .get().n;

  console.log(
    JSON.stringify(
      {
        db: DB_PATH,
        offeringsStillHasTimeCols: timeCols.some((c) => afterOffer.has(c)),
        schedulesHasTimeCols: timeCols.every((c) => afterSched.has(c)),
        schedulesWithTimes: withTimes,
      },
      null,
      2,
    ),
  );
}

main();
