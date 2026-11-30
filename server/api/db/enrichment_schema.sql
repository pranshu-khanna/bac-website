-- =============================================================================
-- BAC Enrichment content schema (SQLite)
-- =============================================================================
-- Target: same SQLite DB as auth (server/api/data/auth.sqlite) via better-sqlite3.
-- Purpose: replace static JS modules (enrichmentData, enrichmentSchools,
--          enrichmentPages, enrichmentMirroredPages) with relational data while
--          keeping the current enrichment UI sections unchanged.
--
-- Design notes:
--   * Auth tables (users, sessions, …) are left untouched.
--   * Home hero / stats / pillars / featured / resources / contact / FAQ, and
--     section FAQs/links, stay in enrichmentData.js (not modeled as tables).
--   * Display-oriented fee/schedule strings are kept (UI uses them today) AND
--     structured date/time columns live on enr_schedules so the calendar can
--     be derived without parsing free text.
--   * Calendar day cells are optionally materialized in enr_calendar_occurrences;
--     they can also be expanded at read time from schedule rules.
--   * All "href" fields store site-relative paths (/enrichment/…) or absolute URLs.
--
-- Apply with:
--   sqlite3 server/api/data/auth.sqlite < server/api/db/enrichment_schema.sql
-- =============================================================================

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------------
-- Shared: venues / campuses / online placeholder
-- Replaces: enrichmentSchools.campuses geo fields, camps.locations, club venues
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS enr_locations (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  slug          TEXT    NOT NULL UNIQUE,           -- Stable key, e.g. challenger-shawnee, palo-alto-uucpa
  kind          TEXT    NOT NULL
                        CHECK (kind IN (
                          'school_campus',  -- Afterschool campus on the Find-a-school map
                          'camp_venue',     -- Holiday/summer camp site
                          'club_venue',     -- Weekly drop-in club site
                          'office',         -- BAC office / general venue
                          'online',         -- Virtual (Zoom / ChessKid)
                          'other'
                        )),                        -- Location category for filtering/maps
  name          TEXT    NOT NULL,                  -- Display name (campus or venue short name)
  school_name   TEXT,                              -- Full school/organization name when distinct from name
  city          TEXT,                              -- City label shown in lists/maps
  address       TEXT,                              -- Street address when known (nullable today for many schools)
  lat           REAL,                              -- Latitude for OSM/Google Maps pins
  lng           REAL,                              -- Longitude for OSM/Google Maps pins
  map_x         REAL,                              -- Optional stylized camps-map pin X (0–100 UI coords)
  map_y         REAL,                              -- Optional stylized camps-map pin Y (0–100 UI coords)
  geo_query     TEXT,                              -- Fallback search string for maps when lat/lng missing
  notes         TEXT,                              -- Internal/admin notes (not shown on site)
  is_active     INTEGER NOT NULL DEFAULT 1,         -- 1 = show on site maps/lists; 0 = hide without delete
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')), -- Row creation time (UTC)
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))  -- Last update time (UTC)
);

CREATE INDEX IF NOT EXISTS idx_enr_locations_kind ON enr_locations(kind);
CREATE INDEX IF NOT EXISTS idx_enr_locations_city ON enr_locations(city);

-- ---------------------------------------------------------------------------
-- Shared: coaches / staff
-- Replaces: program.coaches[], mirrored Lead/Second/Third Coach, pages.coaches
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS enr_coaches (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  name          TEXT    NOT NULL,                  -- Coach display name
  profile_href  TEXT,                              -- Optional bio/profile URL on enrichment pages
  email         TEXT,                              -- Optional contact (admin use)
  bio           TEXT,                              -- Optional short bio for coaches directory
  sort_order    INTEGER NOT NULL DEFAULT 0,         -- Display order on /enrichment/coaches
  is_active     INTEGER NOT NULL DEFAULT 1,         -- 1 = listed; 0 = inactive
  title         TEXT,                              -- Role, e.g. "Lead Coach"
  phone         TEXT,                              -- Optional contact (admin use)
  uscf_rating   INTEGER,                           -- Optional USCF rating
  specialties   TEXT,                              -- JSON array of specialty tags
  can_teach     TEXT,                              -- JSON array of offering kinds (NULL = derive from assignments)
  photo_key     TEXT,                              -- Asset-store key, e.g. coach-photos/<uuid>.jpg
  show_public   INTEGER NOT NULL DEFAULT 1,         -- 1 = public profile page + coaches directory
  background_verified INTEGER NOT NULL DEFAULT 0,   -- Admin flag
  slug          TEXT,                              -- Public URL slug, e.g. alan.hung (/enrichment/coach/alan.hung)
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')), -- Row creation time
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))  -- Last update time
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_enr_coaches_name ON enr_coaches(name COLLATE NOCASE);

-- ---------------------------------------------------------------------------
-- Shared: flyers, policies PDFs, images
-- Replaces: flyerHref, Policies PDF, other file links
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS enr_media (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  kind          TEXT    NOT NULL
                        CHECK (kind IN ('flyer', 'policy', 'image', 'other')), -- Asset type
  title         TEXT,                              -- Human label, e.g. "Fall 2026 flyer"
  url           TEXT    NOT NULL,                  -- Absolute or site-relative URL to the file
  mime_type     TEXT,                              -- Optional MIME, e.g. application/pdf
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')) -- Upload/record time
);

-- ---------------------------------------------------------------------------
-- Section shells (Classes, Camps, Afterschool, Clubs, Teams, Rising Star)
-- Replaces: enrichmentData.classes|camps|afterschool|clubs|teams|risingStar meta
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS enr_sections (
  id              INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  section_key     TEXT    NOT NULL UNIQUE,          -- Stable key matching UI anchors (#classes, …)
  kicker          TEXT,                              -- Small label above section title
  title           TEXT    NOT NULL,                  -- Section H2 title
  intro           TEXT,                              -- Lead paragraph
  notice          TEXT,                              -- Banner/notice strip (term still open, etc.)
  cta_label       TEXT,                              -- Optional section CTA label
  cta_href        TEXT,                              -- Optional section CTA href
  schools_heading TEXT,                              -- Afterschool-only: map list heading
  schools_intro   TEXT,                              -- Afterschool-only: map intro copy
  lunchtime_title TEXT,                              -- Afterschool-only: lunchtime card title
  lunchtime_body  TEXT,                              -- Afterschool-only: lunchtime card body
  lunchtime_href  TEXT,                              -- Afterschool-only: lunchtime card link
  highlight_when  TEXT,                              -- Teams/Rising Star highlight.when
  highlight_where TEXT,                              -- Teams/Rising Star highlight.where
  highlight_cost  TEXT,                              -- Teams/Rising Star highlight.cost
  highlight_detail TEXT,                             -- Optional extra highlight line
  sort_order      INTEGER NOT NULL DEFAULT 0,         -- Order among sections if needed
  is_published    INTEGER NOT NULL DEFAULT 1,         -- 1 = visible on /enrichment
  updated_at      TEXT    NOT NULL DEFAULT (datetime('now')) -- Last edit time
);

CREATE TABLE IF NOT EXISTS enr_section_points (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  section_id    INTEGER NOT NULL REFERENCES enr_sections(id) ON DELETE CASCADE, -- Parent section
  body          TEXT    NOT NULL,                  -- Bullet text (may embed meeting dates for teams)
  sort_order    INTEGER NOT NULL DEFAULT 0         -- Bullet order
);

CREATE INDEX IF NOT EXISTS idx_enr_section_points_section ON enr_section_points(section_id);

CREATE TABLE IF NOT EXISTS enr_section_free_events (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  section_id    INTEGER NOT NULL REFERENCES enr_sections(id) ON DELETE CASCADE, -- Typically teams
  body          TEXT    NOT NULL,                  -- Free-event blurb line
  sort_order    INTEGER NOT NULL DEFAULT 0         -- Display order
);

-- ---------------------------------------------------------------------------
-- Skill levels (shared catalog for online classes, clubs, camps, etc.)
-- Five canonical levels (1–5). Offerings link via enr_offering_skill_levels.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS enr_skill_levels (
  id              INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  slug            TEXT    NOT NULL UNIQUE,           -- Short label: New, Beg, Int, Adv I, Adv II
  level_code      TEXT    NOT NULL UNIQUE,           -- Canonical code "1" … "5"
  name            TEXT    NOT NULL,                  -- Display name: New, Beginner, Intermediate, Advanced I, Advanced II
  detail          TEXT,                              -- Placement description for parents/coaches
  uscf_low        INTEGER NOT NULL DEFAULT 0,         -- Inclusive USCF rating floor for this band
  uscf_high       INTEGER NOT NULL DEFAULT 0,         -- Inclusive USCF rating ceiling for this band
  chess_kid_low   INTEGER NOT NULL DEFAULT 0,         -- Inclusive ChessKid rating floor for this band
  chess_kid_high  INTEGER NOT NULL DEFAULT 0,         -- Inclusive ChessKid rating ceiling for this band
  audience        TEXT    NOT NULL DEFAULT 'general'
                          CHECK (audience IN (
                            'online',
                            'club',
                            'camp',
                            'general'
                          )),                        -- Optional UI audience hint (all five use general)
  sort_order      INTEGER NOT NULL DEFAULT 0,         -- Display order (1→5)
  is_active       INTEGER NOT NULL DEFAULT 1          -- 1 = available to assign; 0 = retired
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_enr_skill_levels_code
  ON enr_skill_levels(level_code);

-- ---------------------------------------------------------------------------
-- Core offering (any registerable / listable program)
-- Replaces: afterschool programs, camp slots, club rows, online sessions,
--           team program, rising star, simul/special events
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS enr_offerings (
  id                INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  slug              TEXT    NOT NULL UNIQUE,          -- URL slug (ChallengerShawnee26Fall, camp/…, event/…)
  kind              TEXT    NOT NULL
                            CHECK (kind IN (
                              'afterschool',   -- On-campus school term program
                              'camp',          -- Camp time slot (child of a camp session)
                              'club',          -- Weekly drop-in club
                              'online',        -- Live Zoom/ChessKid class term
                              'team',          -- Tournament team season
                              'rising_star',   -- Practice tournament event
                              'special'        -- Simul / one-off special
                            )),                        -- Offering type → drives UI + calendar category
  title             TEXT    NOT NULL,                  -- Public title
  status            TEXT    NOT NULL DEFAULT 'published'
                            CHECK (status IN ('draft', 'published', 'archived')), -- Visibility
  location_id       INTEGER REFERENCES enr_locations(id) ON DELETE SET NULL, -- Primary venue/campus
  section_id        INTEGER REFERENCES enr_sections(id) ON DELETE SET NULL, -- Owning home section (optional)
  event_type_label  TEXT,                              -- Mirrored "Event Type" (Afterschool, ONLINE, …)
  term_label        TEXT,                              -- Term display (Fall 2026, Track A5, …)
  intro             TEXT,                              -- Short intro under title on detail page
  notice            TEXT,                              -- Detail-page notice banner
  blurb             TEXT,                              -- Long description / paragraphs source
  schedule_line     TEXT,                              -- Human schedule line for cards (THURSDAYS @ 3:15–3:55 PM)
  when_text         TEXT,                              -- Free-text when for highlights/cards
  where_text        TEXT,                              -- Free-text where override (else location name)
  detail_text       TEXT,                              -- Extra highlight.detail line
  fee_text          TEXT,                              -- Display fee ("$277", "$15 drop-in", …)
  fee_cents         INTEGER,                           -- Optional numeric fee in cents for sorting/filter
  room              TEXT,                              -- Room / meeting place at venue
  grades_text       TEXT,                              -- Display grades string or JSON array serialized
  rating_bucket     TEXT,                              -- Calendar filter bucket (All levels, Beginner, …)
  -- Levels display is derived: enr_offering_skill_levels → enr_skill_levels.slug joined with "/"
  time_slot_label   TEXT,                              -- Camp slot label (9AM–1PM)
  camp_type         TEXT,                              -- Chess | Master | Strategy Games (camps)
  duration_hours    REAL CHECK (duration_hours IS NULL OR (duration_hours > 0 AND duration_hours <= 99)), -- Special only: length of the event in hours (1.5 = 90 min)
  promote_on_home   INTEGER NOT NULL DEFAULT 0 CHECK (promote_on_home IN (0, 1)), -- Any kind: 1 = show in the Special section on the home page
  camp_season       TEXT CHECK (camp_season IN ('spring', 'summer', 'fall', 'winter') OR camp_season IS NULL), -- Camps only: season (NULL = none)
  register_href     TEXT,                              -- Legacy/homeroom/PayPal registration URL
  source_url        TEXT,                              -- Original enrichment.bayareachess.com URL
  flyer_media_id    INTEGER REFERENCES enr_media(id) ON DELETE SET NULL, -- Flyer PDF
  cover_image_key   TEXT,                              -- Cover image object key under the asset-store root (offering-covers/<uuid>.jpg)
  register_with_school INTEGER NOT NULL DEFAULT 0 CHECK (register_with_school IN (0, 1)), -- Afterschool: 1 = families register directly with the school
  registration_details TEXT,                           -- Afterschool: how to register with the school (only kept when register_with_school = 1)
  cta_label         TEXT,                              -- Detail CTA label (Register, Apply, Details)
  cta_href          TEXT,                              -- Detail CTA href (often /login)
  is_current_term   INTEGER NOT NULL DEFAULT 0,         -- Online: show under currentSessions
  is_upcoming_term  INTEGER NOT NULL DEFAULT 0,         -- Online: show under upcomingSessions
  session_label     TEXT,                              -- Online list label (Wednesdays — Beginner…)
  sort_order        INTEGER NOT NULL DEFAULT 0,         -- Manual ordering within kind/location
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')), -- Created
  updated_at        TEXT    NOT NULL DEFAULT (datetime('now'))  -- Updated
);

CREATE INDEX IF NOT EXISTS idx_enr_offerings_kind ON enr_offerings(kind);
CREATE INDEX IF NOT EXISTS idx_enr_offerings_location ON enr_offerings(location_id);
CREATE INDEX IF NOT EXISTS idx_enr_offerings_status ON enr_offerings(status);

-- Grades as normalized rows when a program lists multiple grade bands
CREATE TABLE IF NOT EXISTS enr_offering_grades (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  offering_id   INTEGER NOT NULL REFERENCES enr_offerings(id) ON DELETE CASCADE, -- Parent offering
  grade_label   TEXT    NOT NULL,                  -- e.g. "First Grade", "1st–8th"
  sort_order    INTEGER NOT NULL DEFAULT 0         -- Order
);

CREATE INDEX IF NOT EXISTS idx_enr_offering_grades_offering ON enr_offering_grades(offering_id);

-- Offering ↔ skill level (many-to-many)
-- Example: San Jose Saturday club → New + Beginner + Intermediate
-- Example: Online Thursday class → Absolute Beginner + Beginner (levels 1–1.5)
CREATE TABLE IF NOT EXISTS enr_offering_skill_levels (
  id              INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  offering_id     INTEGER NOT NULL REFERENCES enr_offerings(id) ON DELETE CASCADE, -- Program/club/class
  skill_level_id  INTEGER NOT NULL REFERENCES enr_skill_levels(id) ON DELETE CASCADE, -- Eligible skill level
  sort_order      INTEGER NOT NULL DEFAULT 0,         -- Order when rendering Levels list
  UNIQUE (offering_id, skill_level_id)
);

CREATE INDEX IF NOT EXISTS idx_enr_offering_skill_levels_offering
  ON enr_offering_skill_levels(offering_id);
CREATE INDEX IF NOT EXISTS idx_enr_offering_skill_levels_skill
  ON enr_offering_skill_levels(skill_level_id);

-- Coach assignments (Lead / Second / Third / unnamed list)
CREATE TABLE IF NOT EXISTS enr_offering_coaches (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  offering_id   INTEGER NOT NULL REFERENCES enr_offerings(id) ON DELETE CASCADE, -- Parent offering
  coach_id      INTEGER NOT NULL REFERENCES enr_coaches(id) ON DELETE CASCADE, -- Coach
  role          TEXT    NOT NULL DEFAULT 'coach'
                        CHECK (role IN ('lead', 'second', 'third', 'coach')), -- Role label for detail fields
  sort_order    INTEGER NOT NULL DEFAULT 0,         -- Display order
  UNIQUE (offering_id, coach_id, role)
);

CREATE INDEX IF NOT EXISTS idx_enr_offering_coaches_offering ON enr_offering_coaches(offering_id);

-- ---------------------------------------------------------------------------
-- Schedule rules (recurrence) — source of truth for calendar expansion
-- Replaces: days[] + start/end dates; club weekly rows; online label ranges;
--           camp date spans; team meeting date lists; rising star single date
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS enr_schedules (
  id              INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  offering_id     INTEGER NOT NULL REFERENCES enr_offerings(id) ON DELETE CASCADE, -- Parent offering
  schedule_kind   TEXT    NOT NULL
                          CHECK (schedule_kind IN (
                            'weekly',       -- Afterschool / club / online: weekday between date_start–date_end
                            'date_span',    -- Camps: every calendar day from date_start–date_end
                            'explicit',     -- Team / special: only listed exception? No — use enr_schedule_dates
                            'single'        -- One-off date (Rising Star, simul)
                          )),                        -- How calendar occurrences are generated
  weekday         INTEGER,                           -- 0=Sun … 6=Sat for weekly rules (nullable otherwise)
  date_start      TEXT,                              -- Inclusive start YYYY-MM-DD
  date_end        TEXT,                              -- Inclusive end YYYY-MM-DD
  season_start    TEXT,                              -- Optional season window override (clubs Sep–Dec)
  season_end      TEXT,                              -- Optional season window override
  timezone        TEXT    NOT NULL DEFAULT 'America/Los_Angeles', -- IANA TZ for display/expansion
  note            TEXT,                              -- scheduleNote / Off dates prose leftover
  start_time_text TEXT,                              -- Display start time (3:15 PM)
  end_time_text   TEXT,                              -- Display end time (3:55 PM)
  start_minutes   INTEGER,                           -- Minutes from midnight for calendar sort/filter
  end_minutes     INTEGER,                           -- Minutes from midnight (end)
  sort_order      INTEGER NOT NULL DEFAULT 0         -- If multiple rules per offering
);

CREATE INDEX IF NOT EXISTS idx_enr_schedules_offering ON enr_schedules(offering_id);

-- Explicit meeting dates (team Saturdays, or overrides)
CREATE TABLE IF NOT EXISTS enr_schedule_dates (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  schedule_id   INTEGER NOT NULL REFERENCES enr_schedules(id) ON DELETE CASCADE, -- Parent rule
  meet_date     TEXT    NOT NULL,                  -- YYYY-MM-DD meeting date
  UNIQUE (schedule_id, meet_date)
);

CREATE INDEX IF NOT EXISTS idx_enr_schedule_dates_schedule ON enr_schedule_dates(schedule_id);

-- No-class / off dates (afterschool noClassDates, club Off: …)
CREATE TABLE IF NOT EXISTS enr_schedule_exceptions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  schedule_id   INTEGER NOT NULL REFERENCES enr_schedules(id) ON DELETE CASCADE, -- Parent rule
  exception_date TEXT   NOT NULL,                  -- YYYY-MM-DD skipped occurrence
  reason        TEXT,                              -- Optional reason (holiday, etc.)
  UNIQUE (schedule_id, exception_date)
);

CREATE INDEX IF NOT EXISTS idx_enr_schedule_exceptions_schedule ON enr_schedule_exceptions(schedule_id);

-- ---------------------------------------------------------------------------
-- Camps hierarchy: venue → session (Thanksgiving week) → slot offering
-- Replaces: enrichmentData.camps.locations[].sessions[].slots[]
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS enr_camp_sessions (
  id              INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  location_id     INTEGER NOT NULL REFERENCES enr_locations(id) ON DELETE CASCADE, -- Camp venue
  when_label      TEXT    NOT NULL,                  -- Display when ("Nov 23–25 · Thanksgiving")
  date_start      TEXT,                              -- Parsed start YYYY-MM-DD
  date_end        TEXT,                              -- Parsed end YYYY-MM-DD
  session_type    TEXT    NOT NULL DEFAULT 'Chess',  -- Chess | Master | Strategy Games
  sort_order      INTEGER NOT NULL DEFAULT 0         -- Order under venue
);

CREATE INDEX IF NOT EXISTS idx_enr_camp_sessions_location ON enr_camp_sessions(location_id);

CREATE TABLE IF NOT EXISTS enr_camp_session_slots (
  id              INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  camp_session_id INTEGER NOT NULL REFERENCES enr_camp_sessions(id) ON DELETE CASCADE, -- Parent session
  offering_id     INTEGER NOT NULL UNIQUE REFERENCES enr_offerings(id) ON DELETE CASCADE, -- Slot as offering (kind=camp)
  sort_order      INTEGER NOT NULL DEFAULT 0         -- Order of time bands
);

CREATE INDEX IF NOT EXISTS idx_enr_camp_session_slots_session ON enr_camp_session_slots(camp_session_id);

-- ---------------------------------------------------------------------------
-- Club overview table (positional Day/Location/Time/Levels/Fee/Off dates)
-- Replaces: enrichmentData.clubs.table + pages.clubs.table
-- Each row also links to an enr_offerings row (kind=club) for calendar/detail
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS enr_club_table_rows (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  offering_id   INTEGER NOT NULL UNIQUE REFERENCES enr_offerings(id) ON DELETE CASCADE, -- Backing club offering
  day_text      TEXT    NOT NULL,                  -- Column: Day
  location_text TEXT    NOT NULL,                  -- Column: Location (display; may duplicate location)
  time_text     TEXT    NOT NULL,                  -- Column: Time
  levels_text   TEXT,                              -- Optional cache; runtime Levels = offering skill slugs joined with "/"
  fee_text      TEXT,                              -- Column: Fee
  off_dates_text TEXT,                             -- Column: Off dates (raw display string)
  detail_page_slug TEXT,                           -- Linked club page slug (club-palo-alto-sat, …)
  sort_order    INTEGER NOT NULL DEFAULT 0         -- Row order in table
);

-- Club special promo (GM simul card under clubs section)
CREATE TABLE IF NOT EXISTS enr_club_special_events (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  offering_id   INTEGER REFERENCES enr_offerings(id) ON DELETE SET NULL, -- Optional linked special offering
  title         TEXT    NOT NULL,                  -- Card title
  when_text     TEXT,                              -- When line
  where_text    TEXT,                              -- Where line
  detail        TEXT,                              -- Detail line
  cost_text     TEXT,                              -- Cost line
  href          TEXT,                              -- Details href
  is_active     INTEGER NOT NULL DEFAULT 1,         -- Show on clubs section
  sort_order    INTEGER NOT NULL DEFAULT 0         -- Order if multiple
);

-- ---------------------------------------------------------------------------
-- Content / detail pages (info pages + mirrored program pages)
-- Replaces: enrichmentPages + enrichmentMirroredPages (+ formatProgramPage input)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS enr_pages (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  slug          TEXT    NOT NULL UNIQUE,          -- Route slug (lunchtime, camp/foo, event/bar, Challenger…)
  page_kind     TEXT    NOT NULL
                        CHECK (page_kind IN (
                          'info',      -- Curated FAQ/marketing pages
                          'program',   -- School/camp/event/club detail
                          'directory'  -- Coaches list, etc.
                        )),                        -- Template hint for renderer
  offering_id   INTEGER REFERENCES enr_offerings(id) ON DELETE SET NULL, -- Linked offering when this is a program page
  source_url    TEXT,                              -- Crawl source on enrichment.bayareachess.com
  kicker        TEXT,                              -- Eyebrow label
  title         TEXT    NOT NULL,                  -- Page H1
  intro         TEXT,                              -- Lead intro
  notice        TEXT,                              -- Notice banner
  highlight_when TEXT,                             -- highlight.when
  highlight_where TEXT,                            -- highlight.where
  highlight_cost TEXT,                             -- highlight.cost
  highlight_detail TEXT,                           -- highlight.detail
  cta_label     TEXT,                              -- CTA label
  cta_href      TEXT,                              -- CTA href
  is_published  INTEGER NOT NULL DEFAULT 1,         -- 1 = routable
  sort_order    INTEGER NOT NULL DEFAULT 0,         -- Optional nav order
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')), -- Created
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))  -- Updated
);

CREATE INDEX IF NOT EXISTS idx_enr_pages_kind ON enr_pages(page_kind);
CREATE INDEX IF NOT EXISTS idx_enr_pages_offering ON enr_pages(offering_id);

-- One HTML body document per page (rich text from admin Page → Body editor)
CREATE TABLE IF NOT EXISTS enr_page_paragraphs (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  page_id       INTEGER NOT NULL UNIQUE REFERENCES enr_pages(id) ON DELETE CASCADE, -- Parent page (one body row)
  body          TEXT    NOT NULL,                  -- Full HTML body (bold, links, images, …)
  sort_order    INTEGER NOT NULL DEFAULT 0         -- Kept for compatibility; always 0
);

CREATE TABLE IF NOT EXISTS enr_page_points (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  page_id       INTEGER NOT NULL REFERENCES enr_pages(id) ON DELETE CASCADE, -- Parent page
  body          TEXT    NOT NULL,                  -- Bullet point (legacy; prefer HTML body)
  sort_order    INTEGER NOT NULL DEFAULT 0         -- Order
);

CREATE TABLE IF NOT EXISTS enr_page_faqs (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  page_id       INTEGER NOT NULL REFERENCES enr_pages(id) ON DELETE CASCADE, -- Parent page
  question      TEXT    NOT NULL,                  -- FAQ question
  answer        TEXT    NOT NULL,                  -- FAQ answer
  sort_order    INTEGER NOT NULL DEFAULT 0         -- Order
);

-- ---------------------------------------------------------------------------
-- Materialized calendar occurrences (optional cache)
-- Replaces: runtime expansion in enrichmentCalendar.js
-- Can be rebuilt from enr_schedules + exceptions; UI reads this for speed
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS enr_calendar_occurrences (
  id              INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  offering_id     INTEGER NOT NULL REFERENCES enr_offerings(id) ON DELETE CASCADE, -- Source offering
  occur_date      TEXT    NOT NULL,                  -- YYYY-MM-DD
  title           TEXT    NOT NULL,                  -- Event title shown on calendar
  category        TEXT    NOT NULL,                  -- Afterschool | Camp | Club | Online | Rising Star | Team | Special
  location_label  TEXT,                              -- Location string on event card
  time_label      TEXT,                              -- Time range label
  start_minutes   INTEGER,                           -- Sort/filter minutes from midnight
  time_of_day     TEXT
                          CHECK (time_of_day IN ('morning', 'afternoon', 'evening') OR time_of_day IS NULL), -- Filter bucket
  href            TEXT,                              -- Local detail path
  -- detail is derived at runtime: skill slugs ("/") + " · $" + (enr_offerings.fee_cents / 100)
  UNIQUE (offering_id, occur_date, title)
);

CREATE INDEX IF NOT EXISTS idx_enr_cal_date ON enr_calendar_occurrences(occur_date);
CREATE INDEX IF NOT EXISTS idx_enr_cal_category ON enr_calendar_occurrences(category);
CREATE INDEX IF NOT EXISTS idx_enr_cal_offering ON enr_calendar_occurrences(offering_id);

-- ---------------------------------------------------------------------------
-- Site settings used by enrichment (base URLs, policies PDF, etc.)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS enr_settings (
  key           TEXT PRIMARY KEY,                  -- Setting key (external_base, policies_pdf, team_apply_url, …)
  value         TEXT    NOT NULL,                  -- Setting value
  description   TEXT,                              -- What this setting is for
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now')) -- Last change
);

-- ---------------------------------------------------------------------------
-- Admin configuration (Asset Store path, future toggles)
-- Managed from /admin/enrichment → Settings
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS enr_admin_setting (
  setting_name  VARCHAR NOT NULL PRIMARY KEY,       -- Stable key, e.g. asset_store_bucket_root
  setting_value VARCHAR NOT NULL                    -- Path or URL value
);

-- ---------------------------------------------------------------------------
-- Admin action logging: which buttons write to DB and/or S3
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS enr_log_button_config (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  button_key    TEXT    NOT NULL UNIQUE,          -- Stable key used by EnrichmentLogger
  button_name   TEXT    NOT NULL,                  -- Display name in Settings → Logging
  path          TEXT    NOT NULL DEFAULT '',       -- Page path where the button lives
  log_to_db     INTEGER NOT NULL DEFAULT 0,         -- 1 = write row to enr_action_logs on press
  log_to_s3     INTEGER NOT NULL DEFAULT 0,         -- 1 = enqueue/write S3 payload on press (stub)
  sort_order    INTEGER NOT NULL DEFAULT 0,         -- Display order in Settings table
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now')) -- Last config change
);

CREATE INDEX IF NOT EXISTS idx_enr_log_button_sort ON enr_log_button_config(sort_order, id);

-- Captured action events (column set stubbed; expand later)
CREATE TABLE IF NOT EXISTS enr_action_logs (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  button_key    TEXT    NOT NULL,                  -- Matches enr_log_button_config.button_key
  button_name   TEXT,                              -- Display name at time of log
  actor_user_id INTEGER,                           -- users.id when known
  actor_email   TEXT,                              -- Denormalized actor email
  payload_json  TEXT,                              -- Stub JSON of context columns (TBD)
  destination   TEXT    NOT NULL
                        CHECK (destination IN ('db', 's3')), -- Where this row was written for
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')) -- Event time
);

CREATE INDEX IF NOT EXISTS idx_enr_action_logs_button ON enr_action_logs(button_key);
CREATE INDEX IF NOT EXISTS idx_enr_action_logs_created ON enr_action_logs(created_at);

-- =============================================================================
-- Family / registration / payments (stubbed for upcoming portal work)
-- =============================================================================
-- Note: bac_parent_account.child_id is 1:1 per parent row as requested.
-- A parent with multiple children may have multiple bac_parent_account rows
-- sharing the same user_id/email until a junction table is introduced.
-- ---------------------------------------------------------------------------

-- Child / student profile
CREATE TABLE IF NOT EXISTS bac_child_account (
  id                INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  first_name        TEXT    NOT NULL,                  -- Legal / given first name
  last_name         TEXT    NOT NULL,                  -- Family name
  preferred_name    TEXT,                              -- Optional display/nickname
  date_of_birth     TEXT,                              -- YYYY-MM-DD when known
  grade             TEXT,                              -- Current grade label (K, 1, 2, …)
  school_name       TEXT,                              -- School they attend (free text)
  gender            TEXT,                              -- Optional demographic
  uscf_id           TEXT,                              -- US Chess ID if any
  uscf_rating       INTEGER,                           -- Latest known USCF rating
  chess_kid_username TEXT,                             -- ChessKid handle
  chess_kid_rating  INTEGER,                           -- Latest ChessKid rating
  medical_notes     TEXT,                              -- Allergies / admin-visible notes
  notes             TEXT,                              -- Internal notes
  is_active         INTEGER NOT NULL DEFAULT 1,         -- 1 = active profile; 0 = archived
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')), -- Created
  updated_at        TEXT    NOT NULL DEFAULT (datetime('now'))  -- Updated
);

CREATE INDEX IF NOT EXISTS idx_bac_child_name
  ON bac_child_account(last_name COLLATE NOCASE, first_name COLLATE NOCASE);

-- Parent / guardian account (links to one child via child_id)
CREATE TABLE IF NOT EXISTS bac_parent_account (
  id                INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  child_id          INTEGER NOT NULL REFERENCES bac_child_account(id) ON DELETE CASCADE, -- Linked child
  first_name        TEXT    NOT NULL,                  -- Parent first name
  last_name         TEXT    NOT NULL,                  -- Parent last name
  email             TEXT    NOT NULL COLLATE NOCASE,   -- Contact email
  phone             TEXT,                              -- Primary phone
  relationship      TEXT,                              -- mother | father | guardian | other
  address_line1     TEXT,                              -- Street address
  address_line2     TEXT,                              -- Apt / suite
  city              TEXT,                              -- City
  state             TEXT,                              -- State / region
  postal_code       TEXT,                              -- ZIP / postal
  country           TEXT    NOT NULL DEFAULT 'US',      -- Country code
  emergency_name    TEXT,                              -- Emergency contact name
  emergency_phone   TEXT,                              -- Emergency contact phone
  is_primary        INTEGER NOT NULL DEFAULT 1,         -- 1 = primary contact for this child
  is_active         INTEGER NOT NULL DEFAULT 1,         -- 1 = active; 0 = archived
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')), -- Created
  updated_at        TEXT    NOT NULL DEFAULT (datetime('now'))  -- Updated
);

CREATE INDEX IF NOT EXISTS idx_bac_parent_child ON bac_parent_account(child_id);
CREATE INDEX IF NOT EXISTS idx_bac_parent_email ON bac_parent_account(email);

-- Child registration into an enrichment offering
CREATE TABLE IF NOT EXISTS bac_child_enr_registration (
  id                INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  child_id          INTEGER NOT NULL REFERENCES bac_child_account(id) ON DELETE CASCADE, -- Student
  offering_id       INTEGER NOT NULL REFERENCES enr_offerings(id) ON DELETE RESTRICT, -- Program
  status            TEXT    NOT NULL DEFAULT 'pending'
                            CHECK (status IN (
                              'pending',     -- Submitted, not confirmed
                              'confirmed',   -- Seat held / paid or approved
                              'waitlisted',  -- Full; on waitlist
                              'cancelled',   -- Cancelled by family or admin
                              'completed',   -- Term finished
                              'refunded'     -- Cancelled with refund recorded
                            )),                        -- Registration lifecycle
  registered_at     TEXT    NOT NULL DEFAULT (datetime('now')), -- When signup was recorded
  confirmed_at      TEXT,                              -- When confirmed
  cancelled_at      TEXT,                              -- When cancelled
  amount_due_cents  INTEGER,                           -- Expected fee in cents
  amount_paid_cents INTEGER NOT NULL DEFAULT 0,         -- Sum applied from payments (denorm)
  notes             TEXT,                              -- Admin / family notes
  source            TEXT,                              -- website | admin | import | homeroom
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')), -- Created
  updated_at        TEXT    NOT NULL DEFAULT (datetime('now'))  -- Updated
);

CREATE INDEX IF NOT EXISTS idx_bac_reg_child ON bac_child_enr_registration(child_id);
CREATE INDEX IF NOT EXISTS idx_bac_reg_offering ON bac_child_enr_registration(offering_id);
CREATE INDEX IF NOT EXISTS idx_bac_reg_status ON bac_child_enr_registration(status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_bac_reg_child_offering_active
  ON bac_child_enr_registration(child_id, offering_id)
  WHERE status IN ('pending', 'confirmed', 'waitlisted');

-- Payment against a registration (or standalone parent charge)
CREATE TABLE IF NOT EXISTS bac_payment (
  id                INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  registration_id   INTEGER REFERENCES bac_child_enr_registration(id) ON DELETE SET NULL, -- Linked signup
  parent_account_id INTEGER REFERENCES bac_parent_account(id) ON DELETE SET NULL, -- Payer parent
  child_id          INTEGER REFERENCES bac_child_account(id) ON DELETE SET NULL, -- Student paid for
  amount_cents      INTEGER NOT NULL,                  -- Amount in cents (positive charge)
  currency          TEXT    NOT NULL DEFAULT 'USD',    -- ISO currency
  status            TEXT    NOT NULL DEFAULT 'pending'
                            CHECK (status IN (
                              'pending',   -- Awaiting capture
                              'paid',      -- Successfully collected
                              'failed',    -- Attempt failed
                              'refunded',  -- Fully refunded
                              'partial'    -- Partially paid/refunded
                            )),                        -- Payment lifecycle
  method            TEXT
                            CHECK (method IS NULL OR method IN (
                              'card', 'paypal', 'check', 'cash', 'homeroom', 'comp', 'other'
                            )),                        -- How paid
  provider          TEXT,                              -- stripe | paypal | homeroom | manual
  provider_txn_id   TEXT,                              -- External transaction / charge id
  paid_at           TEXT,                              -- When funds cleared
  refunded_at       TEXT,                              -- When refunded
  refund_cents      INTEGER NOT NULL DEFAULT 0,         -- Refunded amount in cents
  notes             TEXT,                              -- Internal payment notes
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')), -- Created
  updated_at        TEXT    NOT NULL DEFAULT (datetime('now'))  -- Updated
);

CREATE INDEX IF NOT EXISTS idx_bac_payment_registration ON bac_payment(registration_id);
CREATE INDEX IF NOT EXISTS idx_bac_payment_parent ON bac_payment(parent_account_id);
CREATE INDEX IF NOT EXISTS idx_bac_payment_child ON bac_payment(child_id);
CREATE INDEX IF NOT EXISTS idx_bac_payment_status ON bac_payment(status);
CREATE INDEX IF NOT EXISTS idx_bac_payment_provider_txn ON bac_payment(provider_txn_id);

-- =============================================================================
-- Coverage map (JS source → tables)
-- =============================================================================
-- enrichmentData.hero/stats/pillars/featured/resources/contact/faq
--   → remain in enrichmentData.js (not in DB)
-- enrichmentData.classes|camps|afterschool|clubs|teams|risingStar shells
--   → enr_sections + enr_section_points/free_events
--   (section FAQs/links remain in enrichmentData.js)
-- enrichmentData.classes.skillLevels (+ club New/Beg/Int bands)
--   → enr_skill_levels
-- offering eligibility for one or more levels (e.g. San Jose club → 3 levels)
--   → enr_offering_skill_levels (M:N)
-- enrichmentData.classes current/upcoming sessions
--   → enr_offerings (kind=online) + enr_schedules + enr_offering_skill_levels
-- enrichmentData.camps.locations/sessions/slots
--   → enr_locations + enr_camp_sessions + enr_camp_session_slots + enr_offerings(kind=camp)
-- enrichmentSchools campuses/programs
--   → enr_locations(kind=school_campus) + enr_offerings(kind=afterschool) + schedules/grades/coaches
-- enrichmentData.clubs.table / specialEvent
--   → enr_club_table_rows + enr_club_special_events + enr_offerings(kind=club)
-- enrichmentData.teams / risingStar highlights & meeting dates
--   → enr_sections highlight_* + enr_offerings + enr_schedules(explicit|single)
-- enrichmentPages / enrichmentMirroredPages
--   → enr_pages + enr_page_* children
-- enrichmentCalendar synthesized events
--   → enr_calendar_occurrences (generated from enr_schedules)
-- Family portal (new)
--   → bac_child_account + bac_parent_account(child_id) + bac_child_enr_registration
--     + bac_payment (registration_id → bac_child_enr_registration;
--       offering_id on registration → enr_offerings.id)
-- =============================================================================
