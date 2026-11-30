/**
 * Upcoming Bay Area Chess events, read from the public Google Calendar feed ("BayAreaChess Events").
 *
 * - Source: the calendar's public iCal export. Override with BAC_CALENDAR_ICS_URL (e.g. a private
 *   feed URL) if the calendar is ever made private.
 * - Recurring events (RRULE) are expanded, EXDATE removals and single-occurrence overrides applied.
 * - Results are cached for 15 minutes. If Google is unreachable we keep serving the last good copy
 *   and retry in a minute, so the pages never go blank because of a network blip.
 */
const ical = require("node-ical");

const CALENDAR_ID = "le40uvlqte5b3uqg1b2v1h8af4@group.calendar.google.com";
const FEED_URL =
  process.env.BAC_CALENDAR_ICS_URL ||
  `https://calendar.google.com/calendar/ical/${encodeURIComponent(CALENDAR_ID)}/public/basic.ics`;
const CALENDAR_URL =
  "https://calendar.google.com/calendar/u/0/r?cid=bGU0MHV2bHF0ZTViM3VxZzFiMnYxaDhhZjRAZ3JvdXAuY2FsZW5kYXIuZ29vZ2xlLmNvbQ";

const TTL_MS = 15 * 60 * 1000;
const RETRY_MS = 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;
const LOOKAHEAD_DAYS = 180;
const LOOKBEHIND_MS = 3 * 24 * 60 * 60 * 1000; // so multi-day events that started earlier still show
const MAX_ITEMS = 150;

const REGISTER_RE = /https?:\/\/bayareachess\.chessroster\.com\/[^\s<"'&\\]+/i;
// Leading emoji in the calendar titles (🏆 💲 🪙 😊 ⭐ 🕰️ …) — dropped for display.
const LEADING_EMOJI_RE = /^[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D\s]+/u;

let cache = { items: [], fetchedAt: 0, error: false };
let inflight = null;

function localYmd(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function toItem(ev, start, end, uid) {
  const allDay = ev.datetype === "date";
  const title = String(ev.summary || "").replace(LEADING_EMOJI_RE, "").trim();
  const reg = REGISTER_RE.exec(String(ev.description || ""));
  return {
    id: `${uid}|${start.toISOString()}`,
    title,
    allDay,
    // All-day entries carry a plain date (no time zone); timed entries carry an ISO instant.
    start: allDay ? localYmd(start) : start.toISOString(),
    end: end && !allDay ? end.toISOString() : null,
    endDate: allDay && end ? localYmd(new Date(end.getTime() - 1)) : null,
    location: String(ev.location || "").replace(/\s+/g, " ").trim() || null,
    registerUrl: reg ? reg[0] : null,
  };
}

/** All occurrences of one VEVENT that end on or after `from` and start before `to`. */
function occurrences(ev, from, to) {
  if (ev.status === "CANCELLED" || !ev.summary) return [];
  const duration = ev.start && ev.end ? ev.end - ev.start : 0;
  const starts = ev.rrule
    ? ev.rrule.between(new Date(from - LOOKBEHIND_MS), to, true)
    : [ev.start];

  const out = [];
  for (const s of starts) {
    if (!s) continue;
    if (ev.exdate && Object.values(ev.exdate).some((d) => +d === +s)) continue;

    // A single occurrence edited in Google Calendar replaces the generated one.
    const override = ev.recurrences && ev.recurrences[s.toISOString()];
    let item;
    if (override) {
      if (override.status === "CANCELLED") continue;
      const oStart = override.start;
      const oEnd = override.end || oStart;
      if (+oEnd < from || +oStart > to) continue;
      item = toItem(override, oStart, oEnd, ev.uid);
    } else {
      const sEnd = new Date(+s + duration);
      if (+sEnd < from || +s > to) continue;
      item = toItem(ev, s, duration ? sEnd : null, ev.uid);
    }
    out.push(item);
  }
  return out;
}

function sortKey(item) {
  return item.allDay ? `${item.start}T00:00` : item.start;
}

function parseFeed(text, now = new Date()) {
  const from = +now;
  const to = new Date(from + LOOKAHEAD_DAYS * 24 * 60 * 60 * 1000);
  const parsed = ical.sync.parseICS(text);

  const items = [];
  for (const key of Object.keys(parsed)) {
    const ev = parsed[key];
    // Single-occurrence overrides are attached to their parent via `recurrences`; skip them here.
    if (ev.type !== "VEVENT" || ev.recurrenceid) continue;
    items.push(...occurrences(ev, from, to));
  }

  items.sort((a, b) => sortKey(a).localeCompare(sortKey(b)) || a.title.localeCompare(b.title));
  return items.slice(0, MAX_ITEMS);
}

async function fetchFeedText() {
  const res = await fetch(FEED_URL, {
    headers: { "User-Agent": "bac-website-api" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`calendar feed returned HTTP ${res.status}`);
  return res.text();
}

async function refresh() {
  try {
    const text = await fetchFeedText();
    cache = { items: parseFeed(text), fetchedAt: Date.now(), error: false };
  } catch (err) {
    console.warn("calendar feed refresh failed:", err.message);
    // Keep the last good copy (if any) and try again soon.
    cache = {
      items: cache.items,
      fetchedAt: Date.now() - TTL_MS + RETRY_MS,
      error: cache.items.length === 0,
    };
  }
}

/** `{ items, updatedAt, error }`. Never throws. `error` is true only when there is no copy at all. */
async function getUpcomingEvents() {
  if (Date.now() - cache.fetchedAt >= TTL_MS) {
    if (!inflight) inflight = refresh().finally(() => (inflight = null));
    if (cache.fetchedAt === 0) await inflight; // first request waits for the first copy
  }
  return {
    items: cache.items,
    updatedAt: cache.fetchedAt ? new Date(cache.fetchedAt).toISOString() : null,
    error: cache.error,
  };
}

module.exports = { getUpcomingEvents, parseFeed, CALENDAR_URL };
