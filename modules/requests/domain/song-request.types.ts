import type { EmailSendFailureKind } from "@/shared/email";

export type SongRequestStatus = "pending" | "reviewing" | "accepted" | "rejected" | "completed";
export type StoredSongRequestStatus = SongRequestStatus | "added";

// Internal outbox metadata, stored on the request so queuing is atomic with fulfillment.
// The existing notifyEmail and fulfilledSongMmid are the recipient/song references.
export const FULFILLMENT_NOTIFICATION_STATUSES = ["pending", "sending", "retry_wait", "sent", "failed", "uncertain", "skipped"] as const;
export type FulfillmentNotificationStatus = typeof FULFILLMENT_NOTIFICATION_STATUSES[number];
export type NotificationFailureKind = EmailSendFailureKind |
  "source_unavailable" | "source_lookup" | "payload_changed" | "retry_window_expired" | "attempts_exhausted" | "provider_paused";

export interface NotificationHistoryEvent {
  at: Date;
  status: FulfillmentNotificationStatus;
  attempt: number;
  failureKind?: NotificationFailureKind;
}

export interface SongRequestFulfillmentNotification {
  status: FulfillmentNotificationStatus;
  queuedAt: Date;
  /** Explicitly queued by the event-driven fulfillment path. Absent on historical outboxes. */
  eventDelivery?: boolean;
  /** Number of processing claims, including crash recovery; not a count of delivered emails. */
  attempts?: number;
  nextAttemptAt?: Date;
  leaseToken?: string;
  leaseExpiresAt?: Date;
  firstAttemptAt?: Date;
  lastAttemptAt?: Date;
  /** Hash of the exact rendered message and provider configuration identity. No raw address/body copy. */
  payloadFingerprint?: string;
  /** True from immediately before an external call until its outcome is resolved. */
  mayHaveSent?: boolean;
  failureKind?: NotificationFailureKind;
  providerPauseUntil?: Date;
  providerMessageId?: string;
  sentAt?: Date;
  finishedAt?: Date;
  /** A fresh send identity is allocated only by an admin after known non-acceptance. */
  deliveryGeneration?: number;
  manualRetryAt?: Date;
  manualRetryBy?: string;
  /** Bounded outcome history; no addresses, raw provider errors, or message bodies. */
  history?: NotificationHistoryEvent[];
}

export interface SongRequestEntity {
  id: string;
  songName: string;
  artist: string;
  youtubeLink?: string;
  details?: string;
  notifyEmail?: string;
  requestedBy?: string;
  songStory?: string;
  createdAt?: Date;
  updatedAt?: Date;
  updatedBy?: string;
  status?: StoredSongRequestStatus;
  fulfilledSongMmid?: number;
}

export type CreateSongRequestInput = Omit<
  SongRequestEntity,
  "id" | "createdAt" | "updatedAt" | "updatedBy" | "status" | "fulfilledSongMmid"
>;
