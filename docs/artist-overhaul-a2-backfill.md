# Missing artists

Open Admin → Artists → Missing artists. The list shows name-only song credits with no matching artist profile. Expand the song count to verify each identity, select the artists, then choose **Create & link artists**.

The action creates sparse profiles, attaches their IDs/slugs to the selected name-only credits, and adds reverse song references in one MongoDB transaction. Other credits and song metadata are unchanged. Shared songs are written once. Selection is revalidated against current credit contents and revisions; a stale or failed batch is rejected without a nontransactional fallback. No AI or external API calls are made.

Composite or conflicting names, malformed/duplicate credits and oversized candidates require individual review. Existing-profile associations and other legacy issues remain separate in Artist health. Each batch is bounded to 25 artists and 250 distinct songs; repeat as needed. No production migration runs automatically.
