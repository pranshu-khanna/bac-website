/**
 * Enrichment admin dashboard data stubs.
 * Each loader will eventually call the API → SQL against enr_* tables.
 * Until then, returns mock shapes matching the dashboard UI.
 */

import api from "../../axios";

function delay(ms = 80) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Distinct offering counts by calendar category (real SQL via API). */
export async function fetchOfferingTypeCounts() {
  const { data } = await api.get("/enrichment/admin/type-counts");
  return data;
}

/** Sidebar nav counts by offering kind / status (from enr_offerings). */
export async function fetchNavCounts() {
  try {
    const typeCounts = await fetchOfferingTypeCounts();
    return {
      all: 0,
      afterschool: 0,
      camp: 0,
      club: 0,
      online: 0,
      rising_star: 0,
      special: 0,
      team: 0,
      archived: 0,
      ...typeCounts,
    };
  } catch {
    await delay();
    return {
      all: 0,
      afterschool: 0,
      camp: 0,
      club: 0,
      online: 0,
      rising_star: 0,
      special: 0,
      team: 0,
      archived: 0,
    };
  }
}

/** Top summary tiles. */
export async function fetchDashboardStats() {
  // TODO SQL: aggregate active offerings, open registrations, enrolled students, archived.
  await delay();
  return [
    {
      id: "active",
      label: "Active Enrichments",
      value: 24,
      icon: "grid",
      trend: { dir: "up", pct: "+5%", note: "5% more than last term" },
    },
    {
      id: "registrations",
      label: "Open Registrations",
      value: 186,
      icon: "user",
      trend: { dir: "up", pct: "+15%", note: "Families signed up this month" },
    },
    {
      id: "students",
      label: "Students Enrolled",
      value: 412,
      icon: "users",
      trend: { dir: "up", pct: "+9%", note: "Across all enrichment types" },
    },
    {
      id: "archived",
      label: "Archived Offerings",
      value: 38,
      icon: "box",
      trend: { dir: "down", pct: "-2%", note: "Past offerings, restorable" },
    },
  ];
}

/** Stacked bar chart: enrollments by month × category. */
export async function fetchEnrollmentsByMonth() {
  // TODO SQL: monthly enrollment counts joined to offering kind (afterschool/club/online/camp).
  await delay();
  const categories = [
    { id: "afterschool", label: "Afterschool", color: "#2bb673" },
    { id: "club", label: "Club", color: "#3b82f6" },
    { id: "online", label: "Online", color: "#7dd3fc" },
    { id: "camp", label: "Camp", color: "#f59e0b" },
  ];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  // Relative stack heights matching the mock silhouette (0–100 scale per series).
  const series = {
    afterschool: [28, 32, 40, 48, 52, 45, 30, 35, 55, 62, 48, 42],
    club: [22, 24, 30, 35, 38, 34, 20, 22, 40, 48, 36, 30],
    online: [18, 20, 24, 28, 30, 26, 16, 18, 32, 38, 28, 24],
    camp: [8, 10, 12, 14, 16, 22, 48, 52, 18, 20, 14, 12],
  };
  return { categories, months, series };
}

/** Calendar markers for program start dates in a given YYYY-MM. */
export async function fetchStartDates(yearMonth = "2026-10") {
  // TODO SQL:
  // SELECT occur_date, category FROM enr_calendar_occurrences
  // WHERE occur_date LIKE ? || '%' GROUP BY occur_date, category;
  await delay();
  return {
    yearMonth,
    label: "October 2026",
    marks: {
      3: ["club"],
      10: ["afterschool"],
      18: ["online", "club"],
      20: ["afterschool", "camp", "online"],
      25: ["camp"],
      28: ["club"],
    },
  };
}

/** Stacked bar chart: payments (relative $) by month × category. */
export async function fetchPaymentsByMonth() {
  // TODO SQL: monthly payment totals joined to offering kind.
  await delay();
  const categories = [
    { id: "afterschool", label: "Afterschool", color: "#2bb673" },
    { id: "club", label: "Club", color: "#3b82f6" },
    { id: "online", label: "Online", color: "#7dd3fc" },
    { id: "camp", label: "Camp", color: "#f59e0b" },
  ];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  // Relative stack heights (0–100 scale per series) — camp peaks in summer.
  const series = {
    afterschool: [34, 38, 44, 50, 56, 42, 22, 26, 58, 64, 52, 46],
    club: [18, 20, 24, 28, 30, 26, 14, 16, 32, 36, 28, 22],
    online: [14, 16, 20, 22, 24, 20, 12, 14, 26, 30, 22, 18],
    camp: [6, 8, 10, 12, 14, 36, 62, 58, 16, 14, 10, 8],
  };
  return { categories, months, series };
}

/** Alerts / attention items. */
export async function fetchNeedsAttention() {
  // TODO SQL: capacity full, draft offerings, ended programs ready to archive.
  await delay();
  return [
    {
      id: "full-camp",
      severity: "danger",
      title: "Winter Break Camp is full",
      body: "42/42 — 5 families on the waitlist",
    },
    {
      id: "drafts",
      severity: "warn",
      title: "2 drafts not yet published",
      body: "Endgame Essentials, Spring Break Camp",
    },
    {
      id: "archive-club",
      severity: "info",
      title: "Fall Chess Club ended Oct 16",
      body: "Ready to archive",
      actionLabel: "Archive →",
    },
  ];
}

/** Load everything the dashboard needs in parallel. */
export async function fetchEnrichmentDashboard() {
  const [navCounts, stats, enrollments, payments, startDates, attention] = await Promise.all([
    fetchNavCounts(),
    fetchDashboardStats(),
    fetchEnrollmentsByMonth(),
    fetchPaymentsByMonth(),
    fetchStartDates("2026-10"),
    fetchNeedsAttention(),
  ]);
  return { navCounts, stats, enrollments, payments, startDates, attention };
}

/**
 * All Enrichments table rows.
 * TODO SQL (eventual):
 * SELECT o.id, o.slug, o.title, o.kind, o.status, o.fee_cents, o.grades_text,
 *        o.schedule_line, o.term_label,
 *        s.start_time_text, s.end_time_text (from enr_schedules),
 *        l.name AS location_name, l.school_name,
 *        s.date_start, s.date_end, s.weekday
 * FROM enr_offerings o
 * LEFT JOIN enr_locations l ON l.id = o.location_id
 * LEFT JOIN enr_schedules s ON s.offering_id = o.id
 * WHERE o.status IN ('published','draft', …)
 * ORDER BY s.date_start, o.title
 * LIMIT ? OFFSET ?;
 * Enrollment capacity will come from a future enrollments table.
 */
const STUB_ENRICHMENTS = [
  {
    id: 1,
    title: "Beginner Chess After-School Program",
    location: "Lincoln Elem.",
    grades: "Grades K–3",
    type: "afterschool",
    typeLabel: "Afterschool",
    schedulePrimary: "Mon & Wed · 3:30–4:30p",
    scheduleSecondary: "Oct 5 – Dec 18",
    enrolled: 18,
    capacity: 20,
    priceCents: 18500,
    status: "published",
    theme: "teal",
    piece: "knight",
    instructor: "Coach Rivera",
    term: "Fall 2026",
  },
  {
    id: 2,
    title: "Online Tactics Masterclass",
    location: "Live on Zoom",
    grades: "Ages 9–14",
    type: "online",
    typeLabel: "Online",
    schedulePrimary: "Sat · 10:00–11:00 AM",
    scheduleSecondary: "Nov 7 – Jan 16",
    enrolled: 34,
    capacity: 40,
    priceCents: 9900,
    status: "published",
    theme: "blue",
    piece: "queen",
    instructor: "Coach Patel",
    term: "Fall 2026",
  },
  {
    id: 3,
    title: "Winter Break Chess Camp",
    location: "Sunnyvale Community Center",
    grades: "Ages 6–12",
    type: "camp",
    typeLabel: "Camp",
    schedulePrimary: "Mon–Fri · 9 AM–3 PM",
    scheduleSecondary: "Dec 21 – Dec 24",
    enrolled: 42,
    capacity: 42,
    priceCents: 32000,
    status: "full",
    theme: "orange",
    piece: "king",
    instructor: "Coach Nguyen",
    term: "Winter 2026",
  },
  {
    id: 4,
    title: "San Jose Saturday Club",
    location: "San Jose · BAC Center",
    grades: "All levels",
    type: "club",
    typeLabel: "Club",
    schedulePrimary: "Sat · 9:30–11:30am",
    scheduleSecondary: "Sep 1 – Dec 31",
    enrolled: 28,
    capacity: 40,
    priceCents: 4000,
    status: "published",
    theme: "blue",
    piece: "knight",
    instructor: "Coach Kim",
    term: "Fall 2026",
  },
  {
    id: 5,
    title: "Endgame Essentials (Online)",
    location: "Live on Zoom",
    grades: "Ages 12+",
    type: "online",
    typeLabel: "Online",
    schedulePrimary: "Thu · 5:15–6:15 PM",
    scheduleSecondary: "Not scheduled",
    enrolled: 0,
    capacity: 30,
    priceCents: 12000,
    status: "draft",
    theme: "blue",
    piece: "queen",
    instructor: "Coach Alvarez",
    term: "Fall 2026",
  },
  {
    id: 6,
    title: "Intermediate After-School at Fairmeadow",
    location: "Fairmeadow Elem.",
    grades: "Grades 3–5",
    type: "afterschool",
    typeLabel: "Afterschool",
    schedulePrimary: "Tue · 2:45–3:45pm",
    scheduleSecondary: "Sep 9 – Dec 9",
    enrolled: 12,
    capacity: 16,
    priceCents: 27700,
    status: "published",
    theme: "teal",
    piece: "knight",
    instructor: "Coach Chen",
    term: "Fall 2026",
  },
  {
    id: 7,
    title: "Cupertino Sunday Club",
    location: "Cupertino · Community Hall",
    grades: "New–Intermediate",
    type: "club",
    typeLabel: "Club",
    schedulePrimary: "Sun · 5:00–7:00pm",
    scheduleSecondary: "Sep 1 – Dec 31",
    enrolled: 22,
    capacity: 35,
    priceCents: 3500,
    status: "published",
    theme: "blue",
    piece: "knight",
    instructor: "Coach Ortiz",
    term: "Fall 2026",
  },
  {
    id: 8,
    title: "Spring Break Chess Camp",
    location: "Palo Alto · UUCPA",
    grades: "Ages 6–14",
    type: "camp",
    typeLabel: "Camp",
    schedulePrimary: "Mon–Fri · 9 AM–1 PM",
    scheduleSecondary: "Mar 23 – Mar 27",
    enrolled: 0,
    capacity: 36,
    priceCents: 28000,
    status: "draft",
    theme: "orange",
    piece: "king",
    instructor: "Coach Lee",
    term: "Spring 2027",
  },
  {
    id: 9,
    title: "Rising Stars Practice",
    location: "Palo Alto · BAC Center",
    grades: "Rated 800+",
    type: "rising_star",
    typeLabel: "Rising Star",
    schedulePrimary: "Sun · 1:00–4:00pm",
    scheduleSecondary: "Oct 12 – Dec 14",
    enrolled: 16,
    capacity: 24,
    priceCents: 0,
    status: "published",
    theme: "purple",
    piece: "queen",
    instructor: "Coach Rivera",
    term: "Fall 2026",
  },
  {
    id: 10,
    title: "GM Simul Special Event",
    location: "San Jose · BAC Center",
    grades: "All levels",
    type: "special",
    typeLabel: "Special",
    schedulePrimary: "Sat · 2:00–5:00pm",
    scheduleSecondary: "Nov 15",
    enrolled: 20,
    capacity: 30,
    priceCents: 4500,
    status: "published",
    theme: "red",
    piece: "king",
    instructor: "Guest GM",
    term: "Fall 2026",
  },
  {
    id: 11,
    title: "Tournament Team",
    location: "Bay Area · Travel",
    grades: "Team members",
    type: "team",
    typeLabel: "Team",
    schedulePrimary: "As scheduled",
    scheduleSecondary: "Sep – Jun",
    enrolled: 12,
    capacity: 16,
    priceCents: 0,
    status: "published",
    theme: "sky",
    piece: "knight",
    instructor: "Coach Patel",
    term: "2026–27",
  },
];

/**
 * @param {{
 *   type?: "all"|"afterschool"|"camp"|"club"|"online"|"rising_star"|"special"|"team",
 *   status?: "all"|"published"|"full"|"draft",
 *   term?: string,
 *   sort?: "start"|"title"|"price",
 *   q?: string,
 *   page?: number,
 *   pageSize?: number,
 * }} filters
 */
export async function fetchEnrichmentsList(filters = {}) {
  const {
    type = "all",
    status = "all",
    term = "all",
    sort = "title",
    q = "",
    page = 1,
    pageSize = 8,
  } = filters;

  const { data } = await api.get("/enrichment/admin/offerings", {
    params: { type, status, term, sort, q, page, pageSize },
  });
  return data;
}

/** Single offering for archive modal / edit form (from enr_offerings + page). */
/** Upload a cover image to the asset store (local folder in dev, S3 in production). */
export async function uploadCoverImage(file) {
  const { data } = await api.post("/enrichment/admin/assets/cover", file, {
    headers: { "Content-Type": file.type },
    timeout: 60000,
  });
  return data; // { key, url }
}

export async function fetchEnrichmentById(id) {
  const { data } = await api.get(`/enrichment/admin/offerings/${id}`);
  return data;
}

/** What the signed-in user may do in the portal: { role: "admin" | "coach" }; rejects (403) if no access. */
export async function fetchEnrichmentAccess() {
  const { data } = await api.get("/enrichment/admin/access");
  return data;
}

/** Archive confirmation details. */
export async function fetchArchivePreview(id) {
  // TODO SQL: enrollment + payment counts for offering_id
  await delay();
  const row = await fetchEnrichmentById(id);
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    enrolled: row.enrolled,
    capacity: row.capacity,
    reasons: [
      "Camp has ended",
      "Low enrollment",
      "Duplicate offering",
      "Season complete",
      "Other",
    ],
    effects: [
      "Removed from the public website and search",
      "Registration closed — no new sign-ups",
      `All ${row.enrolled} registrations and payment records are kept`,
      "You can restore it at any time from Archived",
    ],
  };
}

/** Persist archive: offering status archived, public page unpublished. */
export async function archiveEnrichment({ id }) {
  const { data } = await api.post(`/enrichment/admin/offerings/${id}/archive`);
  return data;
}

/** Permanently delete an archived offering. */
export async function deleteArchivedEnrichment(id) {
  const { data } = await api.delete(`/enrichment/admin/offerings/${id}`);
  return data;
}

export async function fetchArchivedEnrichments(filters = {}) {
  const {
    type = "all",
    year = "all",
    sort = "recent",
    q = "",
    page = 1,
    pageSize = 7,
  } = filters;
  const { data } = await api.get("/enrichment/admin/offerings/archived", {
    params: { type, year, sort, q, page, pageSize },
  });
  return data;
}

export async function restoreArchivedEnrichment(id) {
  // TODO SQL: UPDATE enr_offerings SET status = 'draft' WHERE id = ?
  await delay(100);
  return { ok: true, id, status: "draft" };
}

export async function duplicateArchivedEnrichment(id) {
  // TODO SQL: INSERT INTO enr_offerings … SELECT … WHERE id = ?
  await delay(100);
  return { ok: true, sourceId: id, newId: Date.now() };
}

/** Create-form option catalogs. */
export async function fetchEnrichmentFormOptions() {
  let instructors = [];
  try {
    const { data } = await api.get("/enrichment/admin/coaches");
    instructors = (data?.coaches || []).map((c) => ({ id: String(c.id), name: c.name }));
  } catch {
    instructors = [];
  }
  let skillLevels = [];
  try {
    const { data } = await api.get("/enrichment/admin/skill-levels");
    skillLevels = (data?.levels || []).map((l) => ({ id: String(l.id), name: l.name }));
  } catch {
    skillLevels = [];
  }
  return {
    types: [
      { id: "afterschool", label: "Afterschool", hint: "At a school" },
      { id: "camp", label: "Camp", hint: "Multi-day" },
      { id: "club", label: "Club", hint: "Recurring" },
      { id: "online", label: "Online", hint: "Live remote" },
      { id: "rising_star", label: "Rising Star", hint: "Practice event" },
      { id: "special", label: "Special", hint: "One-off / simul" },
      { id: "team", label: "Team", hint: "Tournament team" },
    ],
    instructors,
    skillLevels,
    formats: [
      { id: "in_person", label: "In person" },
      { id: "online", label: "Online (Zoom)" },
      { id: "hybrid", label: "Hybrid" },
    ],
    statuses: [
      { id: "draft", label: "Draft" },
      { id: "published", label: "Published" },
    ],
  };
}

export async function saveEnrichmentDraft(payload) {
  if (payload?.id) {
    const { data } = await api.put(`/enrichment/admin/offerings/${payload.id}`, {
      ...payload,
      status: "draft",
      publish: false,
    });
    return data;
  }
  const { data } = await api.post("/enrichment/admin/offerings/draft", payload);
  return data;
}

export async function publishEnrichment(payload) {
  if (payload?.id) {
    const { data } = await api.put(`/enrichment/admin/offerings/${payload.id}`, {
      ...payload,
      status: "published",
      publish: true,
    });
    return data;
  }
  const { data } = await api.post("/enrichment/admin/offerings/publish", payload);
  return data;
}

/* —— Instructors (enr_coaches + assignments) —— */

export const INSTRUCTOR_SPECIALTIES = [
  "Beginners",
  "Tactics",
  "Openings",
  "Endgames",
  "Tournament prep",
  "Girls chess",
  "Youth (K-5)",
  "Teens",
];

export const INSTRUCTOR_TEACH_TYPES = [
  { id: "afterschool", label: "Afterschool" },
  { id: "camp", label: "Camp" },
  { id: "club", label: "Club" },
  { id: "online", label: "Online" },
  { id: "rising_star", label: "Rising Star" },
  { id: "special", label: "Special" },
  { id: "team", label: "Team" },
];

export async function fetchInstructors(filters = {}) {
  const { data } = await api.get("/enrichment/admin/instructors", { params: filters });
  return data;
}

export async function fetchInstructorById(id) {
  const { data } = await api.get(`/enrichment/admin/instructors/${id}`);
  return data;
}

export async function createInstructor(payload) {
  const { data } = await api.post("/enrichment/admin/instructors", payload);
  return data;
}

export async function updateInstructor(id, payload) {
  const { data } = await api.put(`/enrichment/admin/instructors/${id}`, payload);
  return data;
}

export async function deactivateInstructor(id) {
  const { data } = await api.post(`/enrichment/admin/instructors/${id}/deactivate`);
  return data;
}

/** Upload an instructor photo (local asset folder in dev, S3 in production). */
export async function uploadInstructorPhoto(file) {
  const { data } = await api.post("/enrichment/admin/assets/coach-photo", file, {
    headers: { "Content-Type": file.type },
    timeout: 60000,
  });
  return data; // { key, url }
}

/** Public URL of an instructor's profile page, e.g. /enrichment/coach/alan.hung */
export function instructorProfilePath(row) {
  return `/enrichment/coach/${encodeURIComponent(row.slug || row.id)}`;
}
