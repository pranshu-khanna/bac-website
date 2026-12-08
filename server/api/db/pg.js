/**
 * PostgreSQL (Aurora) access layer.
 *
 * Connection settings come from the environment (see .env.example):
 *   PGHOST, PGPORT (5432), PGDATABASE (bac_web), PGUSER (bac_app)
 *   AWS_REGION                     region of the cluster (IAM token signing)
 *   DB_IAM_AUTH=false              set to false to use PGPASSWORD instead of an IAM token
 *   PGPASSWORD                     only used when DB_IAM_AUTH=false (local Postgres)
 *   PGSSL=false                    turn TLS off (local Postgres only; Aurora requires TLS)
 *   AWS_PROFILE                    optional, local development only
 *
 * With IAM auth the pool asks for a NEW token every time it opens a connection
 * (tokens are valid for 15 minutes but are only checked at login), so nothing
 * secret is ever stored.
 *
 * The executor API intentionally mirrors the old better-sqlite3 shape so call
 * sites only need `await`:
 *     await db.prepare(sql).get(...params)   -> first row | undefined
 *     await db.prepare(sql).all(...params)   -> rows
 *     await db.prepare(sql).run(...params)   -> { changes, lastInsertRowid }
 *     await db.exec(sql)                     -> multi-statement script
 *     await db.tx(async (t) => { ... })      -> transaction; use `t` inside, same API
 * `?` placeholders are rewritten to $1, $2, ... automatically.
 */
const fs = require("node:fs");
const path = require("node:path");
const tls = require("node:tls");
const { Pool, types } = require("pg");

// ---- Value parsing (keep the same JS shapes the SQLite code produced) -------
types.setTypeParser(20, (v) => Number(v)); // BIGINT (COUNT, SUM) -> number
types.setTypeParser(1700, (v) => parseFloat(v)); // NUMERIC -> number
types.setTypeParser(1082, (v) => v); // DATE -> 'YYYY-MM-DD' string
types.setTypeParser(1184, (v) => new Date(v).toISOString()); // TIMESTAMPTZ -> ISO string

// Tables whose primary key is not an `id` column (no RETURNING id on insert).
const NO_ID_TABLES = new Set([
  "sessions",
  "oauth_states",
  "password_resets",
  "enr_settings",
  "enr_admin_setting",
  "leaderboard_snapshot",
  "leaderboard_names",
]);

/**
 * Translate SQLite-flavoured SQL for Postgres, leaving quoted strings and
 * identifiers alone:
 *  - `?` placeholders -> $1..$n
 *  - mixed-case aliases (`AS offeringId`) are quoted, because Postgres folds
 *    unquoted identifiers to lower case and the app reads camelCase keys.
 */
function toPgSql(sql) {
  const segments = [];
  let cur = "";
  let quote = null;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (quote) {
      cur += ch;
      if (ch === quote) {
        if (sql[i + 1] === quote) {
          cur += sql[i + 1];
          i += 1;
        } else {
          segments.push({ text: cur, quoted: true });
          cur = "";
          quote = null;
        }
      }
    } else if (ch === "'" || ch === '"') {
      segments.push({ text: cur, quoted: false });
      cur = ch;
      quote = ch;
    } else {
      cur += ch;
    }
  }
  segments.push({ text: cur, quoted: Boolean(quote) });

  let n = 0;
  return segments
    .map((seg) => {
      if (seg.quoted) return seg.text;
      return seg.text
        .replace(/\?/g, () => `$${(n += 1)}`)
        .replace(/\bAS\s+([A-Za-z_][A-Za-z0-9_]*)/gi, (m, id) =>
          /[a-z]/.test(id) && /[A-Z]/.test(id) ? m.replace(id, `"${id}"`) : m,
        );
    })
    .join("");
}

/** Flatten `.get(a, b)` / `.get([a, b])` style arguments. */
function flatParams(args) {
  if (args.length === 1 && Array.isArray(args[0])) return args[0];
  return args;
}

/** JS values pg can't bind as-is (booleans are fine, undefined -> NULL). */
function normalizeParams(params) {
  return params.map((p) => (p === undefined ? null : p));
}

function insertTable(sql) {
  const m = /^\s*INSERT\s+INTO\s+"?(\w+)"?/i.exec(sql);
  return m ? m[1].toLowerCase() : null;
}

function makeExecutor(runQuery) {
  const query = (sql, params = []) => runQuery(toPgSql(sql), normalizeParams(params));

  const exec = {
    query,
    async rows(sql, params = []) {
      return (await query(sql, params)).rows;
    },
    async row(sql, params = []) {
      return (await query(sql, params)).rows[0];
    },
    /** Multi-statement script (no parameters). */
    async exec(sql) {
      await runQuery(sql, []);
    },
    prepare(sql) {
      const table = insertTable(sql);
      const wantsId =
        table && !NO_ID_TABLES.has(table) && !/\bRETURNING\b/i.test(sql);
      return {
        async get(...args) {
          return (await query(sql, flatParams(args))).rows[0];
        },
        async all(...args) {
          return (await query(sql, flatParams(args))).rows;
        },
        async run(...args) {
          const res = await query(wantsId ? `${sql} RETURNING id` : sql, flatParams(args));
          return {
            changes: res.rowCount ?? 0,
            lastInsertRowid: wantsId ? res.rows[0]?.id : undefined,
          };
        },
      };
    },
  };
  return exec;
}

// ---- Pool ------------------------------------------------------------------
let pool;
let signer;

function wantsIam() {
  return String(process.env.DB_IAM_AUTH ?? "true").toLowerCase() !== "false";
}

function getSigner() {
  if (signer) return signer;
  const { Signer } = require("@aws-sdk/rds-signer");
  const { fromNodeProviderChain } = require("@aws-sdk/credential-providers");
  signer = new Signer({
    hostname: process.env.PGHOST,
    port: Number(process.env.PGPORT || 5432),
    region: process.env.AWS_REGION || "us-east-2",
    username: process.env.PGUSER || "bac_app",
    credentials: fromNodeProviderChain(
      process.env.AWS_PROFILE ? { profile: process.env.AWS_PROFILE } : {},
    ),
  });
  return signer;
}

function sslConfig() {
  if (String(process.env.PGSSL ?? "true").toLowerCase() === "false") return false;
  // Aurora cluster endpoints can present either an RDS-CA certificate or a public Amazon one
  // (Amazon Root CA 1). Trust both: Node's built-in roots + the official RDS bundle.
  const bundle = path.join(__dirname, "postgres", "rds-global-bundle.pem");
  return {
    ca: [...tls.rootCertificates, fs.readFileSync(bundle, "utf8")],
    rejectUnauthorized: true,
  };
}

function getPool() {
  if (pool) return pool;
  if (!process.env.PGHOST) {
    throw new Error("PGHOST is not set. Configure the Aurora connection in server/api/.env.");
  }
  pool = new Pool({
    host: process.env.PGHOST,
    port: Number(process.env.PGPORT || 5432),
    database: process.env.PGDATABASE || "bac_web",
    user: process.env.PGUSER || "bac_app",
    // pg calls this for every NEW connection, so each login gets a fresh IAM token.
    password: wantsIam() ? () => getSigner().getAuthToken() : process.env.PGPASSWORD,
    ssl: sslConfig(),
    max: Number(process.env.PGPOOL_MAX || 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
    // Recycle connections well inside the 15-minute token window is NOT required (the token is
    // only checked at login), but a max lifetime keeps connections healthy across failovers.
    maxLifetimeSeconds: 3600,
  });
  pool.on("error", (err) => {
    console.error("[pg] idle client error:", err.message);
  });
  return pool;
}

const root = makeExecutor((sql, params) => getPool().query(sql, params));

/** Run `fn(t)` inside BEGIN/COMMIT on a single connection. */
async function tx(fn) {
  const client = await getPool().connect();
  const t = makeExecutor((sql, params) => client.query(sql, params));
  t.tx = (inner) => inner(t); // nested calls just join the outer transaction
  try {
    await client.query("BEGIN");
    const result = await fn(t);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* connection already broken */
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Borrow one pool connection for the duration of `fn`. Use this when several
 * queries must share session state (e.g. advisory locks).
 * `fn(exec, client)` — `exec` has the same prepare/query API as getDb().
 */
async function withClient(fn) {
  const client = await getPool().connect();
  const exec = makeExecutor((sql, params) => client.query(sql, params));
  try {
    return await fn(exec, client);
  } finally {
    client.release();
  }
}

async function close() {
  if (pool) {
    await pool.end();
    pool = undefined;
  }
}

/** Resolves when a connection can be opened and a query answered. */
async function ping() {
  const r = await root.row("SELECT current_database() AS db, current_user AS usr, version() AS v");
  return r;
}

const db = Object.assign(root, { tx, close, ping, withClient });

/** Shared executor (the pool connects lazily on first query). Call sites: `await getDb().prepare(sql).get()`. */
function getDb() {
  return db;
}

module.exports = { getDb, db, tx, close, ping, withClient, toPgSql, makeExecutor };
