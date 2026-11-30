#!/usr/bin/env node
/**
 * Step-by-step connectivity check for Aurora / RDS PostgreSQL.
 * Tells you WHICH layer is failing: DNS -> TCP -> TLS -> login.
 *
 *   PGHOST=<cluster-endpoint> PGUSER=<user> PGPASSWORD=<pw> PGDATABASE=<db> \
 *     node server/api/db/postgres/check-connection.js
 *
 * or:  DATABASE_URL=postgres://user:pw@host:5432/db node .../check-connection.js
 *
 * Only PGHOST is needed for the DNS / TCP / TLS steps. The login step also
 * needs `npm i pg` and the user/password/database.
 */
const dns = require("node:dns").promises;
const net = require("node:net");
const tls = require("node:tls");
const https = require("node:https");

function fromUrl() {
  if (!process.env.DATABASE_URL) return {};
  const u = new URL(process.env.DATABASE_URL);
  return {
    host: u.hostname,
    port: u.port || "5432",
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, ""),
  };
}

const url = fromUrl();
const cfg = {
  host: process.env.PGHOST || url.host,
  port: Number(process.env.PGPORT || url.port || 5432),
  user: process.env.PGUSER || url.user,
  password: process.env.PGPASSWORD || url.password,
  database: process.env.PGDATABASE || url.database || "postgres",
};

const ok = (m) => console.log(`  OK    ${m}`);
const bad = (m) => console.log(`  FAIL  ${m}`);
const hint = (m) => console.log(`        -> ${m}`);

function myPublicIp() {
  return new Promise((resolve) => {
    https
      .get("https://checkip.amazonaws.com", { timeout: 5000 }, (res) => {
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => resolve(d.trim()));
      })
      .on("error", () => resolve(null))
      .on("timeout", () => resolve(null));
  });
}

function tcp(host, port, ms = 8000) {
  return new Promise((resolve) => {
    const s = net.connect({ host, port });
    const t = setTimeout(() => {
      s.destroy();
      resolve({ ok: false, code: "TIMEOUT" });
    }, ms);
    s.once("connect", () => {
      clearTimeout(t);
      s.destroy();
      resolve({ ok: true });
    });
    s.once("error", (e) => {
      clearTimeout(t);
      resolve({ ok: false, code: e.code || e.message });
    });
  });
}

// Postgres SSLRequest: 8 bytes (length=8, code=80877103). Server answers 'S' (yes) or 'N' (no).
function sslProbe(host, port, ms = 8000) {
  return new Promise((resolve) => {
    const s = net.connect({ host, port });
    const t = setTimeout(() => {
      s.destroy();
      resolve({ ok: false, code: "TIMEOUT" });
    }, ms);
    s.once("connect", () => s.write(Buffer.from([0, 0, 0, 8, 4, 210, 22, 47])));
    s.once("data", (b) => {
      clearTimeout(t);
      s.destroy();
      resolve({ ok: true, answer: String.fromCharCode(b[0]) });
    });
    s.once("error", (e) => {
      clearTimeout(t);
      resolve({ ok: false, code: e.code || e.message });
    });
  });
}

(async () => {
  if (!cfg.host) {
    console.error("Set PGHOST (or DATABASE_URL) to the Aurora cluster endpoint first.");
    process.exit(2);
  }
  console.log(`Target: ${cfg.host}:${cfg.port}  db=${cfg.database}  user=${cfg.user || "(unset)"}\n`);

  // 1) DNS
  console.log("1. DNS");
  let addrs = [];
  try {
    addrs = await dns.lookup(cfg.host, { all: true });
    ok(`${cfg.host} -> ${addrs.map((a) => a.address).join(", ")}`);
    const priv = addrs.every((a) =>
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address),
    );
    if (priv) {
      hint("Resolves to a PRIVATE VPC address. Your laptop can only reach it through a VPN,");
      hint("an SSH tunnel / SSM port-forward via a bastion, or from inside the VPC.");
    }
  } catch (e) {
    bad(`${e.code || e.message}`);
    hint("Typo in the endpoint, or you copied the console page URL instead of the");
    hint("'Endpoint' value (xxx.cluster-xxxx.<region>.rds.amazonaws.com).");
    process.exit(1);
  }

  // 2) TCP
  console.log("\n2. TCP port " + cfg.port);
  const conn = await tcp(cfg.host, cfg.port);
  if (conn.ok) {
    ok("port is open");
  } else {
    bad(conn.code);
    const ip = await myPublicIp();
    if (conn.code === "TIMEOUT") {
      hint("Packets are being silently dropped -> almost always a Security Group / network issue:");
      hint(`  * the cluster's Security Group needs an inbound rule: PostgreSQL, TCP ${cfg.port},`);
      hint(`    source = your public IP${ip ? ` (${ip}/32)` : ""}  (or the app's security group)`);
      hint("  * the instance must be 'Publicly accessible = Yes' AND in a subnet whose route");
      hint("    table has an Internet Gateway route. Aurora defaults to NOT public.");
      hint("  * a corporate/home firewall may block outbound 5432.");
    } else if (conn.code === "ECONNREFUSED") {
      hint("Host reached but nothing is listening: wrong port, or the instance is stopped/rebooting.");
    } else {
      hint("Network error: check VPN / proxy / local firewall.");
    }
    process.exit(1);
  }

  // 3) TLS
  console.log("\n3. TLS");
  const ssl = await sslProbe(cfg.host, cfg.port);
  if (!ssl.ok) {
    bad(ssl.code);
  } else if (ssl.answer === "S") {
    ok("server supports TLS (Aurora requires it by default on PG 15+ / rds.force_ssl)");
    hint("In node-postgres use { ssl: { rejectUnauthorized: true, ca: <rds-global-bundle.pem> } }");
    hint("Bundle: https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem");
  } else {
    ok("server answered 'N' (TLS not offered)");
  }

  // 4) Login
  console.log("\n4. Login");
  let Client;
  try {
    ({ Client } = require("pg"));
  } catch {
    bad("the 'pg' package is not installed");
    hint("cd server/api && npm i pg   (then re-run)");
    process.exit(1);
  }
  if (!cfg.user || !cfg.password) {
    bad("PGUSER / PGPASSWORD not set; skipping login test");
    process.exit(1);
  }
  const attempts = [
    { label: "TLS (no cert check)", ssl: { rejectUnauthorized: false } },
    { label: "plain (no TLS)", ssl: false },
  ];
  let connected = false;
  for (const a of attempts) {
    const client = new Client({ ...cfg, ssl: a.ssl, connectionTimeoutMillis: 10000 });
    try {
      await client.connect();
      const r = await client.query(
        "select version() as v, current_user as u, current_database() as d, inet_server_addr()::text as ip",
      );
      ok(`${a.label}: connected as ${r.rows[0].u} to ${r.rows[0].d}`);
      console.log(`        ${r.rows[0].v}`);
      await client.end();
      connected = true;
      break;
    } catch (e) {
      bad(`${a.label}: ${e.code || ""} ${e.message}`);
      const m = String(e.message);
      if (/PAM authentication failed|password authentication failed/i.test(m)) {
        hint("Network is fine; the credential was rejected. If you are using an IAM token:");
        hint("  * tokens expire after 15 minutes -> generate a fresh one right before running");
        hint("  * PGUSER must be a DB user granted IAM:  GRANT rds_iam TO <user>;");
        hint("  * the token must be made for the SAME host, port, region and user:");
        hint("      aws rds generate-db-auth-token --hostname <host> --port 5432 \\");
        hint("        --region <region> --username <user> [--profile <profile>]");
        hint("  * your IAM identity needs rds-db:connect on arn:aws:rds-db:<region>:<acct>:dbuser:<cluster-resource-id>/<user>");
        hint("  * quote the token in the shell ('...'): it contains & and other special characters");
        hint("With password auth instead: master user is usually 'postgres'.");
      } else if (/database .* does not exist/i.test(m)) {
        hint(`Connect to database 'postgres' first, then: CREATE DATABASE ${cfg.database};`);
      } else if (/no pg_hba.conf entry/i.test(m)) {
        hint("Server rejects this connection mode: use TLS (ssl option) - Aurora requires it.");
      } else if (/SSL|certificate/i.test(m)) {
        hint("TLS problem: supply the RDS CA bundle, or temporarily use rejectUnauthorized:false.");
      }
      try {
        await client.end();
      } catch {
        /* ignore */
      }
    }
  }
  process.exit(connected ? 0 : 1);
})();
