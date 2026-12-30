/**
 * Loads enrichment section/program/calendar content from SQLite.
 * Home CMS (hero, stats, pillars, featured, resources, faq, contact) and
 * section FAQs/links stay in enrichmentData.js and are merged here.
 */
const { getDb } = require("../db/pg");
const staticHome = require("../data/enrichmentData");
const { resolveSchoolImageUrl } = require("./localS3");
const { resolveAssetUrl, isValidCoverKey, isValidCoachPhotoKey } = require("./assetStorage");
const { uniqueCoachSlug } = require("./coachSlug");
const { parseEarlyBird, earlyBirdState, earlyBirdFeeText } = require("./earlyBird");

const SECTION_JS_KEY = {
  classes: "classes",
  camps: "camps",
  afterschool: "afterschool",
  clubs: "clubs",
  teams: "teams",
  "rising-star": "risingStar",
};

async function rows(sql, params = []) {
  return await getDb().rows(sql, params);
}

async function row(sql, params = []) {
  return await getDb().row(sql, params);
}

function sectionOverlay(sectionKey) {
  const jsKey = SECTION_JS_KEY[sectionKey];
  return (jsKey && staticHome[jsKey]) || {};
}

async function loadSectionShell(sectionKey) {
  const s = await row(
    `SELECT * FROM enr_sections WHERE section_key = ? AND is_published = TRUE`,
    [sectionKey],
  );
  if (!s) return null;

  const overlay = sectionOverlay(sectionKey);
  const points = (await rows(
    `SELECT body FROM enr_section_points WHERE section_id = ? ORDER BY sort_order, id`,
    [s.id],
  )).map((p) => p.body);

  const freeEvents = (await rows(
    `SELECT body FROM enr_section_free_events WHERE section_id = ? ORDER BY sort_order, id`,
    [s.id],
  )).map((p) => p.body);

  return {
    id: s.section_key === "rising-star" ? "rising-star" : s.section_key,
    kicker: s.kicker || "",
    title: s.title,
    intro: s.intro || "",
    notice: s.notice || undefined,
    points,
    freeEvents: freeEvents.length ? freeEvents : undefined,
    ctaLabel: s.cta_label || overlay.ctaLabel || "",
    ctaHref: s.cta_href || overlay.ctaHref || "",
    faqs: overlay.faqs || [],
    links: overlay.links || [],
    schoolsHeading: s.schools_heading || undefined,
    schoolsIntro: s.schools_intro || undefined,
    lunchtime:
      s.lunchtime_title || s.lunchtime_body || s.lunchtime_href
        ? {
            title: s.lunchtime_title,
            body: s.lunchtime_body,
            href: s.lunchtime_href,
          }
        : overlay.lunchtime,
    highlight:
      s.highlight_when || s.highlight_where || s.highlight_cost
        ? {
            when: s.highlight_when,
            where: s.highlight_where,
            cost: s.highlight_cost,
            detail: s.highlight_detail || undefined,
          }
        : overlay.highlight,
    _sectionId: s.id,
  };
}

async function loadSkillLevels() {
  return await rows(
    `SELECT level_code AS level, name, detail, slug,
            uscf_low, uscf_high, chess_kid_low, chess_kid_high
     FROM enr_skill_levels
     WHERE is_active = TRUE
     ORDER BY sort_order, id`,
  );
}

/** Map offering_id → "New/Beg/Int" from enr_skill_levels.slug via offering_skill_levels. */
async function loadOfferingLevelsByOfferingIds(offeringIds) {
  const map = new Map();
  if (!offeringIds.length) return map;
  const placeholders = offeringIds.map(() => "?").join(",");
  (await rows(
    `SELECT osl.offering_id AS offeringId, s.slug AS slug
     FROM enr_offering_skill_levels osl
     JOIN enr_skill_levels s ON s.id = osl.skill_level_id
     WHERE osl.offering_id IN (${placeholders})
     ORDER BY osl.offering_id, osl.sort_order, s.sort_order, s.id`,
    offeringIds,
  )).forEach((r) => {
    if (!map.has(r.offeringId)) map.set(r.offeringId, []);
    map.get(r.offeringId).push(r.slug);
  });
  for (const [id, slugs] of map) map.set(id, slugs.join("/"));
  return map;
}

async function loadOnlineSessions() {
  const offerings = await rows(
    `SELECT slug, session_label, is_current_term, is_upcoming_term, sort_order
     FROM enr_offerings
     WHERE kind = 'online' AND status = 'published'
     ORDER BY sort_order, id`,
  );
  const toSession = (o) => ({
    label: o.session_label || o.slug,
    href: `/enrichment/${o.slug}`,
  });
  return {
    currentSessions: offerings.filter((o) => o.is_current_term).map(toSession),
    upcomingSessions: offerings.filter((o) => o.is_upcoming_term).map(toSession),
  };
}

/** Group `list` by `keyFn`, keeping the (already ordered) input order inside each group. */
function groupBy(list, keyFn) {
  const map = new Map();
  for (const item of list) {
    const key = keyFn(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return map;
}

// Each public section is assembled from a handful of set-based queries (`= ANY(?)`) rather than
// one query per row, so the number of database round trips does not grow with the data.
async function loadCampsLocations() {
  const venues = await rows(
    `SELECT id, slug, name, school_name AS venue, address, lat, lng, map_x, map_y
     FROM enr_locations
     WHERE kind = 'camp_venue' AND is_active = TRUE
     ORDER BY id`,
  );
  if (!venues.length) return [];

  const sessions = await rows(
    `SELECT id, location_id, when_label, session_type, date_start, date_end, sort_order
     FROM enr_camp_sessions
     WHERE location_id = ANY(?)
     ORDER BY sort_order, id`,
    [venues.map((v) => v.id)],
  );
  const slots = sessions.length
    ? await rows(
        `SELECT slot.camp_session_id, o.slug, o.time_slot_label
         FROM enr_camp_session_slots slot
         JOIN enr_offerings o ON o.id = slot.offering_id
         WHERE slot.camp_session_id = ANY(?)
         ORDER BY slot.sort_order, slot.id`,
        [sessions.map((x) => x.id)],
      )
    : [];

  const sessionsByVenue = groupBy(sessions, (x) => x.location_id);
  const slotsBySession = groupBy(slots, (x) => x.camp_session_id);

  return venues.map((loc) => {
    const sessionObjs = (sessionsByVenue.get(loc.id) || []).map((sess) => {
      const obj = {
        when: sess.when_label,
        slots: (slotsBySession.get(sess.id) || []).map((slot) => ({
          label: slot.time_slot_label,
          href: `/enrichment/${slot.slug}`,
        })),
      };
      if (sess.session_type) obj.type = sess.session_type;
      return obj;
    });

    // Preserve original id without camp- prefix for map UI
    const id = String(loc.slug || "").replace(/^camp-/, "");
    return {
      id,
      name: loc.name,
      venue: loc.venue,
      address: loc.address,
      lat: loc.lat,
      lng: loc.lng,
      map: loc.map_x != null && loc.map_y != null ? { x: loc.map_x, y: loc.map_y } : undefined,
      sessions: sessionObjs,
    };
  });
}

async function loadSchoolsMap() {
  const campuses = await rows(
    `SELECT id, slug, name, school_name AS school, city, address, lat, lng,
            kind, geo_query AS geoQuery, is_active AS isActive
     FROM enr_locations
     WHERE kind = 'school_campus' AND is_active = TRUE
     ORDER BY name`,
  );

  const offerings = campuses.length
    ? await rows(
        `SELECT o.*
         FROM enr_offerings o
         WHERE o.location_id = ANY(?) AND o.kind = 'afterschool' AND o.status = 'published'
         ORDER BY o.sort_order, o.id`,
        [campuses.map((c) => c.id)],
      )
    : [];
  const offeringIds = offerings.map((o) => o.id);
  const flyerIds = [...new Set(offerings.map((o) => o.flyer_media_id).filter((v) => v != null))];

  const [gradeRows, coachRows, scheduleRows, flyerRows] = offeringIds.length
    ? await Promise.all([
        rows(
          `SELECT offering_id, grade_label FROM enr_offering_grades
           WHERE offering_id = ANY(?) ORDER BY sort_order, id`,
          [offeringIds],
        ),
        rows(
          `SELECT oc.offering_id, c.name
           FROM enr_offering_coaches oc
           JOIN enr_coaches c ON c.id = oc.coach_id
           WHERE oc.offering_id = ANY(?)
           ORDER BY oc.sort_order, oc.id`,
          [offeringIds],
        ),
        // First schedule per offering (lowest id), as the single-row query used to do.
        rows(
          `SELECT DISTINCT ON (offering_id)
                  id, offering_id, weekday, date_start, date_end, note, start_time_text, end_time_text
           FROM enr_schedules WHERE offering_id = ANY(?)
           ORDER BY offering_id, id`,
          [offeringIds],
        ),
        flyerIds.length
          ? rows(`SELECT id, url FROM enr_media WHERE id = ANY(?)`, [flyerIds])
          : Promise.resolve([]),
      ])
    : [[], [], [], []];

  const exceptionRows = scheduleRows.length
    ? await rows(
        `SELECT schedule_id, exception_date FROM enr_schedule_exceptions
         WHERE schedule_id = ANY(?) ORDER BY exception_date`,
        [scheduleRows.map((x) => x.id)],
      )
    : [];

  const gradesByOffering = groupBy(gradeRows, (x) => x.offering_id);
  const coachesByOffering = groupBy(coachRows, (x) => x.offering_id);
  const scheduleByOffering = new Map(scheduleRows.map((x) => [x.offering_id, x]));
  const exceptionsBySchedule = groupBy(exceptionRows, (x) => x.schedule_id);
  const flyerById = new Map(flyerRows.map((x) => [x.id, x]));
  const offeringsByLocation = groupBy(offerings, (o) => o.location_id);

  const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const allPrograms = [];
  const campusObjs = campuses.map((campus) => {
    const programs = (offeringsByLocation.get(campus.id) || []).map((o) => {
      const schedule = scheduleByOffering.get(o.id);
      const noClassDates = schedule
        ? (exceptionsBySchedule.get(schedule.id) || []).map((e) => e.exception_date)
        : [];
      const days = schedule?.weekday != null ? [DAY_NAMES[schedule.weekday]] : [];
      const flyer = o.flyer_media_id ? flyerById.get(o.flyer_media_id) : null;

      const program = {
        id: o.slug,
        slug: o.slug,
        title: o.title,
        days,
        startDate: schedule?.date_start || null,
        endDate: schedule?.date_end || null,
        term: o.term_label,
        scheduleLine: o.schedule_line,
        noClassDates,
        startTime: schedule?.start_time_text || null,
        endTime: schedule?.end_time_text || null,
        scheduleNote: schedule?.note || null,
        grades: (gradesByOffering.get(o.id) || []).map((g) => g.grade_label),
        coaches: (coachesByOffering.get(o.id) || []).map((c) => c.name),
        fee: o.fee_text,
        room: o.room,
        eventType: o.event_type_label || "Afterschool",
        flyerHref: flyer?.url || null,
        registerHref: o.register_href,
        blurb: o.blurb,
        sourceUrl: o.source_url,
      };

      allPrograms.push({
        ...program,
        name: campus.name,
        school: campus.school || campus.name,
        city: campus.city,
        address: campus.address,
        campusKey: campus.slug,
        lat: campus.lat,
        lng: campus.lng,
      });

      return program;
    });

    return {
      id: campus.slug,
      locationId: campus.id,
      name: campus.name,
      school: campus.school || campus.name,
      city: campus.city,
      address: campus.address,
      lat: campus.lat,
      lng: campus.lng,
      kind: campus.kind,
      geoQuery: campus.geoQuery || "",
      isActive: campus.isActive !== false,
      programs,
    };
  });

  return {
    mapCenter: { lat: 37.45, lng: -122.05 },
    mapZoom: 10,
    campuses: campusObjs,
    programs: allPrograms,
  };
}

const LOCATION_KINDS = [
  "school_campus",
  "camp_venue",
  "club_venue",
  "office",
  "online",
  "other",
];

function mapLocationRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    slug: r.slug,
    name: r.name || "",
    kind: r.kind || "",
    address: r.address || "",
    lat: r.lat,
    lng: r.lng,
    geoQuery: r.geo_query || "",
    city: r.city || "",
    schoolName: r.school_name || "",
    isActive: r.is_active !== false,
  };
}

async function getAdminLocation(id) {
  const locationId = Number(id);
  if (!Number.isFinite(locationId)) return null;
  const r = await row(
    `SELECT id, slug, name, kind, address, lat, lng, geo_query, city, school_name, is_active
     FROM enr_locations WHERE id = ?`,
    [locationId],
  );
  return mapLocationRow(r);
}

/** Admin Locations map: active rows for one enr_locations.kind (pins + side list). */
async function listAdminLocationsForMap(kind = "school_campus") {
  const locationKind = LOCATION_KINDS.includes(kind) ? kind : "school_campus";
  const campuses = (await rows(
    `SELECT id, slug, name, school_name AS school, city, address, lat, lng, kind,
            geo_query AS geoQuery, is_active AS isActive
     FROM enr_locations
     WHERE kind = ? AND is_active = TRUE
     ORDER BY lower(name)`,
    [locationKind],
  )).map((campus) => ({
    id: campus.slug,
    locationId: campus.id,
    name: campus.name,
    school: campus.school || campus.name,
    city: campus.city,
    address: campus.address,
    lat: campus.lat,
    lng: campus.lng,
    kind: campus.kind,
    geoQuery: campus.geoQuery || "",
    isActive: campus.isActive !== false,
    programs: [],
  }));

  return {
    kind: locationKind,
    mapCenter: { lat: 37.45, lng: -122.05 },
    mapZoom: 10,
    campuses,
  };
}

async function updateAdminLocation(id, payload = {}) {
  const locationId = Number(id);
  if (!Number.isFinite(locationId)) {
    const err = new Error("Invalid location id");
    err.status = 400;
    throw err;
  }
  const existing = await getAdminLocation(locationId);
  if (!existing) {
    const err = new Error("Location not found");
    err.status = 404;
    throw err;
  }

  const name = String(payload.name ?? existing.name).trim();
  if (!name) {
    const err = new Error("Name is required");
    err.status = 400;
    throw err;
  }

  const kind = String(payload.kind ?? existing.kind).trim();
  if (!LOCATION_KINDS.includes(kind)) {
    const err = new Error("Invalid location type");
    err.status = 400;
    throw err;
  }

  const address =
    payload.address != null ? String(payload.address).trim() || null : existing.address || null;
  const city =
    payload.city != null ? String(payload.city).trim() || null : existing.city || null;
  const geoQuery =
    payload.geoQuery != null
      ? String(payload.geoQuery).trim() || null
      : existing.geoQuery || null;

  const parseCoord = (value, fallback) => {
    if (value === undefined) return fallback;
    if (value === null || value === "") return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  };

  const lat = parseCoord(payload.lat, existing.lat);
  const lng = parseCoord(payload.lng, existing.lng);
  const archive = Boolean(payload.archive);
  const isActive = archive ? 0 : payload.isActive === false ? 0 : 1;

  await getDb()
    .prepare(
      `UPDATE enr_locations
       SET name = ?, kind = ?, address = ?, city = ?, lat = ?, lng = ?, geo_query = ?,
           is_active = ?, updated_at = now()
       WHERE id = ?`,
    )
    .run(name, kind, address, city, lat, lng, geoQuery, isActive, locationId);

  return await getAdminLocation(locationId);
}

async function slugifyLocationName(name) {
  const base =
    String(name || "")
      .toLowerCase()
      .replace(/['']/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "location";
  let slug = base;
  let n = 2;
  while (await row(`SELECT id FROM enr_locations WHERE slug = ?`, [slug])) {
    slug = `${base}-${n}`.slice(0, 80);
    n += 1;
  }
  return slug;
}

async function createAdminLocation(payload = {}) {
  const name = String(payload.name || "").trim();
  if (!name) {
    const err = new Error("Name is required");
    err.status = 400;
    throw err;
  }

  const kind = String(payload.kind || "school_campus").trim();
  if (!LOCATION_KINDS.includes(kind)) {
    const err = new Error("Invalid location type");
    err.status = 400;
    throw err;
  }

  const address = String(payload.address || "").trim() || null;
  const city = String(payload.city || "").trim() || null;
  const geoQuery = String(payload.geoQuery || "").trim() || null;
  const parseCoord = (value) => {
    if (value === null || value === undefined || value === "") return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  };
  const lat = parseCoord(payload.lat);
  const lng = parseCoord(payload.lng);
  const slug = await slugifyLocationName(name);
  const isActive = payload.isActive === false || payload.isActive === 0 ? 0 : 1;

  const result = await getDb()
    .prepare(
      `INSERT INTO enr_locations
         (slug, kind, name, address, city, lat, lng, geo_query, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(slug, kind, name, address, city, lat, lng, geoQuery, isActive);
  const locationId = result.lastInsertRowid;

  return await getAdminLocation(locationId);
}

async function loadClubs() {
  const tableRows = await rows(
    `SELECT offering_id AS offeringId, day_text, location_text, time_text,
            fee_text, off_dates_text, detail_page_slug, sort_order
     FROM enr_club_table_rows
     ORDER BY sort_order, id`,
  );
  const levelsByOffering = await loadOfferingLevelsByOfferingIds(
    tableRows.map((r) => r.offeringId).filter((id) => id != null),
  );

  const special = await row(
    `SELECT title, when_text, where_text, detail, cost_text, href
     FROM enr_club_special_events
     WHERE is_active = TRUE
     ORDER BY sort_order, id
     LIMIT 1`,
  );

  const locations = tableRows
    .filter((r) => r.detail_page_slug)
    .map((r) => ({
      label: `${r.location_text.replace(/ \(NEW\)/, "")} (${r.day_text.slice(0, 3)} ${r.time_text.split(/[–—-]/)[0].trim()})`,
      href: `/enrichment/${r.detail_page_slug}`,
    }));

  // Keep simul link if special event exists
  if (special?.href) {
    locations.push({ label: "Simul event", href: special.href });
  }

  return {
    table: {
      columns: ["Day", "Location", "Time", "Levels", "Fee", "Off dates"],
      rows: tableRows.map((r) => [
        r.day_text,
        r.location_text,
        r.time_text,
        levelsByOffering.get(r.offeringId) || "",
        r.fee_text,
        r.off_dates_text,
      ]),
    },
    specialEvent: special
      ? {
          title: special.title,
          when: special.when_text,
          where: special.where_text,
          detail: special.detail,
          cost: special.cost_text,
          href: special.href,
        }
      : undefined,
    locations,
  };
}

async function loadTeamBody() {
  const team = await row(
    `SELECT blurb FROM enr_offerings WHERE kind = 'team' AND status = 'published' ORDER BY id LIMIT 1`,
  );
  return team?.blurb || "";
}

const FEATURED_TZ = "America/Los_Angeles";

function formatFeaturedDates(s) {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!s || !iso.test(s.dateStart || "")) return "";
  const utc = (v) => {
    const [y, m, d] = v.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  };
  const thisYear = Number(new Date().toLocaleDateString("en-CA", { timeZone: FEATURED_TZ }).slice(0, 4));
  const fmt = (v, opts) => {
    const d = utc(v);
    const withYear = d.getUTCFullYear() !== thisYear;
    return d.toLocaleDateString("en-US", {
      timeZone: "UTC",
      ...opts,
      ...(withYear ? { year: "numeric" } : {}),
    });
  };
  const start = s.dateStart;
  const end = iso.test(s.dateEnd || "") ? s.dateEnd : start;
  const hasWeekday = s.weekday != null && Number.isInteger(Number(s.weekday));

  if (start === end) return fmt(start, { weekday: "short", month: "short", day: "numeric" });
  if (hasWeekday) {
    // 2023-01-01 was a Sunday, so weekday 0..6 maps straight onto Jan 1..7.
    const weekdayName = new Date(Date.UTC(2023, 0, 1 + Number(s.weekday))).toLocaleDateString(
      "en-US",
      { timeZone: "UTC", weekday: "long" },
    );
    return `${weekdayName}s · ${fmt(start, { month: "short", day: "numeric" })} – ${fmt(end, { month: "short", day: "numeric" })}`;
  }
  const a = utc(start);
  const b = utc(end);
  if (a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear()) {
    return `${fmt(start, { month: "short", day: "numeric" })}–${b.getUTCDate()}`;
  }
  return `${fmt(start, { month: "short", day: "numeric" })} – ${fmt(end, { month: "short", day: "numeric" })}`;
}

/**
 * Home-page "Featured activities" row: every published offering (any kind) with
 * promote_on_home = TRUE whose schedule hasn't ended yet, soonest first.
 */
async function loadPromotedFeatured() {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: FEATURED_TZ });
  const list = await rows(
    `SELECT o.id, o.slug, o.kind, o.title, o.intro, o.fee_text AS feeText, o.fee_cents AS feeCents,
            o.where_text AS whereText, o.duration_hours AS durationHours,
            o.cover_image_key AS coverImageKey, o.sort_order AS sortOrder,
            l.name AS locationName, l.city AS locationCity
     FROM enr_offerings o
     LEFT JOIN enr_locations l ON l.id = o.location_id
     WHERE o.promote_on_home = TRUE AND o.status = 'published'`,
  );

  const scheduleStmt = getDb().prepare(
    `SELECT weekday, date_start AS dateStart, date_end AS dateEnd,
            start_time_text AS startText, end_time_text AS endText
     FROM enr_schedules WHERE offering_id = ? ORDER BY id LIMIT 1`,
  );

  const items = [];
  for (const o of list) {
    const s = await scheduleStmt.get(o.id);
    const lastDay = (s?.dateEnd || s?.dateStart || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(lastDay) && lastDay < today) continue;

    const datesText = formatFeaturedDates(s);
    const timeText =
      s?.startText && s?.endText ? `${s.startText}–${s.endText}` : s?.startText || "";
    const when = [datesText, timeText].filter(Boolean).join(" · ");
    const where = o.whereText || [o.locationName, o.locationCity].filter(Boolean).join(", ");
    const cost = o.feeText || feeTextFromCents(o.feeCents) || "";
    const hours = o.durationHours != null ? Number(o.durationHours) : null;

    items.push({
      sortKey: /^\d{4}-\d{2}-\d{2}$/.test(s?.dateStart || "") ? s.dateStart : "9999-12-31",
      sortOrder: o.sortOrder || 0,
      item: {
        id: o.id,
        tag: o.kind === "special" ? "Special event" : KIND_LABEL[o.kind] || "Featured",
        title: o.title,
        detail: o.intro || "",
        when,
        where,
        duration: hours ? `${hours} ${hours === 1 ? "hour" : "hours"}` : "",
        cost,
        imageUrl:
          o.coverImageKey && isValidCoverKey(o.coverImageKey)
            ? resolveAssetUrl(o.coverImageKey)
            : null,
        ctaLabel: "Details & registration",
        ctaHref: `/enrichment/${o.slug}`,
      },
    });
  }

  items.sort(
    (a, b) =>
      a.sortKey.localeCompare(b.sortKey) ||
      a.sortOrder - b.sortOrder ||
      a.item.title.localeCompare(b.item.title),
  );
  return items.map((x) => x.item);
}

async function getEnrichmentHome() {
  // Independent reads run concurrently (each is a network round trip to Aurora).
  const [
    classesShell,
    campsShell,
    afterschoolShell,
    clubsShell,
    teamsShell,
    risingShell,
    online,
    clubsExtra,
    featured,
    skillLevels,
    campsLocations,
    schools,
    teamBody,
  ] = await Promise.all([
    loadSectionShell("classes"),
    loadSectionShell("camps"),
    loadSectionShell("afterschool"),
    loadSectionShell("clubs"),
    loadSectionShell("teams"),
    loadSectionShell("rising-star"),
    loadOnlineSessions(),
    loadClubs(),
    loadPromotedFeatured(),
    loadSkillLevels(),
    loadCampsLocations(),
    loadSchoolsMap(),
    loadTeamBody(),
  ]);

  return {
    hero: staticHome.hero,
    stats: staticHome.stats,
    pillars: staticHome.pillars,
    featured,
    resources: staticHome.resources,
    faq: staticHome.faq,
    contact: staticHome.contact,
    externalHome: staticHome.externalHome,

    classes: {
      ...(classesShell || {}),
      ...online,
      skillLevels,
    },
    camps: {
      ...(campsShell || {}),
      locations: campsLocations,
    },
    afterschool: {
      ...(afterschoolShell || {}),
      schools,
    },
    clubs: {
      ...(clubsShell || {}),
      ...clubsExtra,
    },
    teams: {
      ...(teamsShell || {}),
      body: teamBody || sectionOverlay("teams").body || "",
    },
    risingStar: risingShell || {},
  };
}

function googleMapsUrl(loc, fallbackText) {
  const lat = loc.lat != null && loc.lat !== "" ? Number(loc.lat) : null;
  const lng = loc.lng != null && loc.lng !== "" ? Number(loc.lng) : null;
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  }
  const query =
    String(loc.address || "").trim() ||
    String(loc.geoQuery || "").trim() ||
    [loc.locationName || loc.schoolName, loc.city].filter(Boolean).join(", ") ||
    String(fallbackText || "").trim();
  if (!query) return undefined;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** Coaches assigned to an offering, in the order saved on the form. */
async function offeringCoachLinks(offeringId, { linkAll = false } = {}) {
  return (await rows(
    `SELECT c.id, c.name, c.slug, c.is_active AS isActive, c.show_public AS showPublic
     FROM enr_offering_coaches oc
     JOIN enr_coaches c ON c.id = oc.coach_id
     WHERE oc.offering_id = ?
     ORDER BY oc.sort_order, oc.id`,
    [offeringId],
  ))
    .map((c) => ({
      name: String(c.name || "").trim(),
      href:
        linkAll || (c.isActive && c.showPublic)
          ? `/enrichment/coach/${encodeURIComponent(c.slug || c.id)}`
          : null,
    }))
    .filter((c) => c.name);
}

async function attachLocationMedia(page, offeringId) {
  if (!offeringId) return page;
  const loc = await row(
    `SELECT o.kind AS offeringKind, o.fee_text AS feeText, o.fee_cents AS feeCents,
            o.early_bird_mode AS earlyBirdMode, o.early_bird_cents AS earlyBirdCents,
            o.early_bird_until AS earlyBirdUntil,
            o.cover_image_key AS coverImageKey, o.where_text AS whereText,
            o.register_with_school AS registerWithSchool,
            o.registration_details AS registrationDetails,
            l.slug AS locationSlug, l.name AS locationName, l.school_name AS schoolName,
            l.city AS city, l.address AS address, l.lat AS lat, l.lng AS lng,
            l.geo_query AS geoQuery
     FROM enr_offerings o
     LEFT JOIN enr_locations l ON l.id = o.location_id
     WHERE o.id = ?`,
    [offeringId],
  );
  if (!loc) return page;

  const bird = earlyBirdState({
    feeCents: loc.feeCents,
    earlyBirdMode: loc.earlyBirdMode,
    earlyBirdCents: loc.earlyBirdCents,
    earlyBirdUntil: loc.earlyBirdUntil,
  });
  const feeText =
    earlyBirdFeeText(bird) ||
    loc.feeText ||
    (loc.feeCents != null ? `$${Number(loc.feeCents) / 100}` : null) ||
    page.highlight?.cost ||
    null;

  page.feeText = feeText || undefined;
  // Charge amount: early-bird price while the offer is open, otherwise the regular fee.
  page.feeCents = bird.chargeCents;
  page.regularFeeCents = bird.regularCents;
  page.earlyBirdActive = bird.active;
  page.offeringId = offeringId;
  page.locationSlug = loc.locationSlug || undefined;
  page.locationName = loc.locationName || loc.schoolName || undefined;
  page.offeringKind = loc.offeringKind || undefined;

  if (loc.offeringKind === "afterschool") {
    // Families register with the school instead of through this site ("Contact School" modal).
    if (Number(loc.registerWithSchool) === 1) {
      page.registerWithSchool = true;
      page.registrationDetails = String(loc.registrationDetails || "").trim() || undefined;
    }
    page.locationMapUrl =
      googleMapsUrl(loc, loc.whereText || page.highlight?.where) || undefined;
    // href is set only for coaches with a public profile (active + "Show on public website").
    page.coaches = await offeringCoachLinks(offeringId);
    const schedule = await row(
      `SELECT date_start, date_end, start_time_text, end_time_text
       FROM enr_schedules WHERE offering_id = ? ORDER BY id LIMIT 1`,
      [offeringId],
    );
    if (schedule) {
      page.startDate = schedule.date_start || undefined;
      page.endDate = schedule.date_end || undefined;
      page.startTime = schedule.start_time_text || undefined;
      page.endTime = schedule.end_time_text || undefined;
      page.noClassDates = (await rows(
        `SELECT e.exception_date AS exceptionDate
         FROM enr_schedule_exceptions e
         JOIN enr_schedules s ON s.id = e.schedule_id
         WHERE s.offering_id = ?
         ORDER BY e.exception_date`,
        [offeringId],
      ))
        .map((e) => String(e.exceptionDate || "").slice(0, 10))
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
    }
  }

  // Camps list every assigned coach after the body, each linking to their public profile.
  if (loc.offeringKind === "camp") {
    page.coaches = await offeringCoachLinks(offeringId, { linkAll: true });
  }
  const coverUrl =
    loc.coverImageKey && isValidCoverKey(loc.coverImageKey)
      ? resolveAssetUrl(loc.coverImageKey)
      : null;
  if (coverUrl) {
    page.schoolImageUrl = coverUrl;
  } else if (loc.locationSlug) {
    const imageUrl = resolveSchoolImageUrl(loc.locationSlug);
    if (imageUrl) page.schoolImageUrl = imageUrl;
  }
  return page;
}

async function assemblePage(pageRow) {
  if (!pageRow) return null;
  const pageId = pageRow.id;
  const bodyRow = await row(
    `SELECT body FROM enr_page_paragraphs WHERE page_id = ? ORDER BY sort_order, id LIMIT 1`,
    [pageId],
  );
  const points = (await rows(
    `SELECT body FROM enr_page_points WHERE page_id = ? ORDER BY sort_order, id`,
    [pageId],
  )).map((p) => p.body);
  const faqs = await rows(
    `SELECT question AS q, answer AS a FROM enr_page_faqs WHERE page_id = ? ORDER BY sort_order, id`,
    [pageId],
  );

  const page = {
    slug: pageRow.slug,
    pageKind: pageRow.page_kind || undefined,
    sourceUrl: pageRow.source_url || undefined,
    kicker: pageRow.kicker || undefined,
    title: pageRow.title,
    intro: pageRow.intro || undefined,
    notice: pageRow.notice || undefined,
    ctaLabel: pageRow.cta_label || undefined,
    ctaHref: pageRow.cta_href || undefined,
  };

  if (pageRow.highlight_when || pageRow.highlight_where || pageRow.highlight_cost || pageRow.highlight_detail) {
    page.highlight = {
      when: pageRow.highlight_when || undefined,
      where: pageRow.highlight_where || undefined,
      cost: pageRow.highlight_cost || undefined,
      detail: pageRow.highlight_detail || undefined,
    };
  }
  if (bodyRow?.body) {
    page.bodyHtml = bodyRow.body;
    // Keep paragraphs for older clients / formatters that still expect an array.
    page.paragraphs = [bodyRow.body];
  }
  if (points.length) page.points = points;
  if (faqs.length) page.faqs = faqs;

  // Coaches directory
  if (pageRow.slug === "coaches") {
    page.people = (await rows(
      `SELECT name, profile_href AS href FROM enr_coaches WHERE is_active = TRUE AND show_public = TRUE AND profile_href IS NOT NULL ORDER BY sort_order, id`,
    )).map((p) => ({ name: p.name, href: p.href }));
  }

  // Skill levels page
  if (pageRow.slug === "skill-levels") {
    page.levels = (await loadSkillLevels()).map((l) => ({
      level: l.level,
      name: l.name,
      detail: l.detail,
    }));
  }

  return await attachLocationMedia(page, pageRow.offering_id);
}

async function getEnrichmentPage(slug) {
  const pagePath = String(slug || "");
  const pageRow = await row(
    `SELECT * FROM enr_pages WHERE slug = ? AND is_published = TRUE`,
    [pagePath],
  );
  return await assemblePage(pageRow);
}

async function listPageMeta() {
  return (await rows(
    `SELECT slug, title, intro FROM enr_pages WHERE is_published = TRUE ORDER BY page_kind, sort_order, id`,
  )).map((p) => ({
    slug: p.slug,
    title: p.title,
    blurb: p.intro || "",
    href: `/enrichment/${p.slug}`,
  }));
}

function formatCalendarDetail(levelsSlugText, feeCents) {
  const levels = levelsSlugText || "";
  const fee =
    feeCents == null || feeCents === ""
      ? ""
      : `$${Number(feeCents) / 100}`;
  if (levels && fee) return `${levels} · ${fee}`;
  return levels || fee || "";
}

async function getEnrichmentCalendar() {
  const skillsByOffering = new Map();
  const skillSlugsByOffering = new Map();
  (await rows(
    `SELECT osl.offering_id AS offeringId, s.name AS skillName, s.slug AS skillSlug
     FROM enr_offering_skill_levels osl
     JOIN enr_skill_levels s ON s.id = osl.skill_level_id
     WHERE s.is_active = TRUE
     ORDER BY osl.offering_id, osl.sort_order, s.sort_order, s.id`,
  )).forEach((r) => {
    if (!skillsByOffering.has(r.offeringId)) skillsByOffering.set(r.offeringId, []);
    skillsByOffering.get(r.offeringId).push(r.skillName);
    if (!skillSlugsByOffering.has(r.offeringId)) skillSlugsByOffering.set(r.offeringId, []);
    skillSlugsByOffering.get(r.offeringId).push(r.skillSlug);
  });

  const events = (await rows(
    `SELECT
       c.id,
       c.offering_id,
       c.occur_date AS date,
       c.title,
       c.category,
       c.location_label AS location,
       c.time_label AS timeLabel,
       c.start_minutes AS startMinutes,
       c.time_of_day AS timeOfDay,
       c.href,
       o.fee_cents AS feeCents
     FROM enr_calendar_occurrences c
     LEFT JOIN enr_offerings o ON o.id = c.offering_id
     WHERE o.id IS NULL OR o.status IS NULL OR o.status = 'published'
     ORDER BY c.occur_date, COALESCE(c.start_minutes, 0), c.id`,
  )).map((e) => {
    const slugs = skillSlugsByOffering.get(e.offering_id) || [];
    return {
      id: `cal-${e.id}`,
      date: e.date,
      title: e.title,
      category: e.category,
      location: e.location || "",
      timeLabel: e.timeLabel || "",
      startMinutes: e.startMinutes,
      timeOfDay: e.timeOfDay || "afternoon",
      detail: formatCalendarDetail(slugs.join("/"), e.feeCents),
      href: e.href || "/enrichment",
      // Empty = no skill restriction (e.g. afterschool); matches any selected rating.
      skillLevels: skillsByOffering.get(e.offering_id) || [],
    };
  });

  const ratings = (await rows(
    `SELECT name FROM enr_skill_levels WHERE is_active = TRUE ORDER BY sort_order, id`,
  )).map((r) => r.name);

  const months = [
    ...new Set(events.map((e) => (e.date || "").slice(0, 7)).filter(Boolean)),
  ].sort();
  const categories = [...new Set(events.map((e) => e.category).filter(Boolean))].sort();

  return {
    generatedAt: new Date().toISOString(),
    filters: {
      ratings,
      months,
      timesOfDay: ["morning", "afternoon", "evening"],
      categories,
    },
    events,
  };
}

/**
 * Offering counts by kind for admin nav / All enrichments tabs.
 * Source of truth: enr_offerings (excludes archived).
 */
async function getOfferingTypeCounts(scope = null) {
  // Coaches only count the programs they are assigned to.
  const scopeSql = scope?.coachIds
    ? ` AND id IN (SELECT offering_id FROM enr_offering_coaches WHERE coach_id = ANY(?))`
    : "";
  const scopeParams = scope?.coachIds ? [scope.coachIds] : [];
  const r = await row(`
    SELECT
      COUNT(*) AS all_count,
      COALESCE(SUM(CASE WHEN kind = 'afterschool' THEN 1 ELSE 0 END), 0) AS count_afterschool,
      COALESCE(SUM(CASE WHEN kind = 'camp' THEN 1 ELSE 0 END), 0) AS count_camp,
      COALESCE(SUM(CASE WHEN kind = 'club' THEN 1 ELSE 0 END), 0) AS count_club,
      COALESCE(SUM(CASE WHEN kind = 'online' THEN 1 ELSE 0 END), 0) AS count_online,
      COALESCE(SUM(CASE WHEN kind = 'rising_star' THEN 1 ELSE 0 END), 0) AS count_risingstar,
      COALESCE(SUM(CASE WHEN kind = 'special' THEN 1 ELSE 0 END), 0) AS count_special,
      COALESCE(SUM(CASE WHEN kind = 'team' THEN 1 ELSE 0 END), 0) AS count_team
    FROM enr_offerings
    WHERE (status IS NULL OR status != 'archived')${scopeSql}
  `, scopeParams);

  const archived = scope?.coachIds
    ? 0
    : Number(
        (await row(`SELECT COUNT(*) AS n FROM enr_offerings WHERE status = 'archived'`))?.n,
      ) || 0;

  return {
    all: Number(r?.all_count) || 0,
    afterschool: Number(r?.count_afterschool) || 0,
    camp: Number(r?.count_camp) || 0,
    club: Number(r?.count_club) || 0,
    online: Number(r?.count_online) || 0,
    rising_star: Number(r?.count_risingstar) || 0,
    special: Number(r?.count_special) || 0,
    team: Number(r?.count_team) || 0,
    archived,
  };
}

const ADMIN_KIND_THEME = {
  afterschool: { theme: "teal", piece: "knight", label: "Afterschool" },
  camp: { theme: "orange", piece: "king", label: "Camp" },
  club: { theme: "blue", piece: "knight", label: "Club" },
  online: { theme: "blue", piece: "queen", label: "Online" },
  rising_star: { theme: "teal", piece: "queen", label: "Rising Star" },
  special: { theme: "orange", piece: "knight", label: "Special" },
  team: { theme: "blue", piece: "king", label: "Team" },
};

function termMatchesFilter(term, o) {
  const t = String(term || "").trim().toLowerCase();
  if (!t || t === "all") return true;
  const hay = [o.title, o.term_label, o.when_text, o.schedule_line, o.session_label]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  if (t.includes("fall")) return /\bfall\b|'26\s*fall|26\s*fall/.test(hay);
  if (t.includes("winter")) return /\bwinter\b/.test(hay);
  if (t.includes("spring")) return /\bspring\b/.test(hay);
  return hay.includes(t);
}

/**
 * Paginated admin list of offerings (All enrichments).
 * @param {{
 *   type?: string,
 *   status?: string,
 *   term?: string,
 *   sort?: string,
 *   q?: string,
 *   page?: number,
 *   pageSize?: number,
 * }} filters
 */
/** Active coaches for the admin instructor multi-select. */
async function listAdminCoaches() {
  return await rows(
    `SELECT id, name FROM enr_coaches WHERE is_active = TRUE ORDER BY lower(name)`,
  );
}

/** Active skill levels (New … Advanced II) for the admin "Skill levels" multi-select, in display order. */
async function listAdminSkillLevels() {
  return await rows(
    `SELECT id, name, slug FROM enr_skill_levels WHERE is_active = TRUE ORDER BY sort_order, id`,
  );
}

const INSTRUCTOR_KIND_ORDER = [
  "afterschool",
  "camp",
  "club",
  "online",
  "rising_star",
  "special",
  "team",
];
const INSTRUCTOR_AVATAR_TONES = ["teal", "blue", "orange", "purple"];

function splitCoachName(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { firstName: "", lastName: "", displayName: "Coach" };
  if (parts.length === 1) {
    return { firstName: parts[0], lastName: "", displayName: parts[0] };
  }
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(" "),
    displayName: parts.join(" "),
  };
}

function parseJsonList(raw) {
  if (raw == null || raw === "") return null;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((v) => String(v)) : null;
  } catch {
    return null;
  }
}

async function loadInstructorRows() {
  const coaches = await rows(
    `SELECT id, name, email, bio, profile_href AS profileHref, is_active AS isActive,
            title, phone, uscf_rating AS uscfRating, specialties, can_teach AS canTeach,
            photo_key AS photoKey, show_public AS showPublic,
            background_verified AS backgroundVerified, slug
     FROM enr_coaches`,
  );
  const kindRows = await rows(
    `SELECT oc.coach_id AS coachId, o.kind AS kind, COUNT(DISTINCT o.id) AS programs
     FROM enr_offering_coaches oc
     JOIN enr_offerings o ON o.id = oc.offering_id
     GROUP BY oc.coach_id, o.kind`,
  );
  const studentRows = await rows(
    `SELECT oc.coach_id AS coachId, COUNT(DISTINCT r.child_id) AS students
     FROM enr_offering_coaches oc
     JOIN bac_child_enr_registration r ON r.offering_id = oc.offering_id
     WHERE r.status IN ('pending', 'confirmed', 'waitlisted', 'completed')
     GROUP BY oc.coach_id`,
  );
  const kindsByCoach = new Map();
  kindRows.forEach((r) => {
    if (!kindsByCoach.has(r.coachId)) kindsByCoach.set(r.coachId, {});
    kindsByCoach.get(r.coachId)[r.kind] = Number(r.programs) || 0;
  });
  const studentsByCoach = new Map(
    studentRows.map((r) => [r.coachId, Number(r.students) || 0]),
  );

  return coaches.map((c) => {
    const kindCounts = kindsByCoach.get(c.id) || {};
    const kinds = Object.keys(kindCounts).sort((a, b) => {
      const ia = INSTRUCTOR_KIND_ORDER.indexOf(a);
      const ib = INSTRUCTOR_KIND_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    // Explicit "Can teach" choices win; otherwise show the kinds the coach is assigned to.
    const storedCanTeach = parseJsonList(c.canTeach);
    const canTeach = (storedCanTeach || kinds).filter((k) => INSTRUCTOR_KIND_ORDER.includes(k));
    const photoUrl =
      c.photoKey && isValidCoachPhotoKey(c.photoKey) ? resolveAssetUrl(c.photoKey) : null;
    return {
      id: c.id,
      slug: c.slug || String(c.id),
      ...splitCoachName(c.name),
      title: c.title || "",
      uscfRating: c.uscfRating ?? null,
      email: c.email || "",
      phone: c.phone || "",
      bio: c.bio || "",
      profileHref: c.profileHref || "",
      photoKey: photoUrl ? c.photoKey : "",
      photoUrl,
      status: c.isActive ? "active" : "inactive",
      specialties: parseJsonList(c.specialties) || [],
      canTeach,
      teachTags: canTeach.map((k) => KIND_LABEL[k] || k),
      programs: kinds.reduce((n, k) => n + kindCounts[k], 0),
      students: studentsByCoach.get(c.id) || 0,
      rating: null,
      showPublic: Boolean(c.showPublic),
      backgroundVerified: Boolean(c.backgroundVerified),
      avatarTone: INSTRUCTOR_AVATAR_TONES[Number(c.id) % INSTRUCTOR_AVATAR_TONES.length],
      assignedPrograms: [],
      morePrograms: 0,
    };
  });
}

async function listAdminInstructors(filters = {}) {
  const status = String(filters.status || "all");
  const type = String(filters.type || "all");
  const sort = String(filters.sort || "name");
  const q = String(filters.q || "").trim().toLowerCase();
  const all = await loadInstructorRows();
  const stats = {
    total: all.length,
    active: all.filter((r) => r.status === "active").length,
    onLeave: all.filter((r) => r.status === "on_leave").length,
    inactive: all.filter((r) => r.status === "inactive").length,
  };
  let list = all;
  if (status !== "all") list = list.filter((r) => r.status === status);
  if (type !== "all") list = list.filter((r) => r.canTeach.includes(type));
  if (q) {
    list = list.filter((r) =>
      [r.displayName, r.email, r.bio, r.teachTags.join(" ")].join(" ").toLowerCase().includes(q),
    );
  }
  list.sort((a, b) => {
    if (sort === "programs" && b.programs !== a.programs) return b.programs - a.programs;
    return a.displayName.localeCompare(b.displayName);
  });
  return { rows: list, stats, total: list.length };
}

async function getAdminInstructor(id) {
  const n = Number(id);
  if (!Number.isFinite(n)) return null;
  const match = (await loadInstructorRows()).find((r) => r.id === n);
  if (!match) return null;
  const programs = await rows(
    `SELECT o.id, o.title, o.kind, o.status, o.term_label AS termLabel, l.name AS locationName
     FROM enr_offering_coaches oc
     JOIN enr_offerings o ON o.id = oc.offering_id
     LEFT JOIN enr_locations l ON l.id = o.location_id
     WHERE oc.coach_id = ?
     GROUP BY o.id, l.name
     ORDER BY lower(o.title)`,
    [n],
  );
  const shown = programs.slice(0, 8);
  match.assignedPrograms = shown.map((p) => ({
    id: p.id,
    title: p.title,
    detail: [KIND_LABEL[p.kind] || p.kind, p.locationName, p.termLabel, p.status]
      .filter(Boolean)
      .join(" · "),
  }));
  match.morePrograms = Math.max(0, programs.length - shown.length);
  match.programs = programs.length;
  return match;
}

function instructorError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/** Create (id == null) or update an instructor profile. Returns the saved admin row. */
async function saveAdminInstructor(id, payload = {}) {
  const db = getDb();
  const existingId = id == null ? null : Number(id);
  if (existingId != null && !(await row(`SELECT id FROM enr_coaches WHERE id = ?`, [existingId]))) {
    throw instructorError(404, "Instructor not found.");
  }

  const firstName = String(payload.firstName || "").trim();
  const lastName = String(payload.lastName || "").trim();
  const name = [firstName, lastName].filter(Boolean).join(" ");
  if (!name) throw instructorError(400, "First name is required.");

  const email = String(payload.email || "").trim() || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw instructorError(400, "Enter a valid email address.");
  }
  if (existingId == null && !email) throw instructorError(400, "Email is required.");

  let uscf = null;
  if (payload.uscfRating != null && payload.uscfRating !== "") {
    uscf = Number(payload.uscfRating);
    if (!Number.isInteger(uscf) || uscf < 0 || uscf > 3000) {
      throw instructorError(400, "USCF rating must be a whole number between 0 and 3000.");
    }
  }

  const clean = (list, allowed) => {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    return list
      .map((v) => String(v).trim())
      .filter((v) => v && (!allowed || allowed.includes(v)) && !seen.has(v) && seen.add(v));
  };
  const specialties = clean(payload.specialties).slice(0, 20);
  const canTeach = Array.isArray(payload.canTeach)
    ? clean(payload.canTeach, INSTRUCTOR_KIND_ORDER)
    : null;

  // Omitted photoKey keeps the current photo; "" clears it.
  let photoKey =
    payload.photoKey && isValidCoachPhotoKey(payload.photoKey) ? payload.photoKey : null;
  if (payload.photoKey === undefined && existingId != null) {
    photoKey = (await row(`SELECT photo_key AS k FROM enr_coaches WHERE id = ?`, [existingId]))?.k || null;
  }
  const isActive = payload.status === "inactive" || payload.active === false ? 0 : 1;

  const clash = await row(
    `SELECT id FROM enr_coaches WHERE lower(name) = lower(?) AND id != ?`,
    [name, existingId ?? -1],
  );
  if (clash) throw instructorError(409, `An instructor named "${name}" already exists.`);

  const values = [
    name,
    email,
    String(payload.bio || "").trim() || null,
    String(payload.title || "").trim() || null,
    String(payload.phone || "").trim() || null,
    uscf,
    JSON.stringify(specialties),
    canTeach ? JSON.stringify(canTeach) : null,
    photoKey,
    payload.showPublic ? 1 : 0,
    payload.backgroundVerified ? 1 : 0,
    isActive,
  ];

  let coachId = existingId;
  await db.tx(async (db) => {
    if (existingId != null) {
      // Keep the public URL stable unless the name changed (then it follows the new name).
      const current = await db.row(`SELECT name, slug FROM enr_coaches WHERE id = ?`, [existingId]);
      const slug =
        current.slug && current.name === name
          ? current.slug
          : await uniqueCoachSlug(db, name, existingId);
      await db.prepare(
        `UPDATE enr_coaches SET name = ?, email = ?, bio = ?, title = ?, phone = ?,
           uscf_rating = ?, specialties = ?, can_teach = ?, photo_key = ?, show_public = ?,
           background_verified = ?, is_active = ?, slug = ?, updated_at = now()
         WHERE id = ?`,
      ).run(...values, slug, existingId);
    } else {
      const next = (await db.row(`SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM enr_coaches`)).n;
      const result = await db
        .prepare(
          `INSERT INTO enr_coaches (name, email, bio, title, phone, uscf_rating, specialties,
             can_teach, photo_key, show_public, background_verified, is_active, slug, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(...values, await uniqueCoachSlug(db, name), next);
      coachId = Number(result.lastInsertRowid);
    }
  });

  return await getAdminInstructor(coachId);
}

async function deactivateAdminInstructor(id) {
  const n = Number(id);
  const res = await getDb()
    .prepare(`UPDATE enr_coaches SET is_active = FALSE, updated_at = now() WHERE id = ?`)
    .run(n);
  if (!res.changes) throw instructorError(404, "Instructor not found.");
  return await getAdminInstructor(n);
}

/** Public instructor profile (only active coaches with "Show on public website" on). */
async function getPublicInstructor(ref) {
  // Accepts the public slug (alan.hung); a numeric id still works so old links don't break.
  const key = String(ref || "").trim().toLowerCase();
  if (!key) return null;
  const c = await row(
    `SELECT id, name, slug, bio, title, specialties, can_teach AS canTeach, photo_key AS photoKey
     FROM enr_coaches
     WHERE (slug = ? OR id::text = ?)
       AND is_active = TRUE AND show_public = TRUE`,
    [key, key],
  );
  if (!c) return null;
  const n = c.id;
  const programs = await rows(
    `SELECT DISTINCT o.id, o.title, o.kind, p.slug AS pageSlug, l.name AS locationName, lower(o.title) AS sort_title
     FROM enr_offering_coaches oc
     JOIN enr_offerings o ON o.id = oc.offering_id AND o.status = 'published'
     JOIN enr_pages p ON p.offering_id = o.id AND p.is_published = TRUE
     LEFT JOIN enr_locations l ON l.id = o.location_id
     WHERE oc.coach_id = ?
     ORDER BY sort_title`,
    [n],
  );
  const kinds = [...new Set(programs.map((p) => p.kind))];
  const canTeach = (parseJsonList(c.canTeach) || kinds).filter((k) =>
    INSTRUCTOR_KIND_ORDER.includes(k),
  );
  return {
    id: c.id,
    slug: c.slug || String(c.id),
    name: c.name,
    title: c.title || "",
    bio: c.bio || "",
    photoUrl:
      c.photoKey && isValidCoachPhotoKey(c.photoKey) ? resolveAssetUrl(c.photoKey) : null,
    specialties: parseJsonList(c.specialties) || [],
    teaches: canTeach.map((k) => KIND_LABEL[k] || k),
  };
}

/** Confirmed seats, waitlist size, and paid revenue per offering. */
async function registrationStatsByOfferingIds(ids) {
  const out = new Map();
  const unique = [...new Set(ids.map(Number).filter((n) => Number.isFinite(n)))];
  unique.forEach((id) => {
    out.set(id, { enrolled: 0, waitlist: 0, revenueCents: 0 });
  });
  if (!unique.length) return out;

  const regRows = await rows(
    `SELECT offering_id AS offeringId,
            COUNT(*) FILTER (WHERE status IN ('confirmed', 'completed'))::int AS enrolled,
            COUNT(*) FILTER (WHERE status = 'waitlisted')::int AS waitlist
     FROM bac_child_enr_registration
     WHERE offering_id = ANY(?)
     GROUP BY offering_id`,
    [unique],
  );
  regRows.forEach((r) => {
    const cur = out.get(Number(r.offeringId)) || { enrolled: 0, waitlist: 0, revenueCents: 0 };
    cur.enrolled = Number(r.enrolled) || 0;
    cur.waitlist = Number(r.waitlist) || 0;
    out.set(Number(r.offeringId), cur);
  });

  const payRows = await rows(
    `SELECT r.offering_id AS offeringId,
            COALESCE(SUM(p.amount_cents), 0)::bigint AS revenueCents
     FROM bac_payment p
     JOIN bac_child_enr_registration r ON r.id = p.registration_id
     WHERE p.status = 'paid'
       AND r.offering_id = ANY(?)
     GROUP BY r.offering_id`,
    [unique],
  );
  payRows.forEach((r) => {
    const cur = out.get(Number(r.offeringId)) || { enrolled: 0, waitlist: 0, revenueCents: 0 };
    cur.revenueCents = Number(r.revenueCents) || 0;
    out.set(Number(r.offeringId), cur);
  });
  return out;
}

function formatAdminLastEdited(value) {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

const DASHBOARD_CHART_CATEGORIES = [
  { id: "afterschool", label: "Afterschool", color: "#2bb673" },
  { id: "club", label: "Club", color: "#3b82f6" },
  { id: "online", label: "Online", color: "#7dd3fc" },
  { id: "camp", label: "Camp", color: "#f59e0b" },
];
const DASHBOARD_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function emptyMonthSeries() {
  return Object.fromEntries(DASHBOARD_CHART_CATEGORIES.map((c) => [c.id, Array(12).fill(0)]));
}

function offeringScopeSql(scope, alias = "o") {
  if (!scope?.coachIds) return { sql: "", params: [] };
  return {
    sql: ` AND ${alias}.id IN (SELECT offering_id FROM enr_offering_coaches WHERE coach_id = ANY(?))`,
    params: [scope.coachIds],
  };
}

/** Dashboard summary tiles: active offerings, open regs, enrolled students, archived. */
async function getAdminDashboardStats(scope = null) {
  const counts = await getOfferingTypeCounts(scope);
  const scopeFrag = offeringScopeSql(scope, "o");

  const published = await row(
    `SELECT COUNT(*)::int AS n
     FROM enr_offerings o
     WHERE o.status = 'published'${scopeFrag.sql}`,
    scopeFrag.params,
  );

  const openRegs = await row(
    `SELECT COUNT(*)::int AS n
     FROM bac_child_enr_registration r
     JOIN enr_offerings o ON o.id = r.offering_id
     WHERE r.status = 'pending'
       AND (o.status IS NULL OR o.status != 'archived')${scopeFrag.sql}`,
    scopeFrag.params,
  );

  const students = await row(
    `SELECT COUNT(DISTINCT r.child_id)::int AS n
     FROM bac_child_enr_registration r
     JOIN enr_offerings o ON o.id = r.offering_id
     WHERE r.status IN ('confirmed', 'completed')
       AND (o.status IS NULL OR o.status != 'archived')${scopeFrag.sql}`,
    scopeFrag.params,
  );

  return [
    {
      id: "active",
      label: "Active Enrichments",
      value: Number(published?.n) || 0,
      icon: "grid",
      trend: { dir: "up", pct: "—", note: "Published offerings" },
    },
    {
      id: "registrations",
      label: "Open Registrations",
      value: Number(openRegs?.n) || 0,
      icon: "user",
      trend: { dir: "up", pct: "—", note: "Pending checkouts" },
    },
    {
      id: "students",
      label: "Students Enrolled",
      value: Number(students?.n) || 0,
      icon: "users",
      trend: { dir: "up", pct: "—", note: "Confirmed across programs" },
    },
    {
      id: "archived",
      label: "Archived Offerings",
      value: Number(counts.archived) || 0,
      icon: "box",
      trend: { dir: "down", pct: "—", note: "Past offerings, restorable" },
    },
  ];
}

/** Monthly enrollment counts by offering kind (confirmed/completed). */
async function getAdminEnrollmentsByMonth(scope = null, year = new Date().getFullYear()) {
  const series = emptyMonthSeries();
  const scopeFrag = offeringScopeSql(scope, "o");
  const y = Number(year) || new Date().getFullYear();
  const data = await rows(
    `SELECT o.kind AS kind,
            EXTRACT(MONTH FROM COALESCE(r.confirmed_at, r.registered_at))::int AS month,
            COUNT(*)::int AS n
     FROM bac_child_enr_registration r
     JOIN enr_offerings o ON o.id = r.offering_id
     WHERE r.status IN ('confirmed', 'completed')
       AND EXTRACT(YEAR FROM COALESCE(r.confirmed_at, r.registered_at))::int = ?
       ${scopeFrag.sql}
     GROUP BY o.kind, month`,
    [y, ...scopeFrag.params],
  );
  data.forEach((r) => {
    const m = Number(r.month) - 1;
    if (m < 0 || m > 11 || !series[r.kind]) return;
    series[r.kind][m] = Number(r.n) || 0;
  });
  return { categories: DASHBOARD_CHART_CATEGORIES, months: DASHBOARD_MONTHS, series };
}

/** Monthly paid revenue ($) by offering kind. */
async function getAdminPaymentsByMonth(scope = null, year = new Date().getFullYear()) {
  const series = emptyMonthSeries();
  const scopeFrag = offeringScopeSql(scope, "o");
  const y = Number(year) || new Date().getFullYear();
  const data = await rows(
    `SELECT o.kind AS kind,
            EXTRACT(MONTH FROM COALESCE(p.paid_at, p.created_at))::int AS month,
            COALESCE(SUM(p.amount_cents), 0)::bigint AS cents
     FROM bac_payment p
     JOIN bac_child_enr_registration r ON r.id = p.registration_id
     JOIN enr_offerings o ON o.id = r.offering_id
     WHERE p.status = 'paid'
       AND EXTRACT(YEAR FROM COALESCE(p.paid_at, p.created_at))::int = ?
       ${scopeFrag.sql}
     GROUP BY o.kind, month`,
    [y, ...scopeFrag.params],
  );
  data.forEach((r) => {
    const m = Number(r.month) - 1;
    if (m < 0 || m > 11 || !series[r.kind]) return;
    series[r.kind][m] = Math.round((Number(r.cents) || 0) / 100);
  });
  return { categories: DASHBOARD_CHART_CATEGORIES, months: DASHBOARD_MONTHS, series };
}

async function listAdminOfferings(filters = {}, scope = null) {
  const type = String(filters.type || "all");
  const status = String(filters.status || "all");
  const term = String(filters.term || "all");
  const sort = String(filters.sort || "title");
  const q = String(filters.q || "").trim().toLowerCase();
  const page = Math.max(1, Number(filters.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(filters.pageSize) || 8));

  const where = [`(o.status IS NULL OR o.status != 'archived')`];
  const params = [];

  // Coaches see only the programs they are assigned to.
  if (scope?.coachIds) {
    where.push(`o.id IN (SELECT offering_id FROM enr_offering_coaches WHERE coach_id = ANY(?))`);
    params.push(scope.coachIds);
  }

  if (type && type !== "all") {
    where.push(`o.kind = ?`);
    params.push(type);
  }
  if (status && status !== "all") {
    if (status === "full") {
      // No capacity model yet — treat as empty set rather than inventing rows.
      where.push(`1 = 0`);
    } else {
      where.push(`o.status = ?`);
      params.push(status);
    }
  }

  const orderBy =
    sort === "price"
      ? `COALESCE(o.fee_cents, 0) ASC, lower(o.title)`
      : sort === "start"
        ? `COALESCE(o.when_text, o.schedule_line, o.term_label, '') ASC, lower(o.title)`
        : `lower(o.title)`;

  const sql = `
    SELECT
      o.id,
      o.slug,
      o.kind,
      o.title,
      o.status,
      o.fee_cents AS feeCents,
      o.grades_text AS grades,
      o.term_label AS termLabel,
      o.when_text AS whenText,
      o.schedule_line AS scheduleLine,
      o.session_label AS sessionLabel,
      o.event_type_label AS eventTypeLabel,
      l.name AS locationName,
      l.city AS locationCity,
      (
        SELECT c.name
        FROM enr_offering_coaches oc
        JOIN enr_coaches c ON c.id = oc.coach_id
        WHERE oc.offering_id = o.id
        ORDER BY
          CASE oc.role WHEN 'lead' THEN 0 WHEN 'second' THEN 1 ELSE 2 END,
          oc.sort_order,
          oc.id
        LIMIT 1
      ) AS instructor
    FROM enr_offerings o
    LEFT JOIN enr_locations l ON l.id = o.location_id
    WHERE ${where.join(" AND ")}
    ORDER BY ${orderBy}
  `;

  const rawList = await rows(sql, params);
  const stats = await registrationStatsByOfferingIds(rawList.map((o) => o.id));

  let list = rawList.map((o) => {
    const meta = ADMIN_KIND_THEME[o.kind] || ADMIN_KIND_THEME.afterschool;
    const location = [o.locationName, o.locationCity].filter(Boolean).join(" · ") || "—";
    const schedulePrimary = o.whenText || o.scheduleLine || o.termLabel || "Schedule TBD";
    const scheduleSecondary = o.termLabel && o.termLabel !== o.whenText ? o.termLabel : o.sessionLabel || "";
    const st = stats.get(Number(o.id)) || { enrolled: 0, waitlist: 0, revenueCents: 0 };
    return {
      id: o.id,
      slug: o.slug,
      title: o.title,
      location,
      grades: o.grades || "",
      type: o.kind,
      // Type column = the enrichment type (Camp, Afterschool…); event_type_label is a sub-type
      // (Chess / Master / Strategy Games for camps) kept only for search.
      typeLabel: meta.label,
      subTypeLabel: o.eventTypeLabel || "",
      schedulePrimary,
      scheduleSecondary,
      enrolled: st.enrolled,
      capacity: 0,
      priceCents: o.feeCents != null ? Number(o.feeCents) : 0,
      status: o.status || "published",
      theme: meta.theme,
      piece: meta.piece,
      instructor: o.instructor || "",
      term: o.termLabel || "",
      publicHref: `/enrichment/${o.slug}`,
      // raw fields for term filter
      term_label: o.termLabel,
      when_text: o.whenText,
      schedule_line: o.scheduleLine,
      session_label: o.sessionLabel,
    };
  });

  if (term && term !== "all") {
    list = list.filter((r) => termMatchesFilter(term, r));
  }
  if (q) {
    list = list.filter((r) =>
      [r.title, r.location, r.instructor, r.grades, r.typeLabel, r.subTypeLabel, r.slug]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }

  const total = list.length;
  const pageRows = list.slice((page - 1) * pageSize, page * pageSize).map((r) => {
    const {
      term_label: _tl,
      when_text: _wt,
      schedule_line: _sl,
      session_label: _ss,
      ...rest
    } = r;
    return rest;
  });

  return {
    rows: pageRows,
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    counts: await getOfferingTypeCounts(scope),
    filters: { type, status, term, sort, q },
  };
}

function formatArchivedOn(value) {
  const raw = String(value || "").trim();
  if (!raw) return "—";
  const iso = raw.includes("T") ? raw : `${raw.replace(" ", "T")}Z`;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return raw.slice(0, 10);
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  });
}

async function archivedTypeCounts() {
  const r = await row(`
    SELECT
      COUNT(*) AS all_count,
      COALESCE(SUM(CASE WHEN kind = 'afterschool' THEN 1 ELSE 0 END), 0) AS count_afterschool,
      COALESCE(SUM(CASE WHEN kind = 'camp' THEN 1 ELSE 0 END), 0) AS count_camp,
      COALESCE(SUM(CASE WHEN kind = 'club' THEN 1 ELSE 0 END), 0) AS count_club,
      COALESCE(SUM(CASE WHEN kind = 'online' THEN 1 ELSE 0 END), 0) AS count_online,
      COALESCE(SUM(CASE WHEN kind = 'rising_star' THEN 1 ELSE 0 END), 0) AS count_risingstar,
      COALESCE(SUM(CASE WHEN kind = 'special' THEN 1 ELSE 0 END), 0) AS count_special,
      COALESCE(SUM(CASE WHEN kind = 'team' THEN 1 ELSE 0 END), 0) AS count_team
    FROM enr_offerings
    WHERE status = 'archived'
  `);
  return {
    all: Number(r?.all_count) || 0,
    afterschool: Number(r?.count_afterschool) || 0,
    camp: Number(r?.count_camp) || 0,
    club: Number(r?.count_club) || 0,
    online: Number(r?.count_online) || 0,
    rising_star: Number(r?.count_risingstar) || 0,
    special: Number(r?.count_special) || 0,
    team: Number(r?.count_team) || 0,
  };
}

/** Paginated admin list of offerings with status archived. */
async function listArchivedOfferings(filters = {}) {
  const type = String(filters.type || "all");
  const year = String(filters.year || "all");
  const sort = String(filters.sort || "recent");
  const q = String(filters.q || "").trim().toLowerCase();
  const page = Math.max(1, Number(filters.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(filters.pageSize) || 7));

  const where = [`o.status = 'archived'`];
  const params = [];
  if (type && type !== "all") {
    where.push(`o.kind = ?`);
    params.push(type);
  }

  const orderBy =
    sort === "title"
      ? `lower(o.title)`
      : `COALESCE(o.updated_at, o.created_at) DESC NULLS LAST, lower(o.title)`;

  const archivedRaw = await rows(
    `SELECT
       o.id,
       o.slug,
       o.kind,
       o.title,
       o.fee_cents AS feeCents,
       o.updated_at AS updatedAt,
       o.when_text AS whenText,
       o.schedule_line AS scheduleLine,
       o.term_label AS termLabel,
       o.event_type_label AS eventTypeLabel,
       l.name AS locationName,
       l.city AS locationCity
     FROM enr_offerings o
     LEFT JOIN enr_locations l ON l.id = o.location_id
     WHERE ${where.join(" AND ")}
     ORDER BY ${orderBy}`,
    params,
  );
  const archivedStats = await registrationStatsByOfferingIds(archivedRaw.map((o) => o.id));
  let list = archivedRaw.map((o) => {
    const meta = ADMIN_KIND_THEME[o.kind] || ADMIN_KIND_THEME.afterschool;
    const archivedRawAt = o.updatedAt || "";
    const st = archivedStats.get(Number(o.id)) || { enrolled: 0, waitlist: 0, revenueCents: 0 };
    return {
      id: o.id,
      slug: o.slug,
      title: o.title,
      location: [o.locationName, o.locationCity].filter(Boolean).join(" · ") || "—",
      type: o.kind,
      typeLabel: meta.label,
      ran: o.whenText || o.scheduleLine || o.termLabel || "—",
      archivedOn: formatArchivedOn(archivedRawAt),
      year: String(archivedRawAt).slice(0, 4),
      enrolled: st.enrolled,
      revenueCents: st.revenueCents,
      theme: meta.theme,
      piece: meta.piece,
      publicHref: `/enrichment/${o.slug}`,
    };
  });

  if (year && year !== "all") {
    list = list.filter((r) => r.year === year);
  }
  if (q) {
    list = list.filter((r) =>
      [r.title, r.location, r.typeLabel, r.slug, r.ran].join(" ").toLowerCase().includes(q),
    );
  }

  const total = list.length;
  const pageRows = list.slice((page - 1) * pageSize, page * pageSize).map(({ year: _year, ...rest }) => rest);

  return {
    rows: pageRows,
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    counts: await archivedTypeCounts(),
    filters: { type, year, sort, q },
  };
}

async function buildOfferingPageFallback(slug) {
  const o = await row(
    `SELECT o.*, l.name AS location_name, l.slug AS location_slug, l.city, l.address
     FROM enr_offerings o
     LEFT JOIN enr_locations l ON l.id = o.location_id
     WHERE o.slug = ? AND o.status = 'published'`,
    [slug],
  );
  if (!o) return null;

  const flyer = o.flyer_media_id
    ? await row(`SELECT url FROM enr_media WHERE id = ?`, [o.flyer_media_id])
    : null;

  const page = {
    slug: o.slug,
    pageKind: "program",
    sourceUrl: o.source_url,
    kicker: o.event_type_label || o.kind,
    title: o.title,
    intro: o.intro,
    notice: o.notice,
    highlight: {
      when: o.when_text || o.schedule_line,
      where: o.where_text || [o.location_name, o.city].filter(Boolean).join(" · "),
      cost: o.fee_text,
      detail: o.detail_text,
    },
    bodyHtml: o.blurb ? `<p>${String(o.blurb).replace(/\n\n/g, "</p><p>").replace(/\n/g, "<br>")}</p>` : undefined,
    paragraphs: o.blurb ? [o.blurb] : undefined,
    ctaLabel: o.cta_label || "Register",
    ctaHref: o.cta_href || "/login",
    links: flyer?.url ? [{ label: "Download flyer (PDF)", href: flyer.url }] : undefined,
  };

  return await attachLocationMedia(page, o.id);
}

const KIND_SECTION = {
  afterschool: "afterschool",
  camp: "camps",
  club: "clubs",
  online: "classes",
  team: "teams",
  rising_star: "rising-star",
  special: "clubs",
};

const KIND_LABEL = {
  afterschool: "Afterschool",
  camp: "Camp",
  club: "Club",
  online: "Online",
  team: "Team",
  rising_star: "Rising Star",
  special: "Special",
};

const VALID_KINDS = new Set(Object.keys(KIND_SECTION));

const CAMP_SEASONS = new Set(["spring", "summer", "fall", "winter"]);

/** Public page slug: one URL segment of letters, numbers, hyphen, underscore. */
const SLUG_PATTERN = /^[A-Za-z0-9_-]+$/;

function slugifyTitle(title) {
  return String(title || "")
    .replace(/['']/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "")
    .slice(0, 64);
}

function parseTimeInput(value) {
  const raw = String(value || "").trim();
  if (!raw) return { text: null, minutes: null };
  // Already display text
  if (/[ap]m/i.test(raw) && !raw.includes(":")) {
    return { text: raw, minutes: null };
  }
  const m = raw.match(/^(\d{1,2}):(\d{2})(?:\s*([AaPp][Mm]))?$/);
  if (!m) return { text: raw || null, minutes: null };
  let h = Number(m[1]);
  const min = Number(m[2]);
  const ampm = m[3] ? m[3].toUpperCase() : null;
  if (ampm) {
    if (ampm === "AM" && h === 12) h = 0;
    if (ampm === "PM" && h < 12) h += 12;
  }
  const minutes = h * 60 + min;
  const h12 = ((h + 11) % 12) + 1;
  const suffix = h >= 12 ? "PM" : "AM";
  const text = `${h12}:${String(min).padStart(2, "0")} ${suffix}`;
  return { text, minutes };
}

function feeTextFromCents(cents) {
  if (cents == null || cents === "") return null;
  const n = Number(cents);
  if (Number.isNaN(n)) return null;
  return `$${n / 100}`;
}

/**
 * The public calendar (/enrichment#calendar) reads enr_calendar_occurrences, one row per class day.
 * The seed filled it for imported programs; for programs saved in the admin we rebuild it here
 * from the offering's schedule (weekday + date range, minus no-class dates).
 * Only published offerings appear; anything else has its rows removed.
 */
async function syncCalendarOccurrences(db, offeringId, { status, slug }) {
  await db.prepare(`DELETE FROM enr_calendar_occurrences WHERE offering_id = ?`).run(offeringId);
  if (status !== "published") return 0;

  const o = await db
    .prepare(
      `SELECT o.kind, o.title, o.where_text AS whereText,
              l.name AS locationName, l.city AS locationCity
       FROM enr_offerings o LEFT JOIN enr_locations l ON l.id = o.location_id
       WHERE o.id = ?`,
    )
    .get(offeringId);
  const s = await db
    .prepare(
      `SELECT id, weekday, date_start AS dateStart, date_end AS dateEnd,
              start_time_text AS startText, end_time_text AS endText, start_minutes AS startMinutes
       FROM enr_schedules WHERE offering_id = ? ORDER BY id LIMIT 1`,
    )
    .get(offeringId);
  if (!o || !s || !/^\d{4}-\d{2}-\d{2}$/.test(s.dateStart || "")) return 0;

  const skip = new Set(
    (await db
      .prepare(`SELECT exception_date AS d FROM enr_schedule_exceptions WHERE schedule_id = ?`)
      .all(s.id))
      .map((e) => String(e.d).slice(0, 10)),
  );

  const toUtc = (iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  };
  const start = toUtc(s.dateStart);
  const end = /^\d{4}-\d{2}-\d{2}$/.test(s.dateEnd || "") ? toUtc(s.dateEnd) : start;
  const hasWeekday = s.weekday != null && Number.isInteger(Number(s.weekday));

  const dates = [];
  for (let d = new Date(start), guard = 0; d <= end && guard < 400; guard += 1) {
    const iso = d.toISOString().slice(0, 10);
    if ((!hasWeekday || d.getUTCDay() === Number(s.weekday)) && !skip.has(iso)) dates.push(iso);
    d.setUTCDate(d.getUTCDate() + 1);
  }

  const isAfterschool = o.kind === "afterschool";
  const title = isAfterschool ? o.locationName || o.title : o.title;
  const location = isAfterschool
    ? o.locationCity || o.locationName || ""
    : o.locationName || o.whereText || "";
  const timeLabel =
    s.startText && s.endText ? `${s.startText}–${s.endText}` : s.startText || "";
  const minutes = Number.isFinite(s.startMinutes) ? s.startMinutes : null;
  const timeOfDay =
    minutes == null ? null : minutes < 720 ? "morning" : minutes < 1020 ? "afternoon" : "evening";

  const insert = db.prepare(
    `INSERT INTO enr_calendar_occurrences
       (offering_id, occur_date, title, category, location_label, time_label,
        start_minutes, time_of_day, href)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT DO NOTHING`,
  );
  for (const date of dates) {
    await insert.run(
      offeringId,
      date,
      title,
      KIND_LABEL[o.kind] || "Afterschool",
      location,
      timeLabel,
      minutes,
      timeOfDay,
      `/enrichment/${slug}`,
    );
  }
  return dates.length;
}

function scheduleKindFor(kind) {
  if (kind === "camp") return "date_span";
  if (kind === "rising_star" || kind === "special") return "single";
  if (kind === "team") return "explicit";
  return "weekly";
}

async function replacePageChildren(db, pageId, payload) {
  await db.prepare(`DELETE FROM enr_page_paragraphs WHERE page_id = ?`).run(pageId);
  await db.prepare(`DELETE FROM enr_page_points WHERE page_id = ?`).run(pageId);
  await db.prepare(`DELETE FROM enr_page_faqs WHERE page_id = ?`).run(pageId);

  const bodyHtml = String(
    payload.bodyHtml != null
      ? payload.bodyHtml
      : Array.isArray(payload.paragraphs)
        ? payload.paragraphs.join("\n")
        : "",
  ).trim();
  if (bodyHtml) {
    await db.prepare(
      `INSERT INTO enr_page_paragraphs (page_id, body, sort_order) VALUES (?, ?, 0)`,
    ).run(pageId, bodyHtml);
  }

  const points = Array.isArray(payload.points) ? payload.points : [];
  const insertPoint = db.prepare(
    `INSERT INTO enr_page_points (page_id, body, sort_order) VALUES (?, ?, ?)`,
  );
  for (const [i, body] of points.entries()) {
    const text = String(body || "").trim();
    if (text) await insertPoint.run(pageId, text, i);
  }

  const faqs = Array.isArray(payload.faqs) ? payload.faqs : [];
  const insertFaq = db.prepare(
    `INSERT INTO enr_page_faqs (page_id, question, answer, sort_order) VALUES (?, ?, ?, ?)`,
  );
  for (const [i, f] of faqs.entries()) {
    const q = String(f?.q || "").trim();
    const a = String(f?.a || "").trim();
    if (!q || !a) continue;
    await insertFaq.run(pageId, q, a, i);
  }
}

const GRADE_OPTIONS = ["K", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"];
const GRADE_WORDS = {
  kindergarten: "K",
  first: "1",
  second: "2",
  third: "3",
  fourth: "4",
  fifth: "5",
  sixth: "6",
  seventh: "7",
  eighth: "8",
  ninth: "9",
  tenth: "10",
  eleventh: "11",
  twelfth: "12",
};

/** Grades K–12, in order. Accepts an array or a legacy text value such as "K–5". */
function normalizeGrades(value) {
  const selected = new Set();
  const text = Array.isArray(value) ? value.join(", ") : String(value || "");
  const add = (id) => {
    const key = String(id);
    if (GRADE_OPTIONS.includes(key)) selected.add(key);
  };
  const kRange = text.match(/\bK\s*[–-]\s*(\d{1,2})\b/i);
  if (kRange) {
    add("K");
    const end = Number(kRange[1]);
    for (let n = 1; n <= Math.min(12, end); n += 1) add(String(n));
  }
  const range = text.match(/\b(\d{1,2})\s*[–-]\s*(\d{1,2})\b/);
  if (range) {
    const start = Number(range[1]);
    const end = Number(range[2]);
    for (let n = Math.min(start, end); n <= Math.max(start, end); n += 1) add(String(n));
  }
  for (const part of text.split(/[,;/]+/)) {
    const token = part.trim().toLowerCase();
    if (!token) continue;
    if (token === "k" || token === "kindergarten") add("K");
    const num = token.match(/^(\d{1,2})(?:st|nd|rd|th)?(?:\s+grade)?$/);
    if (num) add(String(Number(num[1])));
    for (const [word, id] of Object.entries(GRADE_WORDS)) {
      if (token.includes(word)) add(id);
    }
  }
  return GRADE_OPTIONS.filter((grade) => selected.has(grade));
}

/**
 * Create or update an offering + primary schedule + public detail page.
 * Payload shape matches the admin Create Enrichment form.
 */
async function saveAdminOffering(payload = {}, { publish = false } = {}) {
  const db = getDb();
  const kind = String(payload.type || payload.kind || "afterschool");
  if (!VALID_KINDS.has(kind)) {
    const err = new Error(`Invalid enrichment type: ${kind}`);
    err.status = 400;
    throw err;
  }

  const title = String(payload.title || "").trim();
  if (!title) {
    const err = new Error("Title is required.");
    err.status = 400;
    throw err;
  }

  // Special events: duration in hours (blank = none). Validated before anything is written.
  let durationHours = null;
  if (kind === "special") {
    const rawDuration = String(payload.durationHours ?? "").trim();
    if (rawDuration) {
      const n = Number(rawDuration);
      if (!Number.isFinite(n) || n <= 0 || n > 99) {
        const err = new Error("Duration must be a number of hours greater than 0 (for example 1.5).");
        err.status = 400;
        throw err;
      }
      durationHours = Math.round(n * 100) / 100;
    }
  }

  let slug = String(payload.pageSlug || payload.slug || "").trim() || slugifyTitle(title);
  slug = slug.replace(/\s+/g, "");
  if (!slug) {
    const err = new Error("Page slug is required.");
    err.status = 400;
    throw err;
  }

  // Saving an archived program from the edit form must not silently un-archive it.
  const status = publish
    ? "published"
    : payload.status === "published"
      ? "published"
      : payload.status === "archived"
        ? "archived"
        : "draft";

  const sectionKey = KIND_SECTION[kind];
  const section = await row(`SELECT id FROM enr_sections WHERE section_key = ?`, [sectionKey]);
  const kicker = String(payload.kicker || KIND_LABEL[kind] || "").trim() || null;
  const intro = String(payload.intro || payload.shortDescription || "").trim() || null;
  const notice = String(payload.notice || "").trim() || null;
  const highlightWhen = String(payload.highlightWhen || "").trim() || null;
  const highlightWhere =
    String(payload.highlightWhere || payload.locationFull || "").trim() || null;
  const highlightDetail = String(payload.highlightDetail || "").trim() || null;
  const feeCents =
    payload.priceCents == null || payload.priceCents === ""
      ? null
      : Number(payload.priceCents);
  // Only rewrite early-bird settings when the form sent them, so a partial save cannot clear them.
  const earlyBird =
    payload.earlyBirdMode !== undefined ? parseEarlyBird(payload, feeCents) : null;
  const gradeList = normalizeGrades(payload.grades);
  const grades = gradeList.length ? gradeList.join(", ") : null;
  const ctaLabel = String(payload.ctaLabel || "Register").trim() || "Register";
  const ctaHref = String(payload.ctaHref || "/login").trim() || "/login";
  const bodyHtml = String(payload.bodyHtml || "").trim();
  const blurb =
    bodyHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() ||
    (Array.isArray(payload.paragraphs) ? payload.paragraphs : [])
      .map((p) => String(p || "").trim())
      .filter(Boolean)
      .join("\n\n");

  const start = parseTimeInput(payload.startTime);
  const end = parseTimeInput(payload.endTime);
  const meetingDays = Array.isArray(payload.meetingDays) ? payload.meetingDays : [];
  const weekday = meetingDays.length ? Number(meetingDays[0]) : null;
  const dateStart = String(payload.dateStart || "").trim() || null;
  const dateEnd = String(payload.dateEnd || "").trim() || null;
  const scheduleLine =
    [highlightWhen, start.text && end.text ? `${start.text}–${end.text}` : start.text]
      .filter(Boolean)
      .join(" · ") || null;

  // Specials: the offering row (used by the admin list and fallback pages) must show the schedule
  // that is actually stored in enr_schedules, so derive its text from the same dates and times.
  // The free-text "When" highlight is still kept for the public page (enr_pages.highlight_when).
  const storedScheduleText =
    kind === "special" && dateStart
      ? [
          formatFeaturedDates({ dateStart, dateEnd, weekday }),
          start.text && end.text ? `${start.text}–${end.text}` : start.text,
        ]
          .filter(Boolean)
          .join(" · ") || null
      : null;
  const whenText = storedScheduleText || highlightWhen;
  const offeringScheduleLine = storedScheduleText || scheduleLine;

  let locationId = null;
  if (payload.locationId != null && payload.locationId !== "") {
    const n = Number(payload.locationId);
    if (Number.isFinite(n) && n > 0 && (await row(`SELECT id FROM enr_locations WHERE id = ?`, [n]))) {
      locationId = n;
    }
  }

  const existingId = payload.id != null && payload.id !== "" ? Number(payload.id) : null;
  const existing =
    existingId && Number.isFinite(existingId)
      ? await row(`SELECT id, slug, fee_text, fee_cents FROM enr_offerings WHERE id = ?`, [existingId])
      : null;

  // Special, Camp, Club and Afterschool hide the "Cost" box in the admin form, so whatever it sends
  // back is just the text stored earlier. Tie the displayed fee to the Price field instead: re-derive
  // it whenever the price changes, and keep the stored text (it may be deliberate wording such as
  // "$50 Lecture + Simul (…)" or "$30 or $50") while the price is unchanged. Other types keep the typed Cost.
  const priceDrivenFee =
    kind === "special" || kind === "camp" || kind === "afterschool" || kind === "club";
  const priceUnchanged =
    existing && existing.fee_cents != null && feeCents === Number(existing.fee_cents);
  const highlightCost = priceDrivenFee
    ? priceUnchanged && existing.fee_text
      ? existing.fee_text
      : feeTextFromCents(feeCents)
    : String(payload.highlightCost || "").trim() || feeTextFromCents(payload.priceCents);

  // New or changed slugs must be a single URL segment. An unchanged legacy slug (e.g. camp/foo) is left alone.
  if (!SLUG_PATTERN.test(slug) && !(existing && existing.slug === slug)) {
    const err = new Error(
      "Page slug can only contain letters, numbers, hyphens (-) and underscores (_).",
    );
    err.status = 400;
    throw err;
  }

  return await db.tx(async (db) => {
    // Ensure slug uniqueness across offerings (and pages share the same slug).
    const slugOwner = await db.row(`SELECT id FROM enr_offerings WHERE slug = ?`, [slug]);
    if (slugOwner && (!existing || slugOwner.id !== existing.id)) {
      const err = new Error(`Slug "${slug}" is already in use.`);
      err.status = 409;
      throw err;
    }

    let offeringId;
    let priorNoClassDates = [];
    if (existing) {
      await db.prepare(
        `UPDATE enr_offerings SET
          slug = ?, kind = ?, title = ?, status = ?, section_id = ?,
          event_type_label = ?, intro = ?, notice = ?, blurb = ?,
          schedule_line = ?, when_text = ?, where_text = ?, detail_text = ?,
          fee_text = ?, fee_cents = ?, grades_text = ?,
          cta_label = ?, cta_href = ?, location_id = ?, updated_at = now()
         WHERE id = ?`,
      ).run(
        slug,
        kind,
        title,
        status,
        section?.id ?? null,
        kicker,
        intro,
        notice,
        blurb || null,
        offeringScheduleLine,
        whenText,
        highlightWhere,
        highlightDetail,
        highlightCost,
        feeCents,
        grades,
        ctaLabel,
        ctaHref,
        locationId,
        existing.id,
      );
      offeringId = existing.id;

      priorNoClassDates = (await db.rows(
        `SELECT e.exception_date AS exception_date
         FROM enr_schedule_exceptions e
         JOIN enr_schedules s ON s.id = e.schedule_id
         WHERE s.offering_id = ?
         ORDER BY e.exception_date`,
        [offeringId],
      )).map((e) => e.exception_date);

      // Replace primary schedule
      await db.prepare(`DELETE FROM enr_schedules WHERE offering_id = ?`).run(offeringId);
    } else {
      const result = await db
        .prepare(
          `INSERT INTO enr_offerings (
            slug, kind, title, status, section_id, event_type_label,
            intro, notice, blurb, schedule_line, when_text, where_text, detail_text,
            fee_text, fee_cents, grades_text, cta_label, cta_href, location_id, sort_order
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
        )
        .run(
          slug,
          kind,
          title,
          status,
          section?.id ?? null,
          kicker,
          intro,
          notice,
          blurb || null,
          offeringScheduleLine,
          whenText,
          highlightWhere,
          highlightDetail,
          highlightCost,
          feeCents,
          grades,
          ctaLabel,
          ctaHref,
          locationId,
        );
      offeringId = Number(result.lastInsertRowid);
    }

    const scheduleResult = await db.prepare(
      `INSERT INTO enr_schedules (
        offering_id, schedule_kind, weekday, date_start, date_end,
        timezone, start_time_text, end_time_text, start_minutes, end_minutes, sort_order
      ) VALUES (?, ?, ?, ?, ?, 'America/Los_Angeles', ?, ?, ?, ?, 0)`,
    ).run(
      offeringId,
      scheduleKindFor(kind),
      Number.isFinite(weekday) ? weekday : null,
      dateStart,
      dateEnd,
      start.text,
      end.text,
      start.minutes,
      end.minutes,
    );
    const scheduleId = Number(scheduleResult.lastInsertRowid);
    const noClassDates = Array.isArray(payload.noClassDates)
      ? payload.noClassDates
      : priorNoClassDates;
    if (scheduleId) {
      const insertException = db.prepare(
        `INSERT INTO enr_schedule_exceptions (schedule_id, exception_date)
         VALUES (?, ?)
         ON CONFLICT DO NOTHING`,
      );
      const seen = new Set();
      for (const raw of noClassDates) {
        const date = String(raw || "").slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || seen.has(date)) continue;
        seen.add(date);
        await insertException.run(scheduleId, date);
      }
    }

    await syncCalendarOccurrences(db, offeringId, { status, slug });

    // Cover image: only touch the column when the form sent a value (key or "" to clear).
    if (payload.coverImageKey !== undefined) {
      const coverKey = isValidCoverKey(payload.coverImageKey) ? payload.coverImageKey : null;
      await db.prepare(`UPDATE enr_offerings SET cover_image_key = ? WHERE id = ?`).run(
        coverKey,
        offeringId,
      );
    }

    // Afterschool only: "Registration directly with school" flag + note (note kept only when checked).
    if (kind !== "afterschool") {
      await db.prepare(
        `UPDATE enr_offerings SET register_with_school = FALSE, registration_details = NULL WHERE id = ?`,
      ).run(offeringId);
    } else if (payload.registerWithSchool !== undefined) {
      const withSchool = payload.registerWithSchool === true || payload.registerWithSchool === 1;
      const details = String(payload.registrationDetails || "").trim();
      await db.prepare(
        `UPDATE enr_offerings SET register_with_school = ?, registration_details = ? WHERE id = ?`,
      ).run(withSchool ? 1 : 0, withSchool && details ? details : null, offeringId);
    }

    // Any kind: promote on the home page's Special section.
    if (payload.promoteOnHome !== undefined) {
      const promote = payload.promoteOnHome === true || payload.promoteOnHome === 1;
      await db.prepare(`UPDATE enr_offerings SET promote_on_home = ? WHERE id = ?`).run(
        promote ? 1 : 0,
        offeringId,
      );
    }

    // Special only: duration in hours (blank clears it).
    if (kind !== "special") {
      await db.prepare(`UPDATE enr_offerings SET duration_hours = NULL WHERE id = ?`).run(offeringId);
    } else if (payload.durationHours !== undefined) {
      await db.prepare(`UPDATE enr_offerings SET duration_hours = ? WHERE id = ?`).run(
        durationHours,
        offeringId,
      );
    }

    if (earlyBird) {
      await db.prepare(
        `UPDATE enr_offerings SET
           early_bird_mode = ?, early_bird_cents = ?, early_bird_until = ?
         WHERE id = ?`,
      ).run(earlyBird.mode, earlyBird.cents, earlyBird.until, offeringId);
    }

    // Camp only: season (spring | summer | fall | winter), anything else clears it.
    if (kind !== "camp") {
      await db.prepare(`UPDATE enr_offerings SET camp_season = NULL WHERE id = ?`).run(offeringId);
    } else if (payload.campSeason !== undefined) {
      const season = String(payload.campSeason || "").trim().toLowerCase();
      await db.prepare(`UPDATE enr_offerings SET camp_season = ? WHERE id = ?`).run(
        CAMP_SEASONS.has(season) ? season : null,
        offeringId,
      );
    }

    if (payload.grades !== undefined) {
      await db.prepare(`DELETE FROM enr_offering_grades WHERE offering_id = ?`).run(offeringId);
      const insertGrade = db.prepare(
        `INSERT INTO enr_offering_grades (offering_id, grade_label, sort_order) VALUES (?, ?, ?)`,
      );
      for (const [i, label] of gradeList.entries()) {
        await insertGrade.run(offeringId, label, i);
      }
    }

    // Coach assignment: ordered list; 1st = lead, 2nd = second, 3rd = third, rest = coach.
    // `instructorIds` (array) is authoritative when present; legacy single `instructorId` still works.
    let coachIdsInput = null;
    if (Array.isArray(payload.instructorIds)) {
      coachIdsInput = payload.instructorIds;
    } else if (payload.instructorId != null && payload.instructorId !== "") {
      coachIdsInput = [payload.instructorId];
    }
    if (coachIdsInput) {
      const seen = new Set();
      const validIds = [];
      for (const raw of coachIdsInput) {
        const id = Number(raw);
        if (!Number.isFinite(id) || id <= 0 || seen.has(id)) continue;
        if (!(await db.row(`SELECT id FROM enr_coaches WHERE id = ?`, [id]))) continue;
        seen.add(id);
        validIds.push(id);
      }
      await db.prepare(`DELETE FROM enr_offering_coaches WHERE offering_id = ?`).run(offeringId);
      const roles = ["lead", "second", "third"];
      const insertCoach = db.prepare(
        `INSERT INTO enr_offering_coaches (offering_id, coach_id, role, sort_order)
         VALUES (?, ?, ?, ?)`,
      );
      for (const [i, coachId] of validIds.entries()) {
        await insertCoach.run(offeringId, coachId, roles[i] || "coach", i);
      }
    }

    // Eligible skill levels for any offering type. `skillLevelIds` (array) replaces the links; when
    // the form did not send it the existing links are kept.
    if (Array.isArray(payload.skillLevelIds)) {
      const wanted = new Set(payload.skillLevelIds.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0));
      const levels = wanted.size
        ? await db.rows(
            `SELECT id FROM enr_skill_levels WHERE is_active = TRUE AND id = ANY(?) ORDER BY sort_order, id`,
            [[...wanted]],
          )
        : [];
      await db.prepare(`DELETE FROM enr_offering_skill_levels WHERE offering_id = ?`).run(offeringId);
      const insertLevel = db.prepare(
        `INSERT INTO enr_offering_skill_levels (offering_id, skill_level_id, sort_order) VALUES (?, ?, ?)`,
      );
      // Stored in level order (New → Advanced II) so the derived "New / Beg / Int" text reads naturally.
      for (const [i, level] of levels.entries()) {
        await insertLevel.run(offeringId, level.id, i);
      }
    }

    let page = await db.row(`SELECT id FROM enr_pages WHERE offering_id = ?`, [offeringId]);
    if (!page) {
      page = await db.row(`SELECT id FROM enr_pages WHERE slug = ?`, [slug]);
    }

    if (page) {
      await db.prepare(
        `UPDATE enr_pages SET
          slug = ?, page_kind = 'program', offering_id = ?,
          kicker = ?, title = ?, intro = ?, notice = ?,
          highlight_when = ?, highlight_where = ?, highlight_cost = ?, highlight_detail = ?,
          cta_label = ?, cta_href = ?, is_published = ?, updated_at = now()
         WHERE id = ?`,
      ).run(
        slug,
        offeringId,
        kicker,
        title,
        intro,
        notice,
        highlightWhen,
        highlightWhere,
        highlightCost,
        highlightDetail,
        ctaLabel,
        ctaHref,
        status === "published" ? 1 : 0,
        page.id,
      );
      await replacePageChildren(db, page.id, payload);
    } else {
      const pageResult = await db
        .prepare(
          `INSERT INTO enr_pages (
            slug, page_kind, offering_id, kicker, title, intro, notice,
            highlight_when, highlight_where, highlight_cost, highlight_detail,
            cta_label, cta_href, is_published, sort_order
          ) VALUES (?, 'program', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
        )
        .run(
          slug,
          offeringId,
          kicker,
          title,
          intro,
          notice,
          highlightWhen,
          highlightWhere,
          highlightCost,
          highlightDetail,
          ctaLabel,
          ctaHref,
          status === "published" ? 1 : 0,
        );
      await replacePageChildren(db, Number(pageResult.lastInsertRowid), payload);
    }

    return {
      ok: true,
      id: offeringId,
      slug,
      status,
      publicHref: `/enrichment/${slug}`,
    };
  });

}

/** Hide a program from the public site: status archived, public page unpublished. */
async function archiveAdminOffering(id) {
  const offeringId = Number(id);
  if (!Number.isFinite(offeringId)) {
    const err = new Error("Invalid enrichment id");
    err.status = 400;
    throw err;
  }
  const existing = await row(`SELECT id, slug FROM enr_offerings WHERE id = ?`, [offeringId]);
  if (!existing) {
    const err = new Error("Offering not found");
    err.status = 404;
    throw err;
  }
  const db = getDb();
  await db.tx(async (db) => {
    await db.prepare(
      `UPDATE enr_offerings SET status = 'archived', updated_at = now() WHERE id = ?`,
    ).run(offeringId);
    await db.prepare(
      `UPDATE enr_pages SET is_published = FALSE, updated_at = now() WHERE offering_id = ?`,
    ).run(offeringId);
  });
  return { ok: true, id: offeringId, slug: existing.slug, status: "archived" };
}

/** Permanently remove an archived offering and its public page. */
async function deleteArchivedOffering(id) {
  const offeringId = Number(id);
  if (!Number.isFinite(offeringId)) {
    const err = new Error("Invalid enrichment id");
    err.status = 400;
    throw err;
  }
  const existing = await row(`SELECT id, slug, status, title FROM enr_offerings WHERE id = ?`, [offeringId]);
  if (!existing) {
    const err = new Error("Offering not found");
    err.status = 404;
    throw err;
  }
  if (existing.status !== "archived") {
    const err = new Error("Only archived programs can be deleted.");
    err.status = 400;
    throw err;
  }

  let registrationCount = 0;
  try {
    registrationCount =
      Number(
        (await row(`SELECT COUNT(*) AS n FROM bac_child_enr_registration WHERE offering_id = ?`, [offeringId]))?.n,
      ) || 0;
  } catch (err) {
    if (!/no such table/i.test(String(err.message || ""))) throw err;
  }
  if (registrationCount > 0) {
    const err = new Error("This program has registrations and cannot be deleted.");
    err.status = 409;
    throw err;
  }

  const db = getDb();
  await db.tx(async (db) => {
    await db.prepare(`DELETE FROM enr_pages WHERE offering_id = ?`).run(offeringId);
    const result = await db
      .prepare(`DELETE FROM enr_offerings WHERE id = ? AND status = 'archived'`)
      .run(offeringId);
    if (!result.changes) {
      const err = new Error("Offering not found");
      err.status = 404;
      throw err;
    }
  });

  return { ok: true, id: offeringId, slug: existing.slug };
}

/**
 * Full offering payload for admin edit form (Basic Info + Page tabs).
 */
async function getAdminOfferingById(id) {
  const offeringId = Number(id);
  if (!Number.isFinite(offeringId)) return null;

  const o = await row(
    `SELECT o.*,
            l.name AS location_name,
            l.school_name AS location_school,
            l.city AS location_city,
            l.address AS location_address
     FROM enr_offerings o
     LEFT JOIN enr_locations l ON l.id = o.location_id
     WHERE o.id = ?`,
    [offeringId],
  );
  if (!o) return null;

  const schedule = await row(
    `SELECT * FROM enr_schedules WHERE offering_id = ? ORDER BY id LIMIT 1`,
    [offeringId],
  );

  const page = (await row(
    `SELECT * FROM enr_pages WHERE offering_id = ? ORDER BY id LIMIT 1`,
    [offeringId],
  )) || (await row(`SELECT * FROM enr_pages WHERE slug = ? ORDER BY id LIMIT 1`, [o.slug]));

  const bodyHtml = page
    ? (await row(
        `SELECT body FROM enr_page_paragraphs WHERE page_id = ? ORDER BY sort_order, id LIMIT 1`,
        [page.id],
      ))?.body || ""
    : "";

  const coachRows = await rows(
    `SELECT c.id AS coachId, c.name AS coachName
     FROM enr_offering_coaches oc
     JOIN enr_coaches c ON c.id = oc.coach_id
     WHERE oc.offering_id = ?
     ORDER BY
       CASE oc.role WHEN 'lead' THEN 0 WHEN 'second' THEN 1 WHEN 'third' THEN 2 ELSE 3 END,
       oc.sort_order, oc.id`,
    [offeringId],
  );
  const leadCoach = coachRows[0] || null;

  const skillLevelRows = await rows(
    `SELECT s.id AS skillLevelId
     FROM enr_offering_skill_levels osl
     JOIN enr_skill_levels s ON s.id = osl.skill_level_id
     WHERE osl.offering_id = ?
     ORDER BY s.sort_order, s.id`,
    [offeringId],
  );

  const minutesToInput = (minutes, text) => {
    if (minutes != null && minutes !== "" && Number.isFinite(Number(minutes))) {
      const m = Number(minutes);
      const h = Math.floor(m / 60);
      const min = m % 60;
      return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
    }
    const raw = String(text || "").trim();
    const match = raw.match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
    if (!match) return "";
    let h = Number(match[1]);
    const min = Number(match[2]);
    const ap = (match[3] || "").toLowerCase();
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  };

  const locationFull = [o.location_address, o.location_name || o.location_school, o.location_city]
    .filter(Boolean)
    .join(", ") || o.where_text || "";

  const meta = ADMIN_KIND_THEME[o.kind] || ADMIN_KIND_THEME.afterschool;
  const highlightCost =
    page?.highlight_cost ||
    o.fee_text ||
    (o.fee_cents != null ? `$${Number(o.fee_cents) / 100}` : "");

  const storedGrades = (await rows(
    `SELECT grade_label FROM enr_offering_grades WHERE offering_id = ? ORDER BY sort_order, id`,
    [offeringId],
  )).map((g) => g.grade_label);

  const regMap = await registrationStatsByOfferingIds([offeringId]);
  const reg = regMap.get(offeringId) || { enrolled: 0, waitlist: 0, revenueCents: 0 };

  return {
    id: o.id,
    type: o.kind,
    typeLabel: o.event_type_label || meta.label,
    title: o.title || "",
    fullDescription: o.blurb || "",
    dateStart: schedule?.date_start || "",
    dateEnd: schedule?.date_end || "",
    meetingDays:
      schedule?.weekday != null && schedule.weekday !== ""
        ? [Number(schedule.weekday)]
        : [],
    startTime: minutesToInput(schedule?.start_minutes, schedule?.start_time_text),
    endTime: minutesToInput(schedule?.end_minutes, schedule?.end_time_text),
    noClassDates: schedule
      ? (await rows(
          `SELECT exception_date FROM enr_schedule_exceptions
           WHERE schedule_id = ? ORDER BY exception_date`,
          [schedule.id],
        )).map((e) => e.exception_date)
      : [],
    format: o.kind === "online" ? "online" : "in_person",
    locationFull,
    locationId: o.location_id || null,
    priceCents: o.fee_cents != null ? Number(o.fee_cents) : 0,
    earlyBirdMode: o.early_bird_mode === "manual" ? "manual" : "none",
    earlyBirdCents: o.early_bird_cents != null ? Number(o.early_bird_cents) : null,
    earlyBirdUntil: o.early_bird_until || "",
    campSeason: o.camp_season || "",
    durationHours: o.duration_hours != null ? String(o.duration_hours) : "",
    promoteOnHome: Number(o.promote_on_home) === 1,
    registerWithSchool: Number(o.register_with_school) === 1,
    registrationDetails: o.registration_details || "",
    capacity: 0,
    grades: normalizeGrades(storedGrades.length ? storedGrades : o.grades_text || ""),
    regOpens: "",
    regCloses: "",
    status: o.status || "draft",
    enableWaitlist: true,
    emailConfirmation: true,
    shortDescription: o.intro || page?.intro || "",
    skillLevelIds: skillLevelRows.map((s) => String(s.skillLevelId)),
    instructorIds: coachRows.map((c) => String(c.coachId)),
    instructorNames: coachRows.map((c) => c.coachName),
    instructorId: leadCoach?.coachId != null ? String(leadCoach.coachId) : "",
    instructorName: leadCoach?.coachName || "",
    coverName: o.cover_image_key ? o.cover_image_key.split("/").pop() : null,
    coverImageKey: o.cover_image_key || "",
    coverImageUrl: o.cover_image_key ? resolveAssetUrl(o.cover_image_key) : null,
    pageSlug: page?.slug || o.slug || "",
    kicker: page?.kicker || o.event_type_label || meta.label,
    intro: page?.intro || o.intro || "",
    notice: page?.notice || o.notice || "",
    highlightWhen: page?.highlight_when || o.when_text || o.schedule_line || "",
    highlightWhere: page?.highlight_where || o.where_text || o.location_name || "",
    highlightCost,
    highlightDetail: page?.highlight_detail || o.detail_text || "",
    ctaLabel: page?.cta_label || o.cta_label || "Register",
    ctaHref: page?.cta_href || o.cta_href || "/login",
    bodyHtml,
    publicHref: `/enrichment/${page?.slug || o.slug}`,
    theme: meta.theme,
    piece: meta.piece,
    enrolled: reg.enrolled,
    waitlist: reg.waitlist,
    revenueCents: reg.revenueCents,
    lastEdited: formatAdminLastEdited(o.updated_at),
    term: o.term_label || "",
  };
}

/**
 * Coach edit of a program they are assigned to. Coaches may change a program's content (text, schedule,
 * price, location, skill levels, cover image...) but never its structure, so the values below are forced
 * to what is already stored, whatever the client sends:
 *   type, publish status (cannot publish/unpublish/archive), page slug (public URL), coach assignments,
 *   and the home-page promotion flag.
 * The caller must already have checked that the program is assigned to the coach.
 */
async function saveCoachOffering(id, payload = {}) {
  const current = await getAdminOfferingById(id);
  if (!current || current.status === "archived") {
    const err = new Error("Program not found.");
    err.status = 404;
    throw err;
  }
  const safe = { ...payload, id: current.id };
  safe.type = current.type;
  delete safe.kind;
  safe.status = current.status;
  safe.pageSlug = current.pageSlug;
  safe.slug = current.pageSlug;
  delete safe.instructorIds; // coach assignments are admin-only
  delete safe.instructorId;
  delete safe.promoteOnHome;
  delete safe.publish;
  return saveAdminOffering(safe, { publish: current.status === "published" });
}

module.exports = {
  getEnrichmentHome,
  getEnrichmentPage,
  getEnrichmentCalendar,
  getOfferingTypeCounts,
  getAdminDashboardStats,
  getAdminEnrollmentsByMonth,
  getAdminPaymentsByMonth,
  listAdminOfferings,
  listArchivedOfferings,
  listAdminCoaches,
  listAdminSkillLevels,
  listAdminInstructors,
  getAdminInstructor,
  syncCalendarOccurrences,
  saveAdminInstructor,
  deactivateAdminInstructor,
  getPublicInstructor,
  getAdminOfferingById,
  listPageMeta,
  buildOfferingPageFallback,
  loadSchoolsMap,
  saveAdminOffering,
  saveCoachOffering,
  archiveAdminOffering,
  deleteArchivedOffering,
  LOCATION_KINDS,
  getAdminLocation,
  listAdminLocationsForMap,
  updateAdminLocation,
  createAdminLocation,
};
