import type { NotificationFailureKind, SongRequestFulfillmentNotification } from "../domain/song-request.types";

/** Restricted worker projection; never expose this through public or existing admin DTOs. */
export interface NotificationClaim {
  readonly id: string;
  readonly notifyEmail?: string;
  readonly fulfilledSongMmid?: number;
  readonly notification: SongRequestFulfillmentNotification;
  readonly leaseToken: string;
}

export interface NotificationAttempt {
  readonly at: Date;
  readonly firstAttemptAt: Date;
  readonly payloadFingerprint: string;
  readonly leaseExpiresAt: Date;
}

export type NotificationResolution =
  | { status: "sent"; at: Date; providerMessageId: string }
  | { status: "retry_wait"; at: Date; nextAttemptAt: Date; failureKind: NotificationFailureKind; mayHaveSent: boolean; providerPauseUntil?: Date }
  | { status: "failed" | "uncertain" | "skipped"; at: Date; failureKind: NotificationFailureKind; mayHaveSent: boolean; providerPauseUntil?: Date };

export interface SongRequestNotificationRepository {
  getProviderPauseUntil(now: Date, startAt?: Date): Promise<Date | null>;
  claimNext(now: Date, startAt: Date, leaseToken: string, leaseExpiresAt: Date): Promise<NotificationClaim | null>;
  /** Initial event can claim only its own pending notification, not the backlog. */
  claimRequest(id: string, now: Date, leaseToken: string, leaseExpiresAt: Date): Promise<NotificationClaim | null>;
  /** Persist the uncertain-send marker, fingerprint and lease before the provider is contacted. */
  beginAttempt(claim: NotificationClaim, attempt: NotificationAttempt): Promise<boolean>;
  /** Compare the claim token: a late/stale worker can never overwrite a new owner. */
  resolve(claim: NotificationClaim, resolution: NotificationResolution): Promise<boolean>;
}
