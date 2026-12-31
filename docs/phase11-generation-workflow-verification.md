# P11.6 — AI generation workflow verification

This phase adds a cross-workflow regression test. It does not call OpenAI or mutate production songs.

## Automated checks

- Direct admin Create Song uses the shared catalogue-aware `ContentGenerationService`.
- Song-request ingestion uses the same service for missing Romanization, English Meaning, and editorial metadata.
- Both receive a bounded seven-song reference lookup, once per Romanization action only.
- Generated content preserves blank lines and produces aligned canonical Lyrics V2 rows.
- Request workflow transitions to `ready_for_review` only after all generated content is stored.
- Meaning and metadata generation alone do not look up Romanization references.

## Manual acceptance checks (local admin, non-production song)

1. Open `/admin/songs/new`, paste Burmese lyrics with a section break, then click Auto-generate.
2. Verify the aligned V2 editor rows, English meanings, About, and When to listen; adjust a row manually.
3. Click Auto-generate again and verify the confirmation prevents overwriting until explicitly confirmed. Cancel preserves edits.
4. Process a song request, save its Burmese source, and verify it reaches review with aligned Romanization/Meaning and generated metadata.
5. Publish a reviewed request and verify the destination song page reads V2.
6. Use `/admin/lyrics-health` to verify the song is healthy or review any flagged diagnostics.

No automated test calls the live model; CI cannot establish subjective Romanization quality. Human review remains required.

## Provider configuration and recovery

- `OPENAI_CONTENT_MODEL` defaults to `gpt-6.2-sol`; set a supported model explicitly in Render to control future migrations.
- Moodometer follows the same model unless `MOODOMETER_MODEL` explicitly overrides it. Stored historical model versions remain unchanged.
- `OPENAI_CONTENT_TIMEOUT_MS` optionally bounds each catalogue provider call (default 90 seconds; accepted range 1–180 seconds). A multi-stage workflow may take longer than one call.
- Check Render for `OpenAI content generation started/completed/failed` logs. They include stage, model, duration, status and provider request ID when available. They omit credentials, lyrics and provider response text.
- After deploying a model change, generate one unpublished test song and a Moodometer preview before processing a large backlog. Check the aligned lines and editorial results manually.
- On a failed ingestion, reopen the draft and retry only after resolving the reported issue. Completed stages are checkpointed; no automatic paid retries are initiated.
