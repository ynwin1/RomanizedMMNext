# Song request notifications — Phase 1: durable fulfillment outbox

- Direct song creation and ingestion publishing both call `SongRequestService.fulfillWithSong` only after a canonical Song exists.
- `fulfillAccepted` conditionally performs one MongoDB document update: mark the accepted request completed, set `fulfilledSongMmid`, record the actor/increment the revision, and add optional `fulfillmentNotification: { status: "pending", queuedAt: Date }` if the saved `notifyEmail` passes the existing email validator.
- The request's own ID identifies the notification. The MMID and private email already belong to the same document, so no new email copy or separate queue collection is needed. The recipient is checked again in the update filter so a concurrent address change cannot enqueue incorrectly. A future processor must recheck that the request is completed, the address is still valid, and the song is publicly available.
- The conditional update cannot overwrite an existing linkage or notification. A retry of a completed request with the same song succeeds without changing it; a different song or ineligible request fails. No historical `completed`/`added` records are migrated or queued. Manually changing a status to completed without a song does not queue a notification.
- Missing/invalid legacy addresses do not prevent fulfillment. The public form now preserves an empty optional email as absent; the Discord display placeholder is not persisted as an address.
- The notification is internal persistence metadata, not a public request input, API field or existing admin list field. There is no email provider, processor, API credential, scheduled task, new service or actual delivery in this phase.

**Failure boundary:** The song and request remain distinct documents, as before; song creation can succeed before the request write fails. In that case no notification is queued, and the existing warning/reconciliation behavior is retained. Do not create a duplicate song to retry fulfillment. Ingestion retries reuse the existing canonical song.

## Remaining phases

2. Provider-independent sender and branded/testable email template.
3. Durable processor, claim/recovery, retry and idempotency policies; disabled production sending by default. Add any query indexes required by that processor.
4. Admin status/history, preview and explicit retry controls.
5. Verified domain, test delivery and explicitly authorized production activation. No historical backfill.
