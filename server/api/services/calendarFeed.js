/**
 * Upcoming Bay Area Chess events, read from the public Google Calendar feed ("BayAreaChess Events").
 *
 * - Source: the calendar's public iCal export. Override with BAC_CALENDAR_ICS_URL (e.g. a private
 *   feed URL) if the calendar is ever made private.
 * - Recurring events (RRULE) are expanded, EXDATE removals and single-occurrence overrides applied.
 * - Registration links come from the event description (ChessRoster). When the description only has
 *   a generic chessroster.com home link (or none), we infer the usual YYMMDDquads / swiss / c4l /
 *   open slug from the Pacific date + title.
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
const TOURNAMENT_LIST_URL = "https://bayareachess.com/events/tournament-list/";
const CHESSROSTER_HOST = "bayareachess.chessroster.com";

const TTL_MS = 15 * 60 * 1000;
const RETRY_MS = 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;
const LOOKAHEAD_DAYS = 180;
const LOOKBEHIND_MS = 3 * 24 * 60 * 60 * 1000; // so multi-day events that started earlier still show
const MAX_ITEMS = 150;

const URL_RE = /https?:\/\/[^\s<>"']+/gi;
// Leading emoji in the calendar titles (🏆 💲 🪙 😊 ⭐ 🕰️ …) — dropped for display.
const LEADING_EMOJI_RE = /^[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D\s]+/u;

let cache = { items: [], fetchedAt: 0, error: false };
let inflight = null;

function localYmd(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function pacificYymmdd(startIsoOrDate) {
  const d = startIsoOrDate instanceof Date ? startIsoOrDate : new Date(startIsoOrDate);
  if (Number.isNaN(+d)) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const y = parts.find((p) => p.type === "year")?.value?.slice(-2);
  const m = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;
  return y && m && day ? `${y}${m}${day}` : null;
}

/** ChessRoster path suffix used by recurring kids/cash events. */
function chessrosterSuffix(title) {
  const t = String(title || "").toLowerCase();
  if (/chess4less/.test(t)) return "c4l";
  if (/cash day/.test(t)) return "open";
  if (/\bswiss\b/.test(t)) return "swiss";
  if (/\bquads\b/.test(t)) return "quads";
  return null;
}

function unwrapGoogleRedirect(raw) {
  let url = String(raw || "")
    .replace(/&amp;/gi, "&")
    .replace(/[),.;]+$/g, "");
  try {
    const u = new URL(url);
    if (/\.google\./i.test(u.hostname) && /\/url/.test(u.pathname)) {
      const q = u.searchParams.get("q");
      if (q) url = q;
    }
  } catch {
    /* keep original */
  }
  return url;
}

function extractUrls(text) {
  const matches = String(text || "").match(URL_RE) || [];
  return [...new Set(matches.map(unwrapGoogleRedirect))];
}

function chessrosterEventUrl(urls) {
  for (const u of urls) {
    try {
      const parsed = new URL(u);
      if (parsed.hostname.replace(/^www\./, "") !== CHESSROSTER_HOST) continue;
      const path = parsed.pathname.replace(/\/+$/, "");
      if (path && path !== "/") return `https://${CHESSROSTER_HOST}${path}`;
    } catch {
      /* skip */
    }
  }
  return null;
}

function detailsFallbackUrl(urls) {
  const prefer = [
    /bayareachess\.com\/my\/signature/i,
    /bayareachess\.com\/signature/i,
    /bayareachess\.com\/events/i,
  ];
  for (const re of prefer) {
    const hit = urls.find((u) => re.test(u));
    if (hit) return hit.replace(/^http:\/\//i, "https://");
  }
  return null;
}

function inferChessrosterUrl(title, start) {
  const suffix = chessrosterSuffix(title);
  const ymd = pacificYymmdd(start);
  if (!suffix || !ymd) return null;
  return `https://${CHESSROSTER_HOST}/${ymd}${suffix}`;
}

function resolveLinks(title, description, start) {
  const urls = extractUrls(description);
  let registerUrl = chessrosterEventUrl(urls);
  if (!registerUrl) registerUrl = inferChessrosterUrl(title, start);

  let detailsUrl = null;
  if (!registerUrl) {
    detailsUrl = detailsFallbackUrl(urls) || TOURNAMENT_LIST_URL;
  }
  return { registerUrl, detailsUrl };
}

function toItem(ev, start, end, uid) {
  const allDay = ev.datetype === "date";
  const title = String(ev.summary || "").replace(LEADING_EMOJI_RE, "").trim();
  const { registerUrl, detailsUrl } = resolveLinks(title, ev.description || "", start);
  return {
    id: `${uid}|${start.toISOString()}`,
    title,
    allDay,
    // All-day entries carry a plain date (no time zone); timed entries carry an ISO instant.
    start: allDay ? localYmd(start) : start.toISOString(),
    end: end && !allDay ? end.toISOString() : null,
    endDate: allDay && end ? localYmd(new Date(end.getTime() - 1)) : null,
    location: String(ev.location || "").replace(/\s+/g, " ").trim() || null,
    registerUrl,
    detailsUrl,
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

module.exports = {
  getUpcomingEvents,
  parseFeed,
  CALENDAR_URL,
  // exported for tests / debugging
  resolveLinks,
  inferChessrosterUrl,
  unwrapGoogleRedirect,
};
