# A2.4 — Review and repair artist associations

Artist credit records now accept an optional immutable artist document ID alongside the established public slug. Existing song schemas/routes remain backward compatible; the admin editor preserves stored IDs on unchanged credits and clears them when the slug changes. Artist health identifies absent IDs and mismatches.

Admin → Artists → Artist health → Repair associations proposes repairs for songs whose **every** credit resolves by an exact existing slug and known name, or a unique reviewed name/alias. A stored conflicting ID, unknown name, ambiguous candidate, broken slug, duplicate credit, malformed record, or mixed unresolved collaboration requires individual review. Keep the original credited spelling, attach the artist ID/slug, and restore missing reverse MMIDs. Existing reverse references are never deleted by this operation.

Preview is read-only. A selected, confirmed batch of up to 20 songs requires a fresh matching preview fingerprint. Apply uses one Mongo transaction with checked song credit/revision and artist revision, sequential session-bound writes, and no nontransactional fallback. A stale row aborts the entire batch. The operation only modifies artist-credit/association fields plus audit revisions, not lyrics, song metadata, request status, or email notifications. Mongo deployment must support transactions (replica set/Atlas); review the report before applying a real batch. No production data was changed.

Next A3: enforce this identity on all new song creation/edit and ingestion paths, support inline minimal profile creation, and take over canonical association maintenance. A2.3.2 merge apply follows once archived/redirected profiles cannot be reintroduced through legacy writes.
