# Artist overhaul: A1 — data and architecture audit

A1 is an intentionally read-only inventory. Milestone 5 (user favorites, rankings and snapshots) is deferred. No data, artist identity, public page, external integration, AI model, or publication behavior changes in this phase.

## Existing architecture findings

| Finding (source on master when A1 began) | Consequence |
| --- | --- |
| `modules/artists/infrastructure/artist.model.ts`, `modules/artists/application/artist.validation.ts`, and `app/admin/artists/artist-form.tsx` require name, slug, image URL, type and at least one genre at the application boundary. The underlying Mongo identity is already exposed as `id`. | Creating a profile for a credited artist with minimal reliable information is unnecessarily hard. A2 should support sparse profiles without inventing values. |
| `modules/songs/application/song.validation.ts` permits `artistName: [{name, slug?}]`. The direct admin form intentionally permits name-only artists, including Spotify/request imports. `SongService.createSong/updateSong` do not resolve slugs or reconcile artist song lists. | A song can display a credited artist without a navigable profile or a corresponding reverse song reference; non-existent slugs are possible. |
| The ingestion resolver snapshots artist ID/name/slug when an existing artist is chosen, but `content-draft-completeness.ts` checks only that an artist entry exists. `publishing.service.ts` accepts unresolved artists and stores their name without slug. It adds reverse references only for resolved artists after the song is created. | The alternative ingestion path can also publish name-only credits; a partial failure can leave discrepancies. |
| Artist records independently store `songs: number[]`, manually editable via the admin profile form. Public artist profiles/catalogue read that array and render the supplied MMIDs. The song-side record stores artist names and optional slugs. | Two independent representations can drift. Even a linked song may be omitted from an artist's public page. A2 must reconcile both forms and A3 must maintain a single authoritative association. |
| Slug is unique and immutable in the editor. Profile search uses name/slug in admin and name in the public catalogue. No alias field or source/provenance tracking exists. | Preserve URLs and existing Mongo IDs; add aliases and reviewed identity matching rather than deriving permanent identity from display name. Same name is not proof of the same artist. |
| Existing biography, banner, socials and members are optional; the profile already has a missing-photo fallback. | Basic profiles can be made practical without fabricating artist data. |
| Recent SEO changes reference artist entities by existing canonical slugs; artist pages expose the currently listed songs in JSON-LD. | Preserve both localized URL/structured identity behavior while fixing associations; do not publish empty or inaccurate schema metadata. |
| Legacy artist POST route calls the create service without an explicit admin check in the handler; existing middleware does not itself require admin on the API. | Review authorization and consumers before introducing any new profile creation path. This is a source finding, not a live endpoint test. |
| Legacy by-artist song API performs a regex name lookup rather than a canonical artist identity lookup. | Do not use that endpoint as the audit's source of truth; review the legacy API during A2/A3. |

## Read-only admin report

Visit **Admin → Artists → Artist health** after deployment. It reads bounded projections from song and artist collections, with no lyrics, mutations, AI, external requests or background jobs. Authorization happens before catalogue reads. Both scans must complete; if either errors or exceeds 10,000 records the report fails closed instead of showing a misleading partial total. The read limit can be revisited when the catalogue grows.

The report distinguishes:

- Existing unambiguous stored slugs, name-only exact candidates, ambiguous names, unmatched names, dangling/ambiguous slugs, name/slug discrepancies and malformed/repeated credits.
- Possible duplicate profiles based on exact slug or conservative normalized name (Unicode NFC, whitespace and case only; no transliteration, punctuation removal or fuzzy auto-match).
- Song-side slug links missing from the artist song array, obsolete MMIDs, duplicate/invalid reverse entries, and stored song references without an explicit song-side slug. A legacy name-only credit may explain the last kind; do not automatically remove it.
- Informational missing metadata. URL syntax is not evidence of availability or rights. Missing biographies and photos do not mean an artist is invalid.

Counts are for the full scan; issue tables are paginated. A name count is not an exact artist population count, and a slug link is not a guarantee that two names represent the same performer. The two collections are read independently; concurrent edits may cause temporary discrepancies. Rerun the report before applying a later repair. No production data was accessed during development.

## Next phases

A2: first review production audit findings. Allow sparse artist profiles and introduce aliases/identity-ready song references while preserving old slugs and IDs. Preview backfills and require review for ambiguity; reconcile references without erasing old evidence, with revisions, repeatability and an undo/backup strategy. Review legacy write access before exposing new artist creation flows.

A3: integrate reliable shared resolution into direct song create/edit, request imports, and ingestion publication. Avoid publishing unresolved artists by mistake, and maintain association integrity on create, edit, removal and retry. Preserve current request fulfillment and other workflows.

A4–A9: public experience, enrichment, direct submissions and moderation. A10–A11 remain future work.
