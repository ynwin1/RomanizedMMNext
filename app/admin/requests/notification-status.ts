import type { FulfillmentNotificationStatus, NotificationFailureKind } from "@/modules/requests/domain/song-request.types";

const labels: Record<FulfillmentNotificationStatus, string> = {
  pending: "Queued", sending: "Processing", retry_wait: "Waiting to retry",
  sent: "Sent (provider accepted)", failed: "Failed", uncertain: "Uncertain — review required", skipped: "Skipped",
};
export function notificationStatusLabel(status: FulfillmentNotificationStatus) { return labels[status]; }

const failureLabels: Record<NotificationFailureKind, string> = {
  configuration: "Email provider configuration error",
  invalid_input: "Provider rejected invalid input",
  rate_limited: "Provider rate limit",
  quota_exceeded: "Provider quota exceeded",
  rejected: "Provider rejected the email",
  idempotency_conflict: "Provider idempotency conflict",
  ambiguous: "Provider outcome could not be confirmed",
  source_unavailable: "Recipient or published song unavailable",
  source_lookup: "Could not load the published song",
  payload_changed: "Email content or sender configuration changed",
  retry_window_expired: "Safe retry window expired",
  attempts_exhausted: "Processing attempt limit reached",
  provider_paused: "Provider temporarily paused (rate limit or quota)",
};
export function notificationFailureLabel(kind: NotificationFailureKind) { return failureLabels[kind]; }
