/**
 * Consolidate enr_page_paragraphs to one HTML body per page_id,
 * fold former fields/links into that HTML, then drop those tables.
 */

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function looksLikeHtml(text) {
  return /<[a-z][\s\S]*>/i.test(String(text || ""));
}

function plainToHtmlBlock(text) {
  const raw = String(text || "").trim();
  if (!raw) return "";
  if (looksLikeHtml(raw)) return raw;
  return `<p>${escapeHtml(raw).replace(/\n/g, "<br>")}</p>`;
}

function tableExists(db, name) {
  return Boolean(
    db.prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?`).get(name),
  );
}

function buildHtmlForPage(db, pageId) {
  const parts = [];

  const paras = db
    .prepare(
      `SELECT body FROM enr_page_paragraphs WHERE page_id = ? ORDER BY sort_order, id`,
    )
    .all(pageId);
  paras.forEach((row) => {
    const block = plainToHtmlBlock(row.body);
    if (block) parts.push(block);
  });

  if (tableExists(db, "enr_page_fields")) {
    const fields = db
      .prepare(
        `SELECT label, value, href FROM enr_page_fields WHERE page_id = ? ORDER BY sort_order, id`,
      )
      .all(pageId);
    if (fields.length) {
      const rows = fields
        .map((f) => {
          const value = f.href
            ? `<a href="${escapeHtml(f.href)}">${escapeHtml(f.value)}</a>`
            : escapeHtml(f.value);
          return `<tr><th>${escapeHtml(f.label)}</th><td>${value}</td></tr>`;
        })
        .join("");
      parts.push(`<table class="enr-body-facts"><tbody>${rows}</tbody></table>`);
    }
  }

  if (tableExists(db, "enr_page_links")) {
    const links = db
      .prepare(
        `SELECT label, href FROM enr_page_links WHERE page_id = ? ORDER BY sort_order, id`,
      )
      .all(pageId);
    if (links.length) {
      const items = links
        .map(
          (l) =>
            `<li><a href="${escapeHtml(l.href)}">${escapeHtml(l.label)}</a></li>`,
        )
        .join("");
      parts.push(`<ul class="enr-body-links">${items}</ul>`);
    }
  }

  return parts.join("\n").trim();
}

function migratePageBodyHtml(db) {
  if (!db) throw new Error("migratePageBodyHtml requires a db handle");
  if (!tableExists(db, "enr_page_paragraphs")) return { migrated: 0 };

  const needsWork =
    tableExists(db, "enr_page_fields") ||
    tableExists(db, "enr_page_links") ||
    Boolean(
      db
        .prepare(
          `SELECT page_id FROM enr_page_paragraphs GROUP BY page_id HAVING COUNT(*) > 1 LIMIT 1`,
        )
        .get(),
    );

  if (!needsWork) {
    // Still ensure uniqueness index exists.
    db.exec(
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_enr_page_paragraphs_one_per_page ON enr_page_paragraphs(page_id)`,
    );
    return { migrated: 0 };
  }

  const pageIds = db.prepare(`SELECT id AS page_id FROM enr_pages`).all().map((r) => r.page_id);

  const delParas = db.prepare(`DELETE FROM enr_page_paragraphs WHERE page_id = ?`);
  const insertPara = db.prepare(
    `INSERT INTO enr_page_paragraphs (page_id, body, sort_order) VALUES (?, ?, 0)`,
  );

  const prevFk = db.pragma("foreign_keys", { simple: true });
  db.pragma("foreign_keys = OFF");
  try {
    const run = db.transaction(() => {
      let migrated = 0;
      for (const pageId of pageIds) {
        const html = buildHtmlForPage(db, pageId);
        delParas.run(pageId);
        if (html) {
          insertPara.run(pageId, html);
          migrated += 1;
        }
      }

      // Remove orphaned paragraph rows for deleted pages.
      db.exec(
        `DELETE FROM enr_page_paragraphs WHERE page_id NOT IN (SELECT id FROM enr_pages)`,
      );

      db.exec(`DROP TABLE IF EXISTS enr_page_fields`);
      db.exec(`DROP TABLE IF EXISTS enr_page_links`);
      db.exec(
        `CREATE UNIQUE INDEX IF NOT EXISTS idx_enr_page_paragraphs_one_per_page ON enr_page_paragraphs(page_id)`,
      );
      return migrated;
    });

    const migrated = run();
    return { migrated };
  } finally {
    db.pragma(`foreign_keys = ${prevFk ? "ON" : "OFF"}`);
  }
}

module.exports = {
  migratePageBodyHtml,
  escapeHtml,
  plainToHtmlBlock,
};
