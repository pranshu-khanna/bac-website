-- =============================================================================
-- BAC website — full SQLite DDL (auth + enrichment + family/registration)
-- Generated: 2026-11-26T08:15:37Z from server/api/data/auth.sqlite
-- Apply on a clean DB:
--   sqlite3 server/api/data/auth.sqlite < server/api/db/schema_all.sql
-- Notes:
--   * Tables/indexes use IF NOT EXISTS so the file is safe to re-run.
--   * The API also creates/migrates many of these on boot (database.js).
--   * enr_page_fields / enr_page_links were removed; page body is one row in enr_page_paragraphs.
-- =============================================================================

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------------
-- Tables (35)
-- ---------------------------------------------------------------------------
-- bac_child_account
CREATE TABLE IF NOT EXISTS bac_child_account (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      first_name        TEXT    NOT NULL,
      last_name         TEXT    NOT NULL,
      preferred_name    TEXT,
      date_of_birth     TEXT,
      grade             TEXT,
      school_name       TEXT,
      gender            TEXT,
      uscf_id           TEXT,
      uscf_rating       INTEGER,
      chess_kid_username TEXT,
      chess_kid_rating  INTEGER,
      medical_notes     TEXT,
      notes             TEXT,
      is_active         INTEGER NOT NULL DEFAULT 1,
      created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at        TEXT    NOT NULL DEFAULT (datetime('now'))
    );

-- bac_child_enr_registration
CREATE TABLE IF NOT EXISTS bac_child_enr_registration (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      child_id          INTEGER NOT NULL REFERENCES bac_child_account(id) ON DELETE CASCADE,
      offering_id       INTEGER NOT NULL REFERENCES enr_offerings(id) ON DELETE RESTRICT,
      status            TEXT    NOT NULL DEFAULT 'pending'
                            CHECK (status IN (
                              'pending', 'confirmed', 'waitlisted',
                              'cancelled', 'completed', 'refunded'
                            )),
      registered_at     TEXT    NOT NULL DEFAULT (datetime('now')),
      confirmed_at      TEXT,
      cancelled_at      TEXT,
      amount_due_cents  INTEGER,
      amount_paid_cents INTEGER NOT NULL DEFAULT 0,
      notes             TEXT,
      source            TEXT,
      created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at        TEXT    NOT NULL DEFAULT (datetime('now'))
    );

-- bac_parent_account
CREATE TABLE IF NOT EXISTS bac_parent_account (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      child_id          INTEGER NOT NULL REFERENCES bac_child_account(id) ON DELETE CASCADE,
      first_name        TEXT    NOT NULL,
      last_name         TEXT    NOT NULL,
      email             TEXT    NOT NULL COLLATE NOCASE,
      phone             TEXT,
      relationship      TEXT,
      address_line1     TEXT,
      address_line2     TEXT,
      city              TEXT,
      state             TEXT,
      postal_code       TEXT,
      country           TEXT    NOT NULL DEFAULT 'US',
      emergency_name    TEXT,
      emergency_phone   TEXT,
      is_primary        INTEGER NOT NULL DEFAULT 1,
      is_active         INTEGER NOT NULL DEFAULT 1,
      created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at        TEXT    NOT NULL DEFAULT (datetime('now'))
    );

-- bac_payment
CREATE TABLE IF NOT EXISTS bac_payment (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      registration_id   INTEGER REFERENCES bac_child_enr_registration(id) ON DELETE SET NULL,
      parent_account_id INTEGER REFERENCES bac_parent_account(id) ON DELETE SET NULL,
      child_id          INTEGER REFERENCES bac_child_account(id) ON DELETE SET NULL,
      amount_cents      INTEGER NOT NULL,
      currency          TEXT    NOT NULL DEFAULT 'USD',
      status            TEXT    NOT NULL DEFAULT 'pending'
                            CHECK (status IN (
                              'pending', 'paid', 'failed', 'refunded', 'partial'
                            )),
      method            TEXT
                            CHECK (method IS NULL OR method IN (
                              'card', 'paypal', 'check', 'cash', 'homeroom', 'comp', 'other'
                            )),
      provider          TEXT,
      provider_txn_id   TEXT,
      paid_at           TEXT,
      refunded_at       TEXT,
      refund_cents      INTEGER NOT NULL DEFAULT 0,
      notes             TEXT,
      created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at        TEXT    NOT NULL DEFAULT (datetime('now'))
    );

-- enr_action_logs
CREATE TABLE IF NOT EXISTS enr_action_logs (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      button_key    TEXT    NOT NULL,
      button_name   TEXT,
      actor_user_id INTEGER,
      actor_email   TEXT,
      payload_json  TEXT,
      destination   TEXT    NOT NULL CHECK (destination IN ('db', 's3')),
      created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
    );

-- enr_admin_setting
CREATE TABLE IF NOT EXISTS enr_admin_setting (
      setting_name  VARCHAR NOT NULL PRIMARY KEY,
      setting_value VARCHAR NOT NULL
    );

-- enr_calendar_occurrences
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
  UNIQUE (offering_id, occur_date, title)
);

-- enr_camp_session_slots
CREATE TABLE IF NOT EXISTS enr_camp_session_slots (
  id              INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  camp_session_id INTEGER NOT NULL REFERENCES enr_camp_sessions(id) ON DELETE CASCADE, -- Parent session
  offering_id     INTEGER NOT NULL UNIQUE REFERENCES enr_offerings(id) ON DELETE CASCADE, -- Slot as offering (kind=camp)
  sort_order      INTEGER NOT NULL DEFAULT 0         -- Order of time bands
);

-- enr_camp_sessions
CREATE TABLE IF NOT EXISTS enr_camp_sessions (
  id              INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  location_id     INTEGER NOT NULL REFERENCES enr_locations(id) ON DELETE CASCADE, -- Camp venue
  when_label      TEXT    NOT NULL,                  -- Display when ("Nov 23–25 · Thanksgiving")
  date_start      TEXT,                              -- Parsed start YYYY-MM-DD
  date_end        TEXT,                              -- Parsed end YYYY-MM-DD
  session_type    TEXT    NOT NULL DEFAULT 'Chess',  -- Chess | Master | Strategy Games
  sort_order      INTEGER NOT NULL DEFAULT 0         -- Order under venue
);

-- enr_club_special_events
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

-- enr_club_table_rows
CREATE TABLE IF NOT EXISTS enr_club_table_rows (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  offering_id   INTEGER NOT NULL UNIQUE REFERENCES enr_offerings(id) ON DELETE CASCADE, -- Backing club offering
  day_text      TEXT    NOT NULL,                  -- Column: Day
  location_text TEXT    NOT NULL,                  -- Column: Location (display; may duplicate location)
  time_text     TEXT    NOT NULL,                  -- Column: Time
  levels_text   TEXT,                              -- Column: Levels
  fee_text      TEXT,                              -- Column: Fee
  off_dates_text TEXT,                             -- Column: Off dates (raw display string)
  detail_page_slug TEXT,                           -- Linked club page slug (club-palo-alto-sat, …)
  sort_order    INTEGER NOT NULL DEFAULT 0         -- Row order in table
);

-- enr_coaches
CREATE TABLE IF NOT EXISTS enr_coaches (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  name          TEXT    NOT NULL,                  -- Coach display name
  profile_href  TEXT,                              -- Optional bio/profile URL on enrichment pages
  email         TEXT,                              -- Optional contact (admin use)
  bio           TEXT,                              -- Optional short bio for coaches directory
  sort_order    INTEGER NOT NULL DEFAULT 0,         -- Display order on /enrichment/coaches
  is_active     INTEGER NOT NULL DEFAULT 1,         -- 1 = listed; 0 = inactive
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')), -- Row creation time
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))  -- Last update time
);

-- enr_locations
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

-- enr_log_button_config
CREATE TABLE IF NOT EXISTS enr_log_button_config (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      button_key    TEXT    NOT NULL UNIQUE,
      button_name   TEXT    NOT NULL,
      log_to_db     INTEGER NOT NULL DEFAULT 0,
      log_to_s3     INTEGER NOT NULL DEFAULT 0,
      sort_order    INTEGER NOT NULL DEFAULT 0,
      updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))
    , path TEXT NOT NULL DEFAULT '');

-- enr_media
CREATE TABLE IF NOT EXISTS enr_media (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  kind          TEXT    NOT NULL
                        CHECK (kind IN ('flyer', 'policy', 'image', 'other')), -- Asset type
  title         TEXT,                              -- Human label, e.g. "Fall 2026 flyer"
  url           TEXT    NOT NULL,                  -- Absolute or site-relative URL to the file
  mime_type     TEXT,                              -- Optional MIME, e.g. application/pdf
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')) -- Upload/record time
);

-- enr_offering_coaches
CREATE TABLE IF NOT EXISTS enr_offering_coaches (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  offering_id   INTEGER NOT NULL REFERENCES enr_offerings(id) ON DELETE CASCADE, -- Parent offering
  coach_id      INTEGER NOT NULL REFERENCES enr_coaches(id) ON DELETE CASCADE, -- Coach
  role          TEXT    NOT NULL DEFAULT 'coach'
                        CHECK (role IN ('lead', 'second', 'third', 'coach')), -- Role label for detail fields
  sort_order    INTEGER NOT NULL DEFAULT 0,         -- Display order
  UNIQUE (offering_id, coach_id, role)
);

-- enr_offering_grades
CREATE TABLE IF NOT EXISTS enr_offering_grades (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  offering_id   INTEGER NOT NULL REFERENCES enr_offerings(id) ON DELETE CASCADE, -- Parent offering
  grade_label   TEXT    NOT NULL,                  -- e.g. "First Grade", "1st–8th"
  sort_order    INTEGER NOT NULL DEFAULT 0         -- Order
);

-- enr_offering_skill_levels
CREATE TABLE IF NOT EXISTS enr_offering_skill_levels (
  id              INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  offering_id     INTEGER NOT NULL REFERENCES enr_offerings(id) ON DELETE CASCADE, -- Program/club/class
  skill_level_id  INTEGER NOT NULL REFERENCES enr_skill_levels(id) ON DELETE CASCADE, -- Eligible skill level
  sort_order      INTEGER NOT NULL DEFAULT 0,         -- Order when rendering Levels list
  UNIQUE (offering_id, skill_level_id)
);

-- enr_offerings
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

-- enr_page_faqs
CREATE TABLE IF NOT EXISTS enr_page_faqs (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  page_id       INTEGER NOT NULL REFERENCES enr_pages(id) ON DELETE CASCADE, -- Parent page
  question      TEXT    NOT NULL,                  -- FAQ question
  answer        TEXT    NOT NULL,                  -- FAQ answer
  sort_order    INTEGER NOT NULL DEFAULT 0         -- Order
);

-- enr_page_paragraphs
CREATE TABLE IF NOT EXISTS enr_page_paragraphs (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  page_id       INTEGER NOT NULL REFERENCES enr_pages(id) ON DELETE CASCADE, -- Parent page
  body          TEXT    NOT NULL,                  -- Paragraph text
  sort_order    INTEGER NOT NULL DEFAULT 0         -- Order
);

-- enr_page_points
CREATE TABLE IF NOT EXISTS enr_page_points (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  page_id       INTEGER NOT NULL REFERENCES enr_pages(id) ON DELETE CASCADE, -- Parent page
  body          TEXT    NOT NULL,                  -- Bullet point
  sort_order    INTEGER NOT NULL DEFAULT 0         -- Order
);

-- enr_pages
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

-- enr_schedule_dates
CREATE TABLE IF NOT EXISTS enr_schedule_dates (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  schedule_id   INTEGER NOT NULL REFERENCES enr_schedules(id) ON DELETE CASCADE, -- Parent rule
  meet_date     TEXT    NOT NULL,                  -- YYYY-MM-DD meeting date
  UNIQUE (schedule_id, meet_date)
);

-- enr_schedule_exceptions
CREATE TABLE IF NOT EXISTS enr_schedule_exceptions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  schedule_id   INTEGER NOT NULL REFERENCES enr_schedules(id) ON DELETE CASCADE, -- Parent rule
  exception_date TEXT   NOT NULL,                  -- YYYY-MM-DD skipped occurrence
  reason        TEXT,                              -- Optional reason (holiday, etc.)
  UNIQUE (schedule_id, exception_date)
);

-- enr_schedules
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
  sort_order      INTEGER NOT NULL DEFAULT 0         -- If multiple rules per offering
, start_time_text TEXT, end_time_text TEXT, start_minutes INTEGER, end_minutes INTEGER);

-- enr_section_free_events
CREATE TABLE IF NOT EXISTS enr_section_free_events (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  section_id    INTEGER NOT NULL REFERENCES enr_sections(id) ON DELETE CASCADE, -- Typically teams
  body          TEXT    NOT NULL,                  -- Free-event blurb line
  sort_order    INTEGER NOT NULL DEFAULT 0         -- Display order
);

-- enr_section_points
CREATE TABLE IF NOT EXISTS enr_section_points (
  id            INTEGER PRIMARY KEY AUTOINCREMENT, -- Surrogate key
  section_id    INTEGER NOT NULL REFERENCES enr_sections(id) ON DELETE CASCADE, -- Parent section
  body          TEXT    NOT NULL,                  -- Bullet text (may embed meeting dates for teams)
  sort_order    INTEGER NOT NULL DEFAULT 0         -- Bullet order
);

-- enr_sections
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

-- enr_settings
CREATE TABLE IF NOT EXISTS enr_settings (
  key           TEXT PRIMARY KEY,                  -- Setting key (external_base, policies_pdf, team_apply_url, …)
  value         TEXT    NOT NULL,                  -- Setting value
  description   TEXT,                              -- What this setting is for
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now')) -- Last change
);

-- enr_skill_levels
CREATE TABLE IF NOT EXISTS enr_skill_levels (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  slug            TEXT    NOT NULL UNIQUE,
  level_code      TEXT    NOT NULL UNIQUE,
  name            TEXT    NOT NULL,
  detail          TEXT,
  uscf_low        INTEGER NOT NULL DEFAULT 0,
  uscf_high       INTEGER NOT NULL DEFAULT 0,
  chess_kid_low   INTEGER NOT NULL DEFAULT 0,
  chess_kid_high  INTEGER NOT NULL DEFAULT 0,
  audience        TEXT    NOT NULL DEFAULT 'general'
                          CHECK (audience IN ('online','club','camp','general')),
  sort_order      INTEGER NOT NULL DEFAULT 0,
  is_active       INTEGER NOT NULL DEFAULT 1
);

-- oauth_states
CREATE TABLE IF NOT EXISTS oauth_states (
      state TEXT PRIMARY KEY,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL
    );

-- password_resets
CREATE TABLE IF NOT EXISTS password_resets (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      used_at TEXT
    );

-- sessions
CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL
    );

-- users
CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT,
      name TEXT,
      google_id TEXT UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    , apple_id TEXT, is_tournament_admin TEXT, is_enrichment_admin TEXT);

-- ---------------------------------------------------------------------------
-- Indexes (41)
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_bac_child_name
      ON bac_child_account(last_name COLLATE NOCASE, first_name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_bac_reg_child ON bac_child_enr_registration(child_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_bac_reg_child_offering_active
      ON bac_child_enr_registration(child_id, offering_id)
      WHERE status IN ('pending', 'confirmed', 'waitlisted');
CREATE INDEX IF NOT EXISTS idx_bac_reg_offering ON bac_child_enr_registration(offering_id);
CREATE INDEX IF NOT EXISTS idx_bac_reg_status ON bac_child_enr_registration(status);
CREATE INDEX IF NOT EXISTS idx_bac_parent_child ON bac_parent_account(child_id);
CREATE INDEX IF NOT EXISTS idx_bac_parent_email ON bac_parent_account(email);
CREATE INDEX IF NOT EXISTS idx_bac_payment_child ON bac_payment(child_id);
CREATE INDEX IF NOT EXISTS idx_bac_payment_parent ON bac_payment(parent_account_id);
CREATE INDEX IF NOT EXISTS idx_bac_payment_provider_txn ON bac_payment(provider_txn_id);
CREATE INDEX IF NOT EXISTS idx_bac_payment_registration ON bac_payment(registration_id);
CREATE INDEX IF NOT EXISTS idx_bac_payment_status ON bac_payment(status);
CREATE INDEX IF NOT EXISTS idx_enr_action_logs_button ON enr_action_logs(button_key);
CREATE INDEX IF NOT EXISTS idx_enr_action_logs_created ON enr_action_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_enr_cal_category ON enr_calendar_occurrences(category);
CREATE INDEX IF NOT EXISTS idx_enr_cal_date ON enr_calendar_occurrences(occur_date);
CREATE INDEX IF NOT EXISTS idx_enr_cal_offering ON enr_calendar_occurrences(offering_id);
CREATE INDEX IF NOT EXISTS idx_enr_camp_session_slots_session ON enr_camp_session_slots(camp_session_id);
CREATE INDEX IF NOT EXISTS idx_enr_camp_sessions_location ON enr_camp_sessions(location_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_enr_coaches_name ON enr_coaches(name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_enr_locations_city ON enr_locations(city);
CREATE INDEX IF NOT EXISTS idx_enr_locations_kind ON enr_locations(kind);
CREATE INDEX IF NOT EXISTS idx_enr_log_button_sort ON enr_log_button_config(sort_order, id);
CREATE INDEX IF NOT EXISTS idx_enr_offering_coaches_offering ON enr_offering_coaches(offering_id);
CREATE INDEX IF NOT EXISTS idx_enr_offering_grades_offering ON enr_offering_grades(offering_id);
CREATE INDEX IF NOT EXISTS idx_enr_offering_skill_levels_offering
  ON enr_offering_skill_levels(offering_id);
CREATE INDEX IF NOT EXISTS idx_enr_offering_skill_levels_skill
  ON enr_offering_skill_levels(skill_level_id);
CREATE INDEX IF NOT EXISTS idx_enr_offerings_kind ON enr_offerings(kind);
CREATE INDEX IF NOT EXISTS idx_enr_offerings_location ON enr_offerings(location_id);
CREATE INDEX IF NOT EXISTS idx_enr_offerings_status ON enr_offerings(status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_enr_page_paragraphs_one_per_page ON enr_page_paragraphs(page_id);
CREATE INDEX IF NOT EXISTS idx_enr_pages_kind ON enr_pages(page_kind);
CREATE INDEX IF NOT EXISTS idx_enr_pages_offering ON enr_pages(offering_id);
CREATE INDEX IF NOT EXISTS idx_enr_schedule_dates_schedule ON enr_schedule_dates(schedule_id);
CREATE INDEX IF NOT EXISTS idx_enr_schedule_exceptions_schedule ON enr_schedule_exceptions(schedule_id);
CREATE INDEX IF NOT EXISTS idx_enr_schedules_offering ON enr_schedules(offering_id);
CREATE INDEX IF NOT EXISTS idx_enr_section_points_section ON enr_section_points(section_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_enr_skill_levels_code ON enr_skill_levels(level_code);
CREATE INDEX IF NOT EXISTS idx_password_resets_user_id ON password_resets(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_apple_id ON users(apple_id);
