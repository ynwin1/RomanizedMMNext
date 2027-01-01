# Song request notifications

**Current deployment design: Phase 5 uses the existing web service.** The scheduled-worker and requeue behavior originally proposed in Phases 3–4 below is retained as implementation history; Phase 5 supersedes it. The standalone batch command has been retired. No scheduled service is needed.

## Phase 1 — Durable fulfillment outbox

- Direct song creation and ingestion publishing both call `SongRequestService.fulfillWithSong` only after a canonical Song exists.
- `fulfillAccepted` conditionally performs one MongoDB document update: mark the accepted request completed, set `fulfilledSongMmid`, record the actor/increment the revision, and add optional `fulfillmentNotification: { status: "pending", queuedAt: Date }` if the saved `notifyEmail` passes the existing email validator.
- The request's own ID identifies the notification. The MMID and private email already belong to the same document, so no new email copy or separate queue collection is needed. The recipient is checked again in the update filter so a concurrent address change cannot enqueue incorrectly. A future processor must recheck that the request is completed, the address is still valid, and the song is publicly available.
- The conditional update cannot overwrite an existing linkage or notification. A retry of a completed request with the same song succeeds without changing it; a different song or ineligible request fails. No historical `completed`/`added` records are migrated or queued. Manually changing a status to completed without a song does not queue a notification.
- Missing/invalid legacy addresses do not prevent fulfillment. The public form now preserves an empty optional email as absent; the Discord display placeholder is not persisted as an address.
- The notification is internal persistence metadata, not a public request input, API field or existing admin list field. There is no email provider, processor, API credential, scheduled task, new service or actual delivery in this phase.

**Failure boundary:** The song and request remain distinct documents, as before; song creation can succeed before the request write fails. In that case no notification is queued, and the existing warning/reconciliation behavior is retained. Do not create a duplicate song to retry fulfillment. Ingestion retries reuse the existing canonical song.

## Phase 2 — Email template and Resend adapter

- A pure, reusable English fulfillment template renders HTML and plain text from the canonical published song name, artist list and MMID. It uses inline email-client-friendly styling with an unfilled bordered layout and a black button with white text, escaped catalogue data, and the same shared canonical URL builder used by the public site. The subject includes the canonical song name.
- The provider-neutral `EmailTransport` contract accepts a single recipient, both content formats and a caller-owned idempotency key, and returns the provider's acceptance ID (not proof of inbox delivery).
- The Resend HTTPS adapter uses the existing platform fetch/validation stack, a ten-second timeout, redirect rejection, and a caller-supplied idempotency key. No new npm dependency. It classifies rate limits, quotas, configuration failures, rejections, conflicts and uncertain outcomes without exposing raw provider messages or email addresses in error logs.
- A test-only CLI renders synthetic metadata. By default it previews plain text; `--html` outputs the HTML preview. Neither preview requires credentials or performs network calls. Only `--send` explicitly sends a single **[TEST]** email to the server-configured test address. The button opens the catalogue rather than a fake song. It never queries the request database and is not called by fulfillment/publishing.
- No automated emails are sent yet; no account, domain, API key or environment changes are required for this PR.

### Optional manual test (or wait until Phase 5)

From an authorized local checkout with dependencies installed:

```bash
npm run notifications:test-email
npm run --silent notifications:test-email -- --html > /tmp/romanizedmm-email-preview.html
```

Open the preview HTML in a browser if desired. For a real test, create a Resend sending-only API key and set these **server/shell-only** environment variables securely (not in source control or a public form):

| Variable | Purpose |
| --- | --- |
| `RESEND_API_KEY` | Resend sending-only key |
| `SONG_REQUEST_EMAIL_TEST_TO` | Your own Resend account email address; one recipient only |
| `RESEND_FROM_EMAIL` | Optional bare sender email, e.g. `notifications@romanizedmm.com` only after verifying the domain. Defaults to `onboarding@resend.dev` for the manual test path only. |

Then explicitly run:

```bash
npm run notifications:test-email -- --send
```

The script reads process environment variables; it does not load `.env.local` automatically. Resend limits its test sender to your own account address. An acceptance ID is not a delivery confirmation. If the result is ambiguous, check the Resend dashboard before deliberately sending another test. The test command never retries by itself.

References: [Resend Send email API](https://resend.com/docs/api-reference/emails/send-email), [error codes](https://resend.com/docs/api-reference/errors), [idempotency](https://resend.com/changelog/idempotency-keys). Resend retains keys for 24 hours. Phase 3 implements this safety boundary using a stable request ID key and a persisted fingerprint of the exact payload and provider identity.

## Phase 3 — Durable delivery processor (disabled by default)

Each scheduled batch claims at most ten eligible completed requests, sequentially. Claims are atomic and have a two-minute lease. A process restart can reclaim a due retry or expired lease. The pre-send journal atomically verifies claim ownership, unexpired lease, current completion state, address and MMID, then records the attempt fingerprint and uncertainty marker before any HTTP call. A stale worker cannot replace another worker's result.

States: `pending → sending → sent | retry_wait | failed | uncertain | skipped`. `sent` means accepted by Resend, not confirmed inbox delivery. Missing/malformed addresses and missing songs are skipped before external calls (unless an earlier attempt may already have been accepted, in which case the record is uncertain). The worker never stores a second copy of the address or the rendered body. Retries re-render canonical data and compare the exact payload/credential fingerprint; changed content, recipient or sender/key rotation stops automatic delivery. The per-request idempotency key is derived from the immutable request ID. No new key is created after an uncertain send.

- Up to five processing claims can attempt delivery, with 1m/5m/15m/1h backoff. An expired final lease may receive one additional claim to record its terminal status **without sending**. Retry-After is respected; provider configuration, quota, rate-limit and ambiguous failures pause the batch and persist a cooldown for later batches.
- Retry safety closes 23h after the first journaled attempt (one-hour margin before Resend's 24h key expiry). Lost response, timeout, write failure after provider acceptance, or key conflict are treated conservatively. If retry safety expires or the payload changes after an ambiguous attempt, the notification is `uncertain` and requires manual reconciliation in a later phase.
- Request status/link edits and outbox updates do not overwrite one another's revision metadata. No public API or admin button can initiate sending yet. Worker logs only summary counts, not addresses, keys or provider error messages.
- No provider account, live email, production service, cron schedule, DB migration or external infrastructure is created by this PR. Mongoose declares an outbox-only queue index and sparse cooldown index.

### Historical scheduled runner (retired in Phase 5)

The original scheduled-runner CLI and timestamp cutoff are no longer needed or exposed. The batch processor's internal safety tests remain.

## Phase 4 — Admin monitoring and guarded requeue

Open **Admin → Requests → Request email history** at `/admin/requests/notifications`. The paginated, searchable history shows only records with an actual outbox (including prior terminals) and can be filtered by delivery status. The listing excludes recipients, hashes and lease tokens. Each request detail shows queue/attempt/retry/acceptance timestamps, the provider acceptance ID where available, safe failure categories, and a bounded history of recorded outcomes (up to 16, recorded from this release onward). Legacy requests without outboxes show that no email was queued. The existing request queue and public DTOs are unchanged.

- Preview uses the same production HTML and text renderer with current canonical published song data, in a sandboxed iframe. It never calls the email provider, and is not an archive of an earlier sent email.
- A separately authorized, explicitly confirmed action permits **one manual requeue** for a confirmed, inactive failed notification with a supported failure reason, a valid recipient and published song, no possible prior acceptance, no active lease and a still-safe original retry window (if an attempt was journaled).
- The action compares the failed snapshot atomically, records the authenticated admin and time, preserves queuedAt, attempt counters, recipient/song references, original first-attempt timestamp, fingerprint, provider cooldown and stable per-request idempotency key. It only marks the existing record pending; the worker still enforces activation, payload identity, provider pause and retry-window safety. One requeue increases the total lifetime processing-claim budget from five to at most six; it does not reset the attempt counter.
- Sent, uncertain, skipped, active, expired-window, payload-changed, and previously manually requeued notifications cannot be manually retried. Check the provider dashboard for uncertain outcomes; do not create a replacement or clear the fingerprint. If the original configuration or content has changed, the worker may reject the retry rather than issue a different email.
- Requeuing does not activate the worker or make pre-cutoff notifications eligible. No manual send button, historical backfill, provider credential, schedule or live email is introduced.

## Phase 5 — Event-driven delivery (no additional Render service)

- The shared fulfillment service calls the targeted notification processor only after a new atomic request completion, in both direct song creation and ingestion publishing. Duplicate fulfillment or historical requests are not sent. The existing web service attempts the single email before returning; provider HTTP is limited to ten seconds. Notification exceptions do not fail or undo publication. Requests without a valid notify address have no outbox to claim.
- The processor attempts only the exact request (never scans/sends a historical backlog). An atomic lease and pre-send journal remain in force. A known failure is recorded as `failed` immediately; an ambiguous or conflicting provider result is `uncertain`. Rate/quota cooldowns remain respected. No timer, cron, or automatic retry is configured.
- In **Admin → Requests → Request email history**, click **Retry email** on a confirmed failed email, or open its detail for the failure reason and preview. The click synchronously claims and attempts that notification; it does not just queue a future job. Eligible unstarted pending records and expired claims without a possible previous send can also be attempted from the detail page.
- Retrying an explicitly confirmed non-acceptance can start a new delivery generation (new idempotency key, fresh fingerprint and retry window). This allows a corrected API key, template or retry days later. The original queuedAt, lifetime attempt count and bounded history are preserved. Atomic snapshot comparison, an admin actor, UI freshness token, and lease exclude stale or competing clicks; different generations cannot overlap. An uncertain or already accepted email has no resend button; expired leases with a prior possible acceptance require provider reconciliation. No fresh key is ever created after an ambiguous result. “Sent” means provider accepted, not inbox delivery.
- The standalone batch CLI from Phase 3 is retired. Only newly fulfilled requests receive the event-delivery marker, so historical pending records cannot be sent accidentally. Confirmed historical failures remain eligible for safe manual retries. Enabling the web service is sufficient; no cutoff variable or cron schedule is required.

### Production activation

1. Verify a sending subdomain in Resend, e.g. `updates.romanizedmm.com`, with the provider's DNS records. Make a sending-only API key restricted to that domain, and test explicitly to your own address using the Phase 2 test command. Do not add credentials to Git or chat.
2. Set these server-side variables on the **existing RomanizedMM web service**, preserving all other variables:

| Key | Value |
| --- | --- |
| `RESEND_API_KEY` | Sending-only secret key |
| `RESEND_FROM_EMAIL` | Verified bare email, e.g. `notifications@updates.romanizedmm.com` |
| `SONG_REQUEST_EMAIL_ENABLED` | `false` initially; switch to exactly `true` only after test and approval |
| `MONGODB_URI` | Existing website environment variable, unchanged |

3. Deploy the merged code on the existing web service. Check the authenticated notification history and confirm a test email arrives before enabling. No activation timestamp is needed; remove the obsolete `SONG_REQUEST_EMAIL_START_AT` environment variable if present. Historical pending requests are not backfilled. Save and deploy the enabled configuration, verify the next intentionally fulfilled request in admin and Resend.
4. To pause sending, set the flag to false and deploy; in-flight calls may finish. Existing delivery metadata is preserved. No new paid infrastructure is required.

An interrupted send can remain pending or processing until its lease expires. Inspect the history and retry a safe record explicitly, or reconcile an uncertain one in Resend. There is no guarantee of automatic retry if the server is interrupted or a provider rejects delivery.
