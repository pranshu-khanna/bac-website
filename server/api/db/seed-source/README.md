# Enrichment seed sources (legacy JS)

These files are **not** used at runtime. The site loads enrichment sections,
programs, and calendar rows from SQLite (`auth.sqlite` `enr_*` tables).

They exist only so `generate_enrichment_seed.js` can rebuild
`enrichment_seed.sql` from the original mirrored content.

Runtime code path: `services/enrichmentStore.js` → SQLite.
