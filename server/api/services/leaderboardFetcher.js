const fs = require("fs");
const path = require("path");
const siteData = require("../data/siteData");
const { getDb, withClient } = require("../db/pg");

const LEGACY_CACHE_PATH = path.join(__dirname, "../data/leaderboardCache.json");
const LEGACY_NAME_CACHE_PATH = path.join(__dirname, "../data/leaderboardNameCache.json");
const SHEET_ID = siteData.bacoinSheetId || "1c8yb-Jqe4QcgE537STJX90LAzStBIwtha7b31TfuTUs";
const SHEET_GID = siteData.bacoinSheetGid || "0";
/** How long a snapshot stays fresh before any instance may refresh it. */
const STALE_AFTER_MS = siteData.leaderboardRefreshMs || 12 * 60 * 60 * 1000;
/** How often each instance re-checks freshness (only one refreshes when stale). */
const CHECK_MS = 5 * 60 * 1000;
const DISPLAY_LIMIT = siteData.leaderboardListLimit || 25;
const USCF_API = "https://ratings-api.uschess.org/api/v1/members";
const REQUEST_DELAY_MS = 450;
const SAVE_EVERY = 25;
/** Session advisory-lock key shared by all API instances (leaderboard refresh). */
const REFRESH_LOCK_KEY = 872314001;

let memoryCache = null;
let refreshTimer = null;
let refreshPromise = null;
let lastParsedEntries = [];
let lastFetchedAt = null;
let nameResolvePromise = null;
let seededFromDisk = false;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function emptyCache() {
  return { entries: [], totalPlayers: 0, displayLimit: DISPLAY_LIMIT, fetchedAt: null };
}

function isStale(fetchedAt) {
  if (!fetchedAt) return true;
  const t = Date.parse(fetchedAt);
  if (Number.isNaN(t)) return true;
  return Date.now() - t >= STALE_AFTER_MS;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === ",") {
      row.push(cell);
      cell = "";
      continue;
    }
    if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell);
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
      cell = "";
      continue;
    }
    cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function parseLeaderboardRows(rows) {
  const headerIdx = rows.findIndex(
    (r) => r[1]?.trim() === "Current" && r[2]?.trim() === "Spent",
  );
  if (headerIdx === -1) return [];

  const entries = [];
  for (let i = headerIdx + 1; i < rows.length; i += 1) {
    const row = rows[i];
    const earned = row[0]?.trim() ?? "";
    const balance = row[1]?.trim() ?? "";
    if (!/^\d+$/.test(earned) || !/^\d+$/.test(balance)) continue;

    const spentRaw = row[2]?.trim() ?? "";
    const redeemed = spentRaw === "" ? 0 : Number.parseInt(spentRaw, 10);
    if (spentRaw !== "" && Number.isNaN(redeemed)) continue;

    const first = (row[3] ?? "").trim();
    const last = (row[4] ?? "").trim();
    const uscfId = (row[5] ?? "").trim();
    const sheetName = `${first} ${last}`.replace(/\s+/g, " ").trim();
    if (!sheetName) continue;

    entries.push({
      name: sheetName,
      earned: Number.parseInt(earned, 10),
      balance: Number.parseInt(balance, 10),
      redeemed,
      uscfId: /^\d+$/.test(uscfId) ? uscfId : null,
    });
  }

  return entries
    .sort((a, b) => b.earned - a.earned)
    .map((entry, idx) => ({ ...entry, rank: idx + 1 }));
}

function cleanSheetName(name) {
  return name.replace(/\.+$/, "").trim();
}

function toPublicEntry(entry) {
  return {
    rank: entry.rank,
    name: entry.name,
    earned: entry.earned,
    balance: entry.balance,
    redeemed: entry.redeemed,
  };
}

function applyCachedNames(entries, nameCache) {
  return entries.map((entry) => {
    if (entry.uscfId && nameCache[entry.uscfId]) {
      return { ...entry, name: nameCache[entry.uscfId] };
    }
    return { ...entry, name: cleanSheetName(entry.name) };
  });
}

function rowToCache(row) {
  if (!row) return null;
  const entries = Array.isArray(row.entries)
    ? row.entries
    : typeof row.entries === "string"
      ? JSON.parse(row.entries)
      : [];
  return {
    entries,
    totalPlayers: Number(row.total_players) || entries.length,
    displayLimit: Number(row.display_limit) || DISPLAY_LIMIT,
    fetchedAt: row.fetched_at || null,
  };
}

async function loadSnapshotFromDb() {
  const row = await getDb()
    .prepare(
      `SELECT entries, total_players, display_limit, fetched_at
       FROM leaderboard_snapshot WHERE id = 1`,
    )
    .get();
  return rowToCache(row);
}

async function writeSnapshot(entries, fetchedAt) {
  const publicEntries = entries.map(toPublicEntry);
  const cache = {
    entries: publicEntries,
    totalPlayers: publicEntries.length,
    displayLimit: DISPLAY_LIMIT,
    fetchedAt,
  };
  await getDb()
    .prepare(
      `INSERT INTO leaderboard_snapshot (id, entries, total_players, display_limit, fetched_at)
       VALUES (1, ?::jsonb, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         entries = EXCLUDED.entries,
         total_players = EXCLUDED.total_players,
         display_limit = EXCLUDED.display_limit,
         fetched_at = EXCLUDED.fetched_at`,
    )
    .run(JSON.stringify(publicEntries), publicEntries.length, DISPLAY_LIMIT, fetchedAt);
  memoryCache = cache;
  return cache;
}

async function loadNameCacheFromDb() {
  const rows = await getDb().prepare(`SELECT uscf_id, name FROM leaderboard_names`).all();
  const cache = {};
  for (const row of rows) cache[row.uscf_id] = row.name;
  return cache;
}

async function upsertName(uscfId, name) {
  await getDb()
    .prepare(
      `INSERT INTO leaderboard_names (uscf_id, name, updated_at)
       VALUES (?, ?, NOW())
       ON CONFLICT (uscf_id) DO UPDATE SET name = EXCLUDED.name, updated_at = NOW()`,
    )
    .run(String(uscfId), name);
}

/** One-time: copy local JSON caches into Aurora if the tables are still empty. */
async function seedFromLegacyDiskIfNeeded() {
  if (seededFromDisk) return;
  seededFromDisk = true;

  try {
    const nameCount = await getDb().prepare(`SELECT COUNT(*) AS n FROM leaderboard_names`).get();
    if (!nameCount?.n) {
      try {
        const diskNames = JSON.parse(fs.readFileSync(LEGACY_NAME_CACHE_PATH, "utf8"));
        const ids = Object.keys(diskNames || {});
        for (const uscfId of ids) {
          const name = diskNames[uscfId];
          if (typeof name === "string" && name.trim()) {
            await upsertName(uscfId, name.trim());
          }
        }
        if (ids.length) {
          console.log(`Seeded leaderboard_names from local JSON (${ids.length} names)`);
        }
      } catch {
        /* no local name cache */
      }
    }

    const snap = await loadSnapshotFromDb();
    if ((!snap || !snap.fetchedAt || !snap.entries.length) && fs.existsSync(LEGACY_CACHE_PATH)) {
      try {
        const disk = JSON.parse(fs.readFileSync(LEGACY_CACHE_PATH, "utf8"));
        if (Array.isArray(disk.entries) && disk.entries.length) {
          await writeSnapshot(
            disk.entries.map((e, idx) => ({
              rank: e.rank ?? idx + 1,
              name: e.name,
              earned: e.earned,
              balance: e.balance,
              redeemed: e.redeemed ?? 0,
            })),
            disk.fetchedAt || new Date().toISOString(),
          );
          console.log(`Seeded leaderboard_snapshot from local JSON (${disk.entries.length} players)`);
        }
      } catch {
        /* ignore bad legacy file */
      }
    }
  } catch (err) {
    console.warn("Leaderboard disk seed skipped:", err.message);
  }
}

async function fetchUscfName(memberId) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const res = await fetch(`${USCF_API}/${memberId}`, {
      headers: { Accept: "application/json" },
    });

    if (res.status === 429) {
      await sleep(Math.min(30000, 2000 * (attempt + 1)));
      continue;
    }

    if (!res.ok) return null;

    const data = await res.json();
    const name = `${data.firstName || ""} ${data.lastName || ""}`.trim();
    return name || null;
  }

  return null;
}

async function publishEntries(entries) {
  if (!lastFetchedAt) return;
  await writeSnapshot(entries, lastFetchedAt);
}

async function resolveMissingNames() {
  if (!lastParsedEntries.length) return;

  const cache = await loadNameCacheFromDb();
  const missingIds = [
    ...new Set(
      lastParsedEntries
        .filter((entry) => entry.uscfId && !cache[entry.uscfId])
        .map((entry) => entry.uscfId),
    ),
  ];

  if (!missingIds.length) {
    await publishEntries(applyCachedNames(lastParsedEntries, cache));
    return;
  }

  console.log(`Resolving ${missingIds.length} USCF names…`);
  let resolved = 0;

  for (const uscfId of missingIds) {
    try {
      const fullName = await fetchUscfName(uscfId);
      if (fullName) {
        cache[uscfId] = fullName;
        await upsertName(uscfId, fullName);
        resolved += 1;
      }
    } catch {
      // Skip failed lookups; sheet name remains as fallback.
    }

    if (resolved > 0 && resolved % SAVE_EVERY === 0) {
      await publishEntries(applyCachedNames(lastParsedEntries, cache));
    }

    await sleep(REQUEST_DELAY_MS);
  }

  await publishEntries(applyCachedNames(lastParsedEntries, cache));
  console.log(`USCF name resolution finished (${Object.keys(cache).length} cached names)`);
}

function queueNameResolution() {
  if (nameResolvePromise) return nameResolvePromise;

  nameResolvePromise = resolveMissingNames()
    .catch((err) => {
      console.error("USCF name resolution failed:", err.message);
    })
    .finally(() => {
      nameResolvePromise = null;
    });

  return nameResolvePromise;
}

async function fetchSheetCsv() {
  const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${SHEET_GID}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Sheet fetch failed (${res.status})`);
  return res.text();
}

/**
 * Try to refresh the shared snapshot. Uses a Postgres advisory lock so only one
 * API instance runs the Sheet + USCF work at a time. Other instances keep serving
 * the existing snapshot.
 */
async function refreshLeaderboardCache({ force = false } = {}) {
  if (refreshPromise && !force) return refreshPromise;

  refreshPromise = (async () => {
    const outcome = await withClient(async (exec, client) => {
      const lock = await client.query("SELECT pg_try_advisory_lock($1) AS ok", [REFRESH_LOCK_KEY]);
      if (!lock.rows[0]?.ok) {
        return { acquired: false };
      }
      try {
        const existing = rowToCache(
          await exec
            .prepare(
              `SELECT entries, total_players, display_limit, fetched_at
               FROM leaderboard_snapshot WHERE id = 1`,
            )
            .get(),
        );
        if (!force && existing && !isStale(existing.fetchedAt)) {
          memoryCache = existing;
          return { acquired: true, cache: existing, skipped: true };
        }

        const csv = await fetchSheetCsv();
        lastParsedEntries = parseLeaderboardRows(parseCsv(csv));
        lastFetchedAt = new Date().toISOString();

        const nameRows = await exec.prepare(`SELECT uscf_id, name FROM leaderboard_names`).all();
        const nameCache = {};
        for (const row of nameRows) nameCache[row.uscf_id] = row.name;

        const withNames = applyCachedNames(lastParsedEntries, nameCache);
        const publicEntries = withNames.map(toPublicEntry);
        await exec
          .prepare(
            `INSERT INTO leaderboard_snapshot (id, entries, total_players, display_limit, fetched_at)
             VALUES (1, ?::jsonb, ?, ?, ?)
             ON CONFLICT (id) DO UPDATE SET
               entries = EXCLUDED.entries,
               total_players = EXCLUDED.total_players,
               display_limit = EXCLUDED.display_limit,
               fetched_at = EXCLUDED.fetched_at`,
          )
          .run(JSON.stringify(publicEntries), publicEntries.length, DISPLAY_LIMIT, lastFetchedAt);

        const cache = {
          entries: publicEntries,
          totalPlayers: publicEntries.length,
          displayLimit: DISPLAY_LIMIT,
          fetchedAt: lastFetchedAt,
        };
        memoryCache = cache;
        console.log(
          `Leaderboard cache refreshed (${lastParsedEntries.length} players, ${Object.keys(nameCache).length} names cached)`,
        );
        return { acquired: true, cache, skipped: false };
      } finally {
        await client.query("SELECT pg_advisory_unlock($1)", [REFRESH_LOCK_KEY]);
      }
    });

    if (!outcome.acquired) {
      console.log("Leaderboard refresh skipped (another instance holds the lock)");
      const fromDb = await loadSnapshotFromDb();
      if (fromDb) memoryCache = fromDb;
      return fromDb || memoryCache || emptyCache();
    }

    if (!outcome.skipped) queueNameResolution();
    return outcome.cache;
  })();

  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
}

async function ensureFreshLeaderboard() {
  await seedFromLegacyDiskIfNeeded();
  const current = memoryCache || (await loadSnapshotFromDb());
  if (current) memoryCache = current;
  if (current && !isStale(current.fetchedAt)) return current;
  return refreshLeaderboardCache({ force: false });
}

async function getLeaderboardCache() {
  if (memoryCache && !isStale(memoryCache.fetchedAt)) return memoryCache;
  try {
    const fromDb = await loadSnapshotFromDb();
    if (fromDb && fromDb.entries.length) {
      memoryCache = fromDb;
      return fromDb;
    }
  } catch (err) {
    console.error("Leaderboard DB read failed:", err.message);
  }
  if (memoryCache) return memoryCache;
  return emptyCache();
}

function startLeaderboardRefreshScheduler() {
  ensureFreshLeaderboard().catch((err) => {
    console.error("Initial leaderboard refresh failed:", err.message);
    loadSnapshotFromDb()
      .then((snap) => {
        if (snap) memoryCache = snap;
      })
      .catch(() => {});
  });

  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = setInterval(() => {
    ensureFreshLeaderboard().catch((err) => {
      console.error("Leaderboard refresh failed:", err.message);
    });
  }, CHECK_MS);
}

module.exports = {
  refreshLeaderboardCache,
  getLeaderboardCache,
  startLeaderboardRefreshScheduler,
  queueNameResolution,
  ensureFreshLeaderboard,
};
