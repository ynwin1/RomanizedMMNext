# Song request notifications

## Phase 1 — Durable fulfillment outbox

- Direct song creation and ingestion publishing both call `SongRequestService.fulfillWithSong` only after a canonical Song exists.
- `fulfillAccepted` conditionally performs one MongoDB document update: mark the accepted request completed, set `fulfilledSongMmid`, record the actor/increment the revision, and add optional `fulfillmentNotification: { status: "pending", queuedAt: Date }` if the saved `notifyEmail` passes the existing email validator.
- The request's own ID identifies the notification. The MMID and private email already belong to the same document, so no new email copy or separate queue collection is needed. The recipient is checked again in the update filter so a concurrent address change cannot enqueue incorrectly. A future processor must recheck that the request is completed, the address is still valid, and the song is publicly available.
- The conditional update cannot overwrite an existing linkage or notification. A retry of a completed request with the same song succeeds without changing it; a different song or ineligible request fails. No historical `completed`/`added` records are migrated or queued. Manually changing a status to completed without a song does not queue a notification.
- Missing/invalid legacy addresses do not prevent fulfillment. The public form now preserves an empty optional email as absent; the Discord display placeholder is not persisted as an address.
- The notification is internal persistence metadata, not a public request input, API field or existing admin list field. There is no email provider, processor, API credential, scheduled task, new service or actual delivery in this phase.

**Failure boundary:** The song and request remain distinct documents, as before; song creation can succeed before the request write fails. In that case no notification is queued, and the existing warning/reconciliation behavior is retained. Do not create a duplicate song to retry fulfillment. Ingestion retries reuse the existing canonical song.

## Phase 2 — Email template and Resend adapter

- A pure, reusable English fulfillment template renders HTML and plain text from the canonical published song name, artist list and MMID. It uses the site's Taunggyi Mist palette, inline email-client-friendly styling, escaped catalogue data, and the same shared canonical URL builder used by the public site.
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

References: [Resend Send email API](https://resend.com/docs/api-reference/emails/send-email), [error codes](https://resend.com/docs/api-reference/errors), [idempotency](https://resend.com/changelog/idempotency-keys). Resend retains keys for 24 hours. Phase 3 must persist the stable key and identical payload for any ambiguous attempt, stop automatic retries before the provider's deduplication window expires, and avoid sending with a new key just to resolve an uncertain outcome.

## Remaining phases

3. Durable processor, claim/recovery, retry and idempotency policies; disabled production sending by default. Add any query indexes required by that processor.
4. Admin status/history, preview and explicit retry controls.
5. Verified domain, test delivery and explicitly authorized production activation. No historical backfill.
