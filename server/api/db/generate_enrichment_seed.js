#!/usr/bin/env node
/**
 * Generates enrichment_seed.sql from current JS enrichment modules.
 *
 * Usage:
 *   node server/api/db/generate_enrichment_seed.js
 *
 * Apply after schema:
 *   sqlite3 server/api/data/auth.sqlite < server/api/db/enrichment_schema.sql
 *   sqlite3 server/api/data/auth.sqlite < server/api/db/enrichment_seed.sql
 */
const fs = require("fs");
const path = require("path");

/**
 * Seed sources live under db/seed-source/ (legacy JS dumps).
 * Runtime enrichment content is served from SQLite, not these files.
 */
const data = require("./seed-source/enrichmentData.full.js");
const schoolMap = require("./seed-source/enrichmentSchools.js");
const { pages: infoPages, externalBase } = require("./seed-source/enrichmentPages.js");
const mirroredPages = require("./seed-source/enrichmentMirroredPages.js");
const { buildEnrichmentCalendar } = require("./seed-source/enrichmentCalendar.legacy.js");

const OUT = path.join(__dirname, "enrichment_seed.sql");
const POLICIES_PDF =
  "https://enrichment.bayareachess.com/sites/default/files/2026-05/Policies.-2026.pdf";
const TEAM_APPLY =
  "https://docs.google.com/forms/d/e/1FAIpQLSf_CJ5BJ1CaeBkzAjBbzsGgB_hdWhuqEQBhf5J_vQ8V62xL_g/viewform";

const DAY_INDEX = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

const MONTH_INDEX = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
  may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8,
  september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11,
};

function pad(n) {
  return String(n).padStart(2, "0");
}

function toDateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function sqlStr(value) {
  if (value == null || value === "") return "NULL";
  return `'${String(value).replace(/'/g, "''")}'`;
}

function sqlNum(value) {
  if (value == null || Number.isNaN(value)) return "NULL";
  return String(value);
}

function sqlInt(value) {
  if (value == null || Number.isNaN(value)) return "NULL";
  return String(Math.trunc(value));
}

function feeCents(feeText) {
  if (!feeText) return null;
  const m = String(feeText).replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
  if (!m) return null;
  return Math.round(Number(m[1]) * 100);
}

function parseLooseDate(text, fallbackYear = 2026) {
  if (!text) return null;
  const cleaned = String(text).replace(/\./g, "").trim();
  let m = cleaned.match(/(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*,?\s+([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/i);
  if (m && MONTH_INDEX[m[1].toLowerCase()] != null) {
    return new Date(Number(m[3]), MONTH_INDEX[m[1].toLowerCase()], Number(m[2]), 12, 0, 0, 0);
  }
  m = cleaned.match(/([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/i);
  if (m && MONTH_INDEX[m[1].toLowerCase()] != null) {
    return new Date(Number(m[3]), MONTH_INDEX[m[1].toLowerCase()], Number(m[2]), 12, 0, 0, 0);
  }
  m = cleaned.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
  if (m) {
    let year = m[3] ? Number(m[3]) : fallbackYear;
    if (year < 100) year += 2000;
    return new Date(year, Number(m[1]) - 1, Number(m[2]), 12, 0, 0, 0);
  }
  m = cleaned.match(/([A-Za-z]+)\s+(\d{1,2})\b/);
  if (m && MONTH_INDEX[m[1].toLowerCase()] != null) {
    return new Date(fallbackYear, MONTH_INDEX[m[1].toLowerCase()], Number(m[2]), 12, 0, 0, 0);
  }
  return null;
}

function parseTimeToMinutes(text) {
  if (!text) return null;
  const m = String(text).toLowerCase().replace(/\./g, "").match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2] || 0);
  const ampm = m[3];
  if (ampm === "pm" && hour < 12) hour += 12;
  if (ampm === "am" && hour === 12) hour = 0;
  if (!ampm && hour <= 7) hour += 12;
  return hour * 60 + minute;
}

function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function parseCampWhen(when) {
  // "Nov 23–25 · Thanksgiving" | "Sep 7 (Labor Day)" | "Dec 28–31 · Winter"
  const span = when.match(/([A-Za-z]+)\s+(\d{1,2})\s*[–—-]\s*(\d{1,2})/);
  if (span && MONTH_INDEX[span[1].toLowerCase()] != null) {
    const month = MONTH_INDEX[span[1].toLowerCase()];
    const start = new Date(2026, month, Number(span[2]), 12);
    const end = new Date(2026, month, Number(span[3]), 12);
    return { date_start: toDateKey(start), date_end: toDateKey(end) };
  }
  const single = when.match(/([A-Za-z]+)\s+(\d{1,2})\b/);
  if (single && MONTH_INDEX[single[1].toLowerCase()] != null) {
    const d = new Date(2026, MONTH_INDEX[single[1].toLowerCase()], Number(single[2]), 12);
    const key = toDateKey(d);
    return { date_start: key, date_end: key };
  }
  return { date_start: null, date_end: null };
}

function parseOffDates(offText, year = 2026) {
  if (!offText || /no off/i.test(offText)) return [];
  const dates = [];
  const re = /(\d{1,2})\/(\d{1,2})/g;
  let m;
  while ((m = re.exec(offText))) {
    dates.push(`${year}-${pad(Number(m[1]))}-${pad(Number(m[2]))}`);
  }
  return dates;
}

function parseClubLevels(levelsText) {
  const text = String(levelsText || "");
  const cap = text.match(/u(\d{3,4})/i)?.[0]?.toLowerCase() || null;
  const ids = [];
  if (/new/i.test(text)) ids.push("New");
  if (/beg/i.test(text)) ids.push("Beg");
  if (/int/i.test(text) || /intermediate/i.test(text)) ids.push("Int");
  if (/500\s*[-–]\s*1500|uscf/i.test(text)) {
    ids.push("Int", "Adv I", "Adv II");
  }
  return { skillSlugs: [...new Set(ids)], ratingCap: cap };
}

function onlineSkillsFromLabel(label) {
  const t = label.toLowerCase();
  const slugs = [];
  if (/absolute beginner|level\s*1\b|1\s*[-–\/]\s*1\.5|115/.test(t)) {
    slugs.push("New");
    if (/beginner|1\.5|115/.test(t)) slugs.push("Beg");
  } else if (/beginner to intermediate|level\s*2\s*[-–]\s*3|23-beginner/.test(t)) {
    slugs.push("Beg", "Int");
  } else if (/beginner to advanced i|level\s*2\s*[-–]\s*4|2-4-beginner/.test(t)) {
    slugs.push("Beg", "Int", "Adv I");
  } else if (/advanced ii|level\s*2\s*[-–]\s*5|2-5|beginneradvanced-2/.test(t)) {
    slugs.push("Beg", "Int", "Adv I", "Adv II");
  } else if (/beginner/.test(t)) {
    slugs.push("Beg");
  }
  return [...new Set(slugs)];
}

function parseOnlineLabel(label) {
  const dayMatch = label.match(/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)/i);
  const weekday = dayMatch ? DAY_INDEX[dayMatch[1].toLowerCase()] : null;
  const timeMatch = label.match(/(\d{1,2}:\d{2}\s*[–—-]\s*\d{1,2}:\d{2}\s*[AP]M)/i);
  const rangeMatch = label.match(/\((\d{1,2}\/\d{1,2})\s*[–—-]\s*(\d{1,2}\/\d{1,2})\)/);
  const start = rangeMatch ? parseLooseDate(rangeMatch[1], 2026) : null;
  const end = rangeMatch ? parseLooseDate(rangeMatch[2], 2026) : null;
  const times = timeMatch ? timeMatch[1] : "5:15–6:15 PM";
  const [startTime, endTime] = times.split(/[–—-]/).map((s) => s.trim());
  return {
    weekday,
    date_start: start ? toDateKey(start) : null,
    date_end: end ? toDateKey(end) : null,
    start_time_text: startTime,
    end_time_text: endTime,
    start_minutes: parseTimeToMinutes(startTime),
    end_minutes: parseTimeToMinutes(endTime),
  };
}

// --- ID counters ---
let nextLoc = 1;
let nextCoach = 1;
let nextMedia = 1;
let nextSection = 1;
let nextSkill = 1;
let nextOffering = 1;
let nextGrade = 1;
let nextOffSkill = 1;
let nextOffCoach = 1;
let nextSched = 1;
let nextSchedDate = 1;
let nextSchedEx = 1;
let nextCampSession = 1;
let nextCampSlot = 1;
let nextClubRow = 1;
let nextClubSpecial = 1;
let nextPage = 1;
let nextPagePara = 1;
let nextPagePoint = 1;
let nextPageFaq = 1;
let nextCal = 1;
let nextSectionPoint = 1;
let nextFreeEvent = 1;

const lines = [];
const locationBySlug = new Map();
const coachByName = new Map();
const mediaByUrl = new Map();
const sectionByKey = new Map();
const skillBySlug = new Map();
const offeringBySlug = new Map();
const scheduleByOffering = new Map();

function emit(sql) {
  lines.push(sql);
}

function emitComment(text) {
  lines.push(`-- ${text}`);
}

function upsertLocation(row) {
  if (locationBySlug.has(row.slug)) return locationBySlug.get(row.slug);
  const id = nextLoc++;
  locationBySlug.set(row.slug, id);
  emit(
    `INSERT INTO enr_locations (id, slug, kind, name, school_name, city, address, lat, lng, map_x, map_y, geo_query, notes, is_active) VALUES (${id}, ${sqlStr(row.slug)}, ${sqlStr(row.kind)}, ${sqlStr(row.name)}, ${sqlStr(row.school_name)}, ${sqlStr(row.city)}, ${sqlStr(row.address)}, ${sqlNum(row.lat)}, ${sqlNum(row.lng)}, ${sqlNum(row.map_x)}, ${sqlNum(row.map_y)}, ${sqlStr(row.geo_query)}, ${sqlStr(row.notes)}, ${row.is_active ?? 1});`,
  );
  return id;
}

function upsertCoach(name, profileHref = null, sortOrder = 0) {
  const key = name.trim().toLowerCase();
  if (coachByName.has(key)) return coachByName.get(key);
  const id = nextCoach++;
  coachByName.set(key, id);
  emit(
    `INSERT INTO enr_coaches (id, name, profile_href, email, bio, sort_order, is_active) VALUES (${id}, ${sqlStr(name.trim())}, ${sqlStr(profileHref)}, NULL, NULL, ${sortOrder}, 1);`,
  );
  return id;
}

function upsertMedia(url, kind = "flyer", title = null) {
  if (!url) return null;
  if (mediaByUrl.has(url)) return mediaByUrl.get(url);
  const id = nextMedia++;
  mediaByUrl.set(url, id);
  const mime = /\.pdf($|\?)/i.test(url) ? "application/pdf" : null;
  emit(
    `INSERT INTO enr_media (id, kind, title, url, mime_type) VALUES (${id}, ${sqlStr(kind)}, ${sqlStr(title)}, ${sqlStr(url)}, ${sqlStr(mime)});`,
  );
  return id;
}

function insertOffering(row) {
  if (offeringBySlug.has(row.slug)) return offeringBySlug.get(row.slug);
  const id = nextOffering++;
  offeringBySlug.set(row.slug, id);
  emit(
    `INSERT INTO enr_offerings (id, slug, kind, title, status, location_id, section_id, event_type_label, term_label, intro, notice, blurb, schedule_line, when_text, where_text, detail_text, fee_text, fee_cents, room, grades_text, rating_bucket, time_slot_label, camp_type, register_href, source_url, flyer_media_id, cta_label, cta_href, is_current_term, is_upcoming_term, session_label, sort_order) VALUES (${id}, ${sqlStr(row.slug)}, ${sqlStr(row.kind)}, ${sqlStr(row.title)}, ${sqlStr(row.status || "published")}, ${sqlInt(row.location_id)}, ${sqlInt(row.section_id)}, ${sqlStr(row.event_type_label)}, ${sqlStr(row.term_label)}, ${sqlStr(row.intro)}, ${sqlStr(row.notice)}, ${sqlStr(row.blurb)}, ${sqlStr(row.schedule_line)}, ${sqlStr(row.when_text)}, ${sqlStr(row.where_text)}, ${sqlStr(row.detail_text)}, ${sqlStr(row.fee_text)}, ${sqlInt(row.fee_cents)}, ${sqlStr(row.room)}, ${sqlStr(row.grades_text)}, ${sqlStr(row.rating_bucket)}, ${sqlStr(row.time_slot_label)}, ${sqlStr(row.camp_type)}, ${sqlStr(row.register_href)}, ${sqlStr(row.source_url)}, ${sqlInt(row.flyer_media_id)}, ${sqlStr(row.cta_label)}, ${sqlStr(row.cta_href)}, ${row.is_current_term ? 1 : 0}, ${row.is_upcoming_term ? 1 : 0}, ${sqlStr(row.session_label)}, ${row.sort_order || 0});`,
  );
  return id;
}

function linkSkills(offeringId, skillSlugs) {
  skillSlugs.forEach((slug, i) => {
    const skillId = skillBySlug.get(slug);
    if (!skillId) return;
    const id = nextOffSkill++;
    emit(
      `INSERT INTO enr_offering_skill_levels (id, offering_id, skill_level_id, sort_order) VALUES (${id}, ${offeringId}, ${skillId}, ${i});`,
    );
  });
}

function insertSchedule(offeringId, row) {
  const id = nextSched++;
  scheduleByOffering.set(offeringId, id);
  emit(
    `INSERT INTO enr_schedules (id, offering_id, schedule_kind, weekday, date_start, date_end, season_start, season_end, timezone, note, start_time_text, end_time_text, start_minutes, end_minutes, sort_order) VALUES (${id}, ${offeringId}, ${sqlStr(row.schedule_kind)}, ${sqlInt(row.weekday)}, ${sqlStr(row.date_start)}, ${sqlStr(row.date_end)}, ${sqlStr(row.season_start)}, ${sqlStr(row.season_end)}, ${sqlStr(row.timezone || "America/Los_Angeles")}, ${sqlStr(row.note)}, ${sqlStr(row.start_time_text)}, ${sqlStr(row.end_time_text)}, ${sqlInt(row.start_minutes)}, ${sqlInt(row.end_minutes)}, ${row.sort_order || 0});`,
  );
  return id;
}

function insertExceptions(scheduleId, dates) {
  for (const d of dates || []) {
    const id = nextSchedEx++;
    emit(
      `INSERT INTO enr_schedule_exceptions (id, schedule_id, exception_date, reason) VALUES (${id}, ${scheduleId}, ${sqlStr(d)}, NULL);`,
    );
  }
}

function insertExplicitDates(scheduleId, dates) {
  for (const d of dates || []) {
    const id = nextSchedDate++;
    emit(
      `INSERT INTO enr_schedule_dates (id, schedule_id, meet_date) VALUES (${id}, ${scheduleId}, ${sqlStr(d)});`,
    );
  }
}

// =============================================================================
emit("-- =============================================================================");
emit("-- BAC Enrichment seed data (generated from JS modules)");
emit(`-- Generated: ${new Date().toISOString()}`);
emit("-- Do not edit by hand; regenerate with: node server/api/db/generate_enrichment_seed.js");
emit("-- Apply after enrichment_schema.sql");
emit("-- =============================================================================");
emit("PRAGMA foreign_keys = ON;");
emit("BEGIN;");
emit("");
emit("-- Clear enrichment tables (auth tables untouched)");
[
  "enr_calendar_occurrences",
  "enr_page_faqs",
  "enr_page_points",
  "enr_page_paragraphs",
  "enr_pages",
  "enr_club_special_events",
  "enr_club_table_rows",
  "enr_camp_session_slots",
  "enr_camp_sessions",
  "enr_schedule_exceptions",
  "enr_schedule_dates",
  "enr_schedules",
  "enr_offering_coaches",
  "enr_offering_skill_levels",
  "enr_offering_grades",
  "enr_offerings",
  "enr_skill_levels",
  "enr_section_free_events",
  "enr_section_points",
  "enr_sections",
  "enr_media",
  "enr_coaches",
  "enr_locations",
  "enr_settings",
].forEach((t) => emit(`DELETE FROM ${t};`));
emit("");

// Settings
emitComment("Settings");
emit(
  `INSERT INTO enr_settings (key, value, description) VALUES ('external_base', ${sqlStr(externalBase || "https://enrichment.bayareachess.com")}, 'Legacy enrichment host');`,
);
emit(
  `INSERT INTO enr_settings (key, value, description) VALUES ('policies_pdf', ${sqlStr(POLICIES_PDF)}, 'Current policies PDF');`,
);
emit(
  `INSERT INTO enr_settings (key, value, description) VALUES ('team_apply_url', ${sqlStr(TEAM_APPLY)}, 'Tournament team Google Form');`,
);
emit("");

// Skill levels
emitComment("Skill levels");
const skillDefs = [
  {
    slug: "New",
    level_code: "1",
    name: "New",
    detail:
      "Absolute Beginners: For BRAND NEW players only; still learning the pieces and unable to checkmate",
    uscf_low: 0,
    uscf_high: 0,
    chess_kid_low: 0,
    chess_kid_high: 0,
    sort_order: 1,
  },
  {
    slug: "Beg",
    level_code: "2",
    name: "Beginner",
    detail:
      "The student already knows the basic rules of chess and can complete a game without assistance",
    uscf_low: 0,
    uscf_high: 399,
    chess_kid_low: 400,
    chess_kid_high: 999,
    sort_order: 2,
  },
  {
    slug: "Int",
    level_code: "3",
    name: "Intermediate",
    detail:
      "Student has had between 2-5 semesters of Chess, some tournament experience (online or live) and is ready for harder concepts",
    uscf_low: 400,
    uscf_high: 850,
    chess_kid_low: 1000,
    chess_kid_high: 1299,
    sort_order: 3,
  },
  {
    slug: "Adv I",
    level_code: "4",
    name: "Advanced I",
    detail:
      "Student is at Tournament Level, is highly enthused about chess and can compete in the ranges mentioned above",
    uscf_low: 850,
    uscf_high: 1250,
    chess_kid_low: 1300,
    chess_kid_high: 1599,
    sort_order: 4,
  },
  {
    slug: "Adv II",
    level_code: "5",
    name: "Advanced II",
    // Only four detail strings were provided for five levels; Adv II uses a parallel tournament-level note.
    detail:
      "Student is at a high Tournament Level (Advanced II) and can compete in the ranges mentioned above; ask about teams for higher",
    uscf_low: 1250,
    uscf_high: 1500,
    chess_kid_low: 1600,
    chess_kid_high: 2000,
    sort_order: 5,
  },
];
for (const s of skillDefs) {
  const id = nextSkill++;
  skillBySlug.set(s.slug, id);
  emit(
    `INSERT INTO enr_skill_levels (id, slug, level_code, name, detail, uscf_low, uscf_high, chess_kid_low, chess_kid_high, audience, sort_order, is_active) VALUES (${id}, ${sqlStr(s.slug)}, ${sqlStr(s.level_code)}, ${sqlStr(s.name)}, ${sqlStr(s.detail)}, ${s.uscf_low}, ${s.uscf_high}, ${s.chess_kid_low}, ${s.chess_kid_high}, 'general', ${s.sort_order}, 1);`,
  );
}
emit("");

// Online location
const onlineLocId = upsertLocation({
  slug: "online",
  kind: "online",
  name: "Online",
  school_name: "Zoom & ChessKid",
  city: null,
  address: null,
  lat: null,
  lng: null,
});

// Sections
emitComment("Section shells");
const sectionDefs = [
  { key: "classes", src: data.classes, sort: 1 },
  { key: "camps", src: data.camps, sort: 2 },
  { key: "afterschool", src: data.afterschool, sort: 3 },
  { key: "clubs", src: data.clubs, sort: 4 },
  { key: "teams", src: data.teams, sort: 5 },
  { key: "rising-star", src: data.risingStar, sort: 6 },
];
for (const def of sectionDefs) {
  const s = def.src;
  const id = nextSection++;
  sectionByKey.set(def.key, id);
  const lunch = s.lunchtime || {};
  const hl = s.highlight || {};
  emit(
    `INSERT INTO enr_sections (id, section_key, kicker, title, intro, notice, cta_label, cta_href, schools_heading, schools_intro, lunchtime_title, lunchtime_body, lunchtime_href, highlight_when, highlight_where, highlight_cost, highlight_detail, sort_order, is_published) VALUES (${id}, ${sqlStr(def.key)}, ${sqlStr(s.kicker)}, ${sqlStr(s.title)}, ${sqlStr(s.intro)}, ${sqlStr(s.notice)}, ${sqlStr(s.ctaLabel)}, ${sqlStr(s.ctaHref)}, ${sqlStr(s.schoolsHeading)}, ${sqlStr(s.schoolsIntro)}, ${sqlStr(lunch.title)}, ${sqlStr(lunch.body)}, ${sqlStr(lunch.href)}, ${sqlStr(hl.when)}, ${sqlStr(hl.where)}, ${sqlStr(hl.cost)}, ${sqlStr(hl.detail)}, ${def.sort}, 1);`,
  );
  (s.points || []).forEach((body, i) => {
    const pid = nextSectionPoint++;
    emit(
      `INSERT INTO enr_section_points (id, section_id, body, sort_order) VALUES (${pid}, ${id}, ${sqlStr(body)}, ${i});`,
    );
  });
  (s.freeEvents || []).forEach((body, i) => {
    const fid = nextFreeEvent++;
    emit(
      `INSERT INTO enr_section_free_events (id, section_id, body, sort_order) VALUES (${fid}, ${id}, ${sqlStr(body)}, ${i});`,
    );
  });
}
emit("");

// Afterschool campuses + programs
emitComment("Afterschool campuses & programs");
for (const campus of schoolMap.campuses || []) {
  const locId = upsertLocation({
    slug: campus.id,
    kind: "school_campus",
    name: campus.name,
    school_name: campus.school,
    city: campus.city,
    address: campus.address,
    lat: campus.lat,
    lng: campus.lng,
  });
  for (const program of campus.programs || []) {
    const flyerId = upsertMedia(program.flyerHref, "flyer", `${program.slug} flyer`);
    const start = parseLooseDate(program.startDate, 2026);
    const end = parseLooseDate(program.endDate, 2026);
    const weekdayName = (program.days && program.days[0]) || null;
    const weekday = weekdayName ? DAY_INDEX[weekdayName.toLowerCase()] : null;
    const offeringId = insertOffering({
      slug: program.slug || program.id,
      kind: "afterschool",
      title: program.title,
      location_id: locId,
      section_id: sectionByKey.get("afterschool"),
      event_type_label: program.eventType || "Afterschool",
      term_label: program.term,
      blurb: program.blurb,
      schedule_line: program.scheduleLine,
      fee_text: program.fee,
      fee_cents: feeCents(program.fee),
      room: program.room,
      grades_text: (program.grades || []).join(", "),
      register_href: program.registerHref,
      source_url: program.sourceUrl,
      flyer_media_id: flyerId,
      cta_label: "Register",
      cta_href: "/login",
      rating_bucket: "All levels",
    });
    (program.grades || []).forEach((g, i) => {
      const gid = nextGrade++;
      emit(
        `INSERT INTO enr_offering_grades (id, offering_id, grade_label, sort_order) VALUES (${gid}, ${offeringId}, ${sqlStr(g)}, ${i});`,
      );
    });
    (program.coaches || []).forEach((name, i) => {
      const coachId = upsertCoach(name, null, i);
      const ocid = nextOffCoach++;
      const role = i === 0 ? "lead" : "coach";
      emit(
        `INSERT INTO enr_offering_coaches (id, offering_id, coach_id, role, sort_order) VALUES (${ocid}, ${offeringId}, ${coachId}, ${sqlStr(role)}, ${i});`,
      );
    });
    const timeFields = {
      start_time_text: program.startTime,
      end_time_text: program.endTime,
      start_minutes: parseTimeToMinutes(program.startTime),
      end_minutes: parseTimeToMinutes(program.endTime),
    };
    if (weekday != null && start && end) {
      const schedId = insertSchedule(offeringId, {
        schedule_kind: "weekly",
        weekday,
        date_start: toDateKey(start),
        date_end: toDateKey(end),
        note: program.scheduleNote,
        ...timeFields,
      });
      const exceptions = (program.noClassDates || [])
        .map((d) => parseLooseDate(d, start.getFullYear()))
        .filter(Boolean)
        .map(toDateKey);
      insertExceptions(schedId, exceptions);
    } else if (program.startTime || program.endTime) {
      insertSchedule(offeringId, {
        schedule_kind: "weekly",
        weekday,
        note: program.scheduleNote,
        ...timeFields,
      });
    }
  }
}
emit("");

// Camps
emitComment("Camp venues, sessions, slots");
for (const loc of data.camps.locations || []) {
  const locId = upsertLocation({
    slug: `camp-${loc.id}`,
    kind: "camp_venue",
    name: loc.name,
    school_name: loc.venue,
    city: loc.name,
    address: loc.address,
    lat: loc.lat,
    lng: loc.lng,
    map_x: loc.map?.x,
    map_y: loc.map?.y,
  });
  (loc.sessions || []).forEach((session, si) => {
    const dates = parseCampWhen(session.when);
    const sessionId = nextCampSession++;
    const campType = session.type || "Chess";
    emit(
      `INSERT INTO enr_camp_sessions (id, location_id, when_label, date_start, date_end, session_type, sort_order) VALUES (${sessionId}, ${locId}, ${sqlStr(session.when)}, ${sqlStr(dates.date_start)}, ${sqlStr(dates.date_end)}, ${sqlStr(campType)}, ${si});`,
    );
    (session.slots || []).forEach((slot, oi) => {
      const campSlug = slot.href.replace(/^\/enrichment\//, "");
      const [startLabel, endLabel] = String(slot.label).split(/[–—-]/).map((s) => s.trim());
      const mirrored = mirroredPages[campSlug] || {};
      const offeringId = insertOffering({
        slug: campSlug,
        kind: "camp",
        title: mirrored.title || `${loc.name} ${campType} camp · ${slot.label}`,
        location_id: locId,
        section_id: sectionByKey.get("camps"),
        event_type_label: campType,
        when_text: session.when,
        where_text: `${loc.venue}, ${loc.address}`,
        fee_text: mirrored.highlight?.cost || null,
        fee_cents: feeCents(mirrored.highlight?.cost),
        time_slot_label: slot.label,
        camp_type: campType,
        register_href: mirrored.ctaHref?.includes("enrichment.bayareachess.com")
          ? mirrored.sourceUrl
          : mirrored.sourceUrl || null,
        source_url: mirrored.sourceUrl || null,
        blurb: (mirrored.paragraphs || []).join("\n\n") || null,
        intro: mirrored.intro || null,
        cta_label: "Register",
        cta_href: "/login",
        sort_order: oi,
      });
      const slotId = nextCampSlot++;
      emit(
        `INSERT INTO enr_camp_session_slots (id, camp_session_id, offering_id, sort_order) VALUES (${slotId}, ${sessionId}, ${offeringId}, ${oi});`,
      );
      const timeFields = {
        start_time_text: startLabel,
        end_time_text: endLabel,
        start_minutes: parseTimeToMinutes(startLabel),
        end_minutes: parseTimeToMinutes(endLabel),
      };
      if (dates.date_start && dates.date_end) {
        insertSchedule(offeringId, {
          schedule_kind: "date_span",
          date_start: dates.date_start,
          date_end: dates.date_end,
          ...timeFields,
        });
      } else if (startLabel || endLabel) {
        insertSchedule(offeringId, {
          schedule_kind: "date_span",
          ...timeFields,
        });
      }
    });
  });
}
emit("");

// Online classes
emitComment("Online class offerings");
function seedOnlineSession(session, flags, sortBase) {
  const eventSlug = session.href.replace(/^\/enrichment\//, "");
  const parsed = parseOnlineLabel(session.label);
  const mirrored = mirroredPages[eventSlug] || {};
  const offeringId = insertOffering({
    slug: eventSlug,
    kind: "online",
    title: mirrored.title || session.label,
    location_id: onlineLocId,
    section_id: sectionByKey.get("classes"),
    event_type_label: "ONLINE",
    session_label: session.label,
    when_text: session.label,
    where_text: "ONLINE",
    fee_text: mirrored.highlight?.cost || null,
    fee_cents: feeCents(mirrored.highlight?.cost),
    register_href: mirrored.sourceUrl || null,
    source_url: mirrored.sourceUrl || null,
    blurb: (mirrored.paragraphs || []).join("\n\n") || null,
    intro: mirrored.intro || null,
    cta_label: "Register",
    cta_href: "/login",
    is_current_term: flags.current ? 1 : 0,
    is_upcoming_term: flags.upcoming ? 1 : 0,
    sort_order: sortBase,
  });
  linkSkills(offeringId, onlineSkillsFromLabel(session.label));
  if (parsed.weekday != null && parsed.date_start && parsed.date_end) {
    insertSchedule(offeringId, {
      start_time_text: parsed.start_time_text,
      end_time_text: parsed.end_time_text,
      start_minutes: parsed.start_minutes,
      end_minutes: parsed.end_minutes,
      schedule_kind: "weekly",
      weekday: parsed.weekday,
      date_start: parsed.date_start,
      date_end: parsed.date_end,
    });
  }
  // Coaches from mirrored fields
  (mirrored.fields || []).forEach((f) => {
    if (!/coach/i.test(f.label) || !f.value) return;
    const role = /lead/i.test(f.label) ? "lead" : /second/i.test(f.label) ? "second" : /third/i.test(f.label) ? "third" : "coach";
    const coachId = upsertCoach(f.value);
    const ocid = nextOffCoach++;
    emit(
      `INSERT INTO enr_offering_coaches (id, offering_id, coach_id, role, sort_order) VALUES (${ocid}, ${offeringId}, ${coachId}, ${sqlStr(role)}, 0);`,
    );
  });
}
(data.classes.currentSessions || []).forEach((s, i) => seedOnlineSession(s, { current: true }, i));
(data.classes.upcomingSessions || []).forEach((s, i) => seedOnlineSession(s, { upcoming: true }, 100 + i));
emit("");

// Clubs
emitComment("Club venues, offerings, table rows");
const clubPageByLocation = {
  Fremont: "club-fremont",
  "San Jose": "club-san-jose",
  "Palo Alto": null, // disambiguate by day
  "Los Gatos (NEW)": "club-los-gatos",
  "Los Gatos": "club-los-gatos",
  Cupertino: "club-cupertino",
  "Santa Clara Int/Adv": "club-santa-clara",
  "Santa Clara": "club-santa-clara",
};

const clubCoords = {
  Fremont: { lat: 37.5485, lng: -121.9886, address: "Fremont, CA" },
  "San Jose": { lat: 37.3961, lng: -121.8901, address: "San Jose, CA" },
  "Palo Alto": { lat: 37.4195, lng: -122.1123, address: "UUCPA, Palo Alto, CA" },
  "Los Gatos (NEW)": { lat: 37.2358, lng: -121.9624, address: "Los Gatos, CA" },
  Cupertino: { lat: 37.323, lng: -122.0322, address: "Cupertino, CA" },
  "Santa Clara Int/Adv": { lat: 37.3541, lng: -121.9552, address: "2495 Cabrillo Ave, Santa Clara, CA" },
};

(data.clubs.table?.rows || []).forEach((row, ri) => {
  const [dayText, locationText, timeText, levelsText, feeText, offText] = row;
  let detailSlug = clubPageByLocation[locationText];
  if (locationText === "Palo Alto") {
    detailSlug = /thursday/i.test(dayText) ? "club-palo-alto-thu" : "club-palo-alto-sat";
  }
  const locSlug = `club-${slugify(locationText)}-${slugify(dayText)}`;
  const coords = clubCoords[locationText] || clubCoords[locationText.replace(/ \(NEW\)/, "")] || {};
  const locId = upsertLocation({
    slug: locSlug,
    kind: "club_venue",
    name: locationText.replace(/ \(NEW\)/, ""),
    city: locationText.replace(/ \(NEW\)| Int\/Adv/g, ""),
    address: coords.address || null,
    lat: coords.lat || null,
    lng: coords.lng || null,
  });
  const offeringSlug = detailSlug || `club-row-${ri + 1}`;
  const { skillSlugs } = parseClubLevels(levelsText);
  const levelsSlugText = skillSlugs.join("/");
  const [startT, endT] = String(timeText).split(/[–—/-]/).map((s) => s.trim());
  const weekday = DAY_INDEX[dayText.toLowerCase()];
  const offeringId = insertOffering({
    slug: offeringSlug,
    kind: "club",
    title: `${locationText} ${dayText} club`,
    location_id: locId,
    section_id: sectionByKey.get("clubs"),
    event_type_label: "Club",
    schedule_line: `${dayText} ${timeText}`,
    when_text: `${dayText} · ${timeText}`,
    where_text: locationText,
    fee_text: feeText,
    fee_cents: feeCents(feeText),
    rating_bucket: /uscf|500/i.test(levelsText) ? "Rated (USCF)" : "Intermediate",
    cta_label: "Details",
    cta_href: detailSlug ? `/enrichment/${detailSlug}` : "/enrichment/clubs",
    sort_order: ri,
  });
  linkSkills(offeringId, skillSlugs);
  const schedId = insertSchedule(offeringId, {
    schedule_kind: "weekly",
    weekday,
    date_start: "2026-09-01",
    date_end: "2026-12-31",
    season_start: "2026-09-01",
    season_end: "2026-12-31",
    note: offText,
    start_time_text: startT,
    end_time_text: endT?.split("/")?.[0] || endT,
    start_minutes: parseTimeToMinutes(startT),
    end_minutes: parseTimeToMinutes(endT),
  });
  insertExceptions(schedId, parseOffDates(offText, 2026));
  const rowId = nextClubRow++;
  emit(
    `INSERT INTO enr_club_table_rows (id, offering_id, day_text, location_text, time_text, levels_text, fee_text, off_dates_text, detail_page_slug, sort_order) VALUES (${rowId}, ${offeringId}, ${sqlStr(dayText)}, ${sqlStr(locationText)}, ${sqlStr(timeText)}, ${sqlStr(levelsSlugText)}, ${sqlStr(feeText)}, ${sqlStr(offText)}, ${sqlStr(detailSlug)}, ${ri});`,
  );
});

// Club special (simul)
const se = data.clubs.specialEvent;
if (se) {
  const simulLoc = upsertLocation({
    slug: "santa-clara-cabrillo",
    kind: "club_venue",
    name: "Santa Clara Monday Night Club",
    city: "Santa Clara",
    address: "2495 Cabrillo Ave, Santa Clara, CA",
    lat: 37.3541,
    lng: -121.9552,
  });
  const simulOfferingId = insertOffering({
    slug: "special/simul-andrew-hong-2026-10-12",
    kind: "special",
    title: se.title,
    location_id: simulLoc,
    section_id: sectionByKey.get("clubs"),
    when_text: se.when,
    where_text: se.where,
    detail_text: se.detail,
    fee_text: se.cost,
    fee_cents: feeCents(se.cost),
    cta_label: "Details",
    cta_href: se.href,
  });
  const simulDate = parseLooseDate(se.when, 2026);
  if (simulDate) {
    const sid = insertSchedule(simulOfferingId, {
      schedule_kind: "single",
      date_start: toDateKey(simulDate),
      date_end: toDateKey(simulDate),
    });
    insertExplicitDates(sid, [toDateKey(simulDate)]);
  }
  const specialId = nextClubSpecial++;
  emit(
    `INSERT INTO enr_club_special_events (id, offering_id, title, when_text, where_text, detail, cost_text, href, is_active, sort_order) VALUES (${specialId}, ${simulOfferingId}, ${sqlStr(se.title)}, ${sqlStr(se.when)}, ${sqlStr(se.where)}, ${sqlStr(se.detail)}, ${sqlStr(se.cost)}, ${sqlStr(se.href)}, 1, 0);`,
  );
}
emit("");

// Team
emitComment("Tournament team offering");
{
  const teamLoc = upsertLocation({
    slug: "palo-alto-uucpa",
    kind: "office",
    name: "UUCPA",
    city: "Palo Alto",
    address: "505 E Charleston Rd, Palo Alto, CA 94306",
    lat: 37.4195304,
    lng: -122.1122848,
  });
  const meetingPoint = (data.teams.points || []).find((p) => /meeting dates/i.test(p)) || "";
  const meetDates = [...meetingPoint.matchAll(/(\d{1,2})\/(\d{1,2})/g)].map(
    (m) => `2026-${pad(Number(m[1]))}-${pad(Number(m[2]))}`,
  );
  const teamOfferingId = insertOffering({
    slug: "team/fall-2026",
    kind: "team",
    title: data.teams.title,
    location_id: teamLoc,
    section_id: sectionByKey.get("teams"),
    when_text: data.teams.highlight?.when,
    where_text: data.teams.highlight?.where,
    detail_text: data.teams.highlight?.cost,
    blurb: data.teams.body,
    intro: data.teams.intro,
    cta_label: data.teams.ctaLabel,
    cta_href: data.teams.ctaHref,
    rating_bucket: "Rated (USCF)",
  });
  const sid = insertSchedule(teamOfferingId, {
    schedule_kind: "explicit",
    date_start: meetDates[0] || null,
    date_end: meetDates[meetDates.length - 1] || null,
    start_time_text: "12:00 PM",
    end_time_text: "2:00 PM",
    start_minutes: 12 * 60,
    end_minutes: 14 * 60,
  });
  insertExplicitDates(sid, meetDates);
}
emit("");

// Rising Star
emitComment("Rising Star offering");
{
  const rsLoc =
    locationBySlug.get("palo-alto-uucpa") ||
    upsertLocation({
      slug: "palo-alto-uucpa",
      kind: "office",
      name: "UUCPA",
      city: "Palo Alto",
      address: "505 East Charleston Road, Palo Alto, CA 94306",
      lat: 37.4195304,
      lng: -122.1122848,
    });
  const rsDate = parseLooseDate(data.risingStar.highlight?.when, 2026);
  const rsOfferingId = insertOffering({
    slug: "rising-star/2026-10-03",
    kind: "rising_star",
    title: data.risingStar.title,
    location_id: rsLoc,
    section_id: sectionByKey.get("rising-star"),
    when_text: data.risingStar.highlight?.when,
    where_text: data.risingStar.highlight?.where,
    fee_text: data.risingStar.highlight?.cost,
    fee_cents: feeCents(data.risingStar.highlight?.cost),
    intro: data.risingStar.intro,
    cta_label: data.risingStar.ctaLabel,
    cta_href: data.risingStar.ctaHref,
    rating_bucket: "Unrated / New",
  });
  if (rsDate) {
    const sid = insertSchedule(rsOfferingId, {
      schedule_kind: "single",
      date_start: toDateKey(rsDate),
      date_end: toDateKey(rsDate),
      start_time_text: "4:45 PM",
      end_time_text: "6:15 PM",
      start_minutes: 16 * 60 + 45,
      end_minutes: 18 * 60 + 15,
    });
    insertExplicitDates(sid, [toDateKey(rsDate)]);
  }
}
emit("");

// Pages: mirrored first (wins), then info pages for missing slugs
emitComment("Content pages (mirrored + info)");
const pageSlugsDone = new Set();

function escapeHtmlSeed(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function plainToHtmlSeed(text) {
  const raw = String(text || "").trim();
  if (!raw) return "";
  if (/<[a-z][\s\S]*>/i.test(raw)) return raw;
  return `<p>${escapeHtmlSeed(raw).replace(/\n/g, "<br>")}</p>`;
}

function buildPageBodyHtml(page) {
  const parts = [];
  (page.paragraphs || []).forEach((body) => {
    const block = plainToHtmlSeed(body);
    if (block) parts.push(block);
  });
  const fields = page.fields || [];
  if (fields.length) {
    const rows = fields
      .map((f) => {
        const value = f.href
          ? `<a href="${escapeHtmlSeed(f.href)}">${escapeHtmlSeed(f.value)}</a>`
          : escapeHtmlSeed(f.value);
        return `<tr><th>${escapeHtmlSeed(f.label)}</th><td>${value}</td></tr>`;
      })
      .join("");
    parts.push(`<table class="enr-body-facts"><tbody>${rows}</tbody></table>`);
  }
  const links = page.links || [];
  if (links.length) {
    const items = links
      .map((l) => `<li><a href="${escapeHtmlSeed(l.href)}">${escapeHtmlSeed(l.label)}</a></li>`)
      .join("");
    parts.push(`<ul class="enr-body-links">${items}</ul>`);
  }
  return parts.join("\n").trim();
}

function seedPage(slug, page, pageKind) {
  if (!page || pageSlugsDone.has(slug)) return;
  pageSlugsDone.add(slug);
  const offeringId =
    offeringBySlug.get(slug) ||
    offeringBySlug.get(slug.replace(/^\/?enrichment\//, "")) ||
    null;
  const pageId = nextPage++;
  const hl = page.highlight || {};
  emit(
    `INSERT INTO enr_pages (id, slug, page_kind, offering_id, source_url, kicker, title, intro, notice, highlight_when, highlight_where, highlight_cost, highlight_detail, cta_label, cta_href, is_published, sort_order) VALUES (${pageId}, ${sqlStr(slug)}, ${sqlStr(pageKind)}, ${sqlInt(offeringId)}, ${sqlStr(page.sourceUrl)}, ${sqlStr(page.kicker)}, ${sqlStr(page.title)}, ${sqlStr(page.intro)}, ${sqlStr(page.notice)}, ${sqlStr(hl.when)}, ${sqlStr(hl.where)}, ${sqlStr(hl.cost)}, ${sqlStr(hl.detail)}, ${sqlStr(page.ctaLabel)}, ${sqlStr(page.ctaHref)}, 1, 0);`,
  );
  const bodyHtml = buildPageBodyHtml(page);
  if (bodyHtml) {
    const id = nextPagePara++;
    emit(
      `INSERT INTO enr_page_paragraphs (id, page_id, body, sort_order) VALUES (${id}, ${pageId}, ${sqlStr(bodyHtml)}, 0);`,
    );
  }
  (page.points || []).forEach((body, i) => {
    const id = nextPagePoint++;
    emit(
      `INSERT INTO enr_page_points (id, page_id, body, sort_order) VALUES (${id}, ${pageId}, ${sqlStr(body)}, ${i});`,
    );
  });
  (page.faqs || []).forEach((f, i) => {
    const id = nextPageFaq++;
    emit(
      `INSERT INTO enr_page_faqs (id, page_id, question, answer, sort_order) VALUES (${id}, ${pageId}, ${sqlStr(f.q)}, ${sqlStr(f.a)}, ${i});`,
    );
  });
  // Coaches directory people
  (page.people || []).forEach((p, i) => {
    upsertCoach(p.name, p.href, i);
  });
}

for (const [slug, page] of Object.entries(mirroredPages)) {
  const kind = slug.startsWith("camp/") || slug.startsWith("event/") || !slug.includes("/")
    ? "program"
    : "program";
  seedPage(slug, page, kind);
}
for (const [slug, page] of Object.entries(infoPages)) {
  const kind = slug === "coaches" ? "directory" : "info";
  seedPage(slug, page, kind);
}
emit("");

// Calendar occurrences from existing builder
emitComment("Materialized calendar occurrences");
const calendar = buildEnrichmentCalendar();
let calLinked = 0;
let calSkipped = 0;

function resolveOfferingIdForEvent(event) {
  if (event.href) {
    const slug = event.href.replace(/^\/enrichment\//, "").replace(/^\//, "");
    if (offeringBySlug.has(slug)) return offeringBySlug.get(slug);
    if (offeringBySlug.has(`camp/${slug}`)) return offeringBySlug.get(`camp/${slug}`);
    if (offeringBySlug.has(`event/${slug}`)) return offeringBySlug.get(`event/${slug}`);
  }
  // school ids: school-ProgramSlug-YYYY-MM-DD
  const schoolMatch = String(event.id || "").match(/^school-(.+)-(\d{4}-\d{2}-\d{2})$/);
  if (schoolMatch && offeringBySlug.has(schoolMatch[1])) return offeringBySlug.get(schoolMatch[1]);

  if (event.category === "Team" && offeringBySlug.has("team/fall-2026")) {
    return offeringBySlug.get("team/fall-2026");
  }
  if (event.category === "Rising Star" && offeringBySlug.has("rising-star/2026-10-03")) {
    return offeringBySlug.get("rising-star/2026-10-03");
  }
  if (event.category === "Special" || /simul/i.test(event.title)) {
    return offeringBySlug.get("special/simul-andrew-hong-2026-10-12");
  }
  if (event.category === "Club") {
    // Best-effort: match club offering by location substring
    for (const [slug, id] of offeringBySlug.entries()) {
      if (!slug.startsWith("club-")) continue;
      if (event.location && slug.includes(slugify(event.location).slice(0, 6))) {
        // weak match — skip, use title below
      }
    }
    for (const [slug, id] of offeringBySlug.entries()) {
      if (!slug.startsWith("club")) continue;
      const offTitle = slug;
      if (event.title && event.location && slug.includes(slugify(event.location).split("-")[0])) {
        return id;
      }
    }
  }
  return null;
}

// Better club matching: build map from club table location+day
const clubOfferingByKey = new Map();
(data.clubs.table?.rows || []).forEach((row, ri) => {
  const [dayText, locationText] = row;
  let detailSlug = clubPageByLocation[locationText];
  if (locationText === "Palo Alto") {
    detailSlug = /thursday/i.test(dayText) ? "club-palo-alto-thu" : "club-palo-alto-sat";
  }
  const key = `${dayText.toLowerCase()}|${locationText.replace(/ \(NEW\)/, "").toLowerCase()}`;
  const oid = offeringBySlug.get(detailSlug || `club-row-${ri + 1}`);
  if (oid) clubOfferingByKey.set(key, oid);
});

for (const event of calendar.events) {
  let offeringId = resolveOfferingIdForEvent(event);
  if (!offeringId && event.category === "Club") {
    // enrichmentCalendar club titles often include location name
    for (const [key, oid] of clubOfferingByKey.entries()) {
      const [day, loc] = key.split("|");
      if (
        event.title?.toLowerCase().includes(loc) ||
        event.location?.toLowerCase().includes(loc)
      ) {
        offeringId = oid;
        break;
      }
    }
  }
  if (!offeringId) {
    calSkipped++;
    continue;
  }
  const id = nextCal++;
  calLinked++;
  emit(
    `INSERT INTO enr_calendar_occurrences (id, offering_id, occur_date, title, category, location_label, time_label, start_minutes, time_of_day, href) VALUES (${id}, ${offeringId}, ${sqlStr(event.date)}, ${sqlStr(event.title)}, ${sqlStr(event.category)}, ${sqlStr(event.location)}, ${sqlStr(event.timeLabel)}, ${sqlInt(event.startMinutes)}, ${sqlStr(event.timeOfDay)}, ${sqlStr(event.href)});`,
  );
}
emit("");
emit(`-- Calendar: linked ${calLinked}, skipped ${calSkipped} of ${calendar.events.length}`);
emit("COMMIT;");
emit("");
emit(`-- Counts: locations=${locationBySlug.size} coaches=${coachByName.size} media=${mediaByUrl.size} sections=${sectionByKey.size} skills=${skillBySlug.size} offerings=${offeringBySlug.size} pages=${pageSlugsDone.size} calendar=${calLinked}`);

fs.writeFileSync(OUT, lines.join("\n") + "\n", "utf8");
console.log(`Wrote ${OUT}`);
console.log(
  JSON.stringify(
    {
      locations: locationBySlug.size,
      coaches: coachByName.size,
      media: mediaByUrl.size,
      sections: sectionByKey.size,
      skills: skillBySlug.size,
      offerings: offeringBySlug.size,
      pages: pageSlugsDone.size,
      calendarLinked: calLinked,
      calendarSkipped: calSkipped,
      calendarTotal: calendar.events.length,
      lines: lines.length,
    },
    null,
    2,
  ),
);
