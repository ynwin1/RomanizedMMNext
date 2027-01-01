# A2.3.1 — Duplicate artist merge preview

Artist health already flags same names, reviewed aliases and slug collisions, but these are only candidates. Open Admin → Artists → Artist health → Preview merge, enter the duplicate source slug and the canonical target slug, then inspect the exact source-linked song changes, combined aliases, existing song references and metadata differences.

The preview is deliberately read-only. It preserves unrelated credits and existing credited spellings, proposes deduplicating source/target credits on the same song, and never adds unrecognized song spellings as artist aliases. Name-only credits are left for association repair. Source-only artwork, biography, socials and other fields are flagged, not silently overwritten. Legacy likes are not user favorites and are not combined. Malformed IDs or over-limit unions block a future operation.

**Why split A2.3:** a mutation that archives a duplicate and rewrites links must not be exposed while direct song creation and legacy ingestion can still write arbitrary/unresolved slugs. A2.3.2 (apply) is to follow A2.4 and A3 canonical-credit integrity work. It must preserve source archives and public URL redirects, guard concurrent revisions and execute cross-collection changes atomically. The full preview fingerprint is intended for stale selection protection; this first read-only phase does not enable merge writes.

No production artist or song records were changed.
