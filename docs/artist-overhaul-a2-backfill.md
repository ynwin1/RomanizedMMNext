# A2.2 — Missing artist profile backfill

Open Admin → Artists → Artist health → Preview backfill. The protected page reads the same bounded catalogue snapshot as health and proposes profiles only for name-only credits with no exact canonical/alternate-name candidate. Broken slugs, matching names and ambiguous matches are not bulk-created; check Artist health. Possible composite credits, malformed IDs and unsupported name lengths require individual review. No fuzzy matching or AI calls.

Suggestions retain the credited display name. Human-readable slugs are generated conservatively from ASCII text, and a deterministic hash suffix handles Burmese-only names or collisions. Slugs remain immutable. The same-name grouping is a hypothesis, not proof of common identity: inspect song evidence and select/confirm only rows representing new artists. The preview alone does not write anything.

An explicit admin confirmation can create up to 25 selected profiles. The server reruns the full preview, requires current selection fingerprints (including the source song evidence), and creates minimal name/slug records with admin attribution via the existing service. Duplicate/changed selections are skipped or reported as failures; partial batches report every outcome. No existing row or song credit is modified, no empty biographical fields are invented, and retries require a refreshed preview. New profiles are intentionally separate from song association repair in A2.4; they have no linked songs until that operation is reviewed.

The migration is not executed automatically on deployment. Do not apply a production batch until the underlying name identities have been verified.
