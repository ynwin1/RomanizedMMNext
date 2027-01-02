# RomanizedMM artist overhaul — rollout checklist

Milestones 1–4 (A1–A9) build an artist identity catalogue, forward/reverse song associations, useful public pages, sourced research, editorial moderation, private artist questionnaires and community corrections. M5 (favorites, rankings, profile snapshots) is deliberately deferred. No automated production backfill or duplicate merge is part of deployment.

## Before deployment

- Confirm normal GitHub CI (module boundaries, TypeScript, tests, Next build) is green and deploy the merged master through the normal RomanizedMM hosting workflow.
- Confirm Mongo supports multi-document transactions (replica set or Atlas). New writes involving song-credit synchronization, association repair, duplicate merging, candidate acceptance, and invitation submission require them. They fail rather than fall back to partial nontransactional writes. Verify in a staging database if possible.
- Check existing Spotify client credentials only if using provider lookup. No API calls are required to use manual capture. Community correction rate limiting uses ARTIST_COMMUNITY_RATE_LIMIT_SECRET, COVER_RATE_LIMIT_SECRET or CLERK_SECRET_KEY; missing secrets fail closed, as does unavailable Mongo.
- Verify the new collection indexes (artist suggestions: unique fingerprint; invitations: unique token hash; community rate buckets: TTL) are created in the target database through normal Mongoose index management. Never drop existing indexes or collections blindly.
- Review mobile/desktop catalogue and artist profile on deployed site. Check anonymous access and noindex on the invitation and suggestion pages; review in your preferred theme.

## Populate existing catalogue safely

1. Admin → Artists → Artist health. Inspect missing profiles, exact/ambiguous credit matches, duplicates, broken slugs and reverse references.
2. Open Missing artists from Artists. Select verified names and create profiles with their song links in one transaction. No composite or ambiguous credit is guessed. Repeat until the ready count is zero.
3. Review duplicate pairs manually under Merge; select the target carefully. Archive source only after inspecting the exact merge preview. The original artist metadata is retained, source URLs redirect, and only explicit forward song credits are transferred. Research associated with an archived source cannot publish to it.
4. Run Association repair from Artist health in reviewed batches. Refresh after any stale result. Verify songs now resolve to canonical profiles, and reverse references reflect those songs. The batch guard also checks aggregate reference capacity inside the transaction.
5. Re-run health and review remaining unresolved or conflicting identities manually. Do not use fuzzy matching to force them. Artist page/catalogue song totals derive from forward credits; historical reverse references alone are not evidence of identity.

## Day-to-day artist research

- New song and ingestion publication workflows resolve credits to active canonical artist IDs or let the admin explicitly create a minimal profile.
- Artist edit → Research: find a Spotify candidate from existing linked track metadata or provide a known Spotify profile URL; confirm identity. Only missing supported platform fields are staged.
- Capture Eternal Gosh / Team 143's existing replies if still available. Enter only supported confirmed details, attach public evidence or a private response note, then open the Research queue. Nothing publishes automatically.
- Accept or reject individual suggested fields against the latest profile value. Lists are full replacements; check values carefully. Private evidence and review history remain admin-only.
- Artist Research → Artist outreach: generate a one-use 30-day private invite, copy the message and send yourself. Mark sent to schedule a seven-day due follow-up; mark follow-up when actually sent. Responses enter the same research queue. The form accepts both English/Burmese text; the invitation is not proof of identity.
- Public artist profiles → Suggest an update: listeners can propose one sourced correction. Moderation is mandatory. The public route is rate-limited and noindex; no public user accounts or favorites were introduced.

## Verification after initial backfill

- Check a richly populated artist, a minimal profile, a collaborator, an old renamed/merged URL, an unlinked legacy song, and a new test song in a nonproduction environment.
- Confirm artist directory filters, counts, search (English, Burmese, aliases), pagination, profile co-credits, and navigation are consistent.
- Verify source notes and invite hashes never appear on public pages or in client results; verify stale/replayed invites cannot create duplicate proposals.
- Monitor research queue for spam and outreach for expired links. Existing records remain untouched unless explicitly reviewed.

The code and automated tests do not establish the completeness or correctness of actual production musician facts. Only source review and the above operator steps can do that.
