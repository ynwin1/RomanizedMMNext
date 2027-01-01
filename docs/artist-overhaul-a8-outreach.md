# A8 — Artist and representative outreach

From an artist's Research page, open Artist outreach. Generate a private one-use 30-day link, copy the suggested message, and send it yourself. Only the SHA-256 hash of the random 256-bit token is persisted, so copy the link before leaving the page. Revoke old links and generate a new one if lost. The link uses a URL fragment and the standalone intake route has no analytics, ads, or external scripts; the client removes the fragment after reading it. Refreshing requires reopening the original link. Never publish/share the link publicly.

Mark sent when you have actually sent the message; an initial follow-up becomes due seven days later if the link remains valid. Record follow-ups manually, or revoke. Admin → Artists → Outreach follow-ups shows the 50 oldest due links. No automated DMs, emails, or external reminders are sent.

Artists or authorized representatives can respond without registering, in English or Burmese. They attest to authority and consent to publication after review; a bearer link and attestation are not proof of identity. The form accepts only supported public profile fields, optional private context and evidence, and no personal contact information. The one-use invitation is consumed and all pending suggestions are created in a single Mongo transaction; no direct profile update. Review under Research queue. Archived artists cannot receive new invites or complete old ones. Secret and submission contents are not intentionally logged.

No invitations have been created, sent, or used in production by this change. Transactions require a compatible Mongo deployment. Existing invitations are retained for provenance rather than TTL-deleted.
