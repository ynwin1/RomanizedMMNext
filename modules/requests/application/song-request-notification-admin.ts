import { z } from "zod";
import { AdminListQuerySchema, type AdminPage } from "@/shared/admin-list";
import type { EmailContent } from "@/shared/email";
import type { SongEntity } from "@/modules/songs/domain/song.types";
import { NotFoundError } from "@/shared/errors/not-found.error";
import { FULFILLMENT_NOTIFICATION_STATUSES, type SongRequestFulfillmentNotification, type StoredSongRequestStatus } from "../domain/song-request.types";
import type { NotificationClaim } from "./song-request-notification.repository";
import { renderSongRequestFulfilledEmail } from "./song-request-notification-email";
import { SongRequestIdSchema, SongRequestNotificationEmailSchema } from "./song-request.validation";

export const AdminNotificationQuerySchema = AdminListQuerySchema.extend({
  status: z.enum(FULFILLMENT_NOTIFICATION_STATUSES).optional(),
});
export type AdminNotificationQuery = z.infer<typeof AdminNotificationQuerySchema>;

export interface NotificationAdminSource {
  id: string;
  songName: string;
  artist: string;
  status?: StoredSongRequestStatus;
  notifyEmail?: string;
  fulfilledSongMmid?: number;
  notification?: SongRequestFulfillmentNotification;
}

export interface NotificationAdminRepository {
  listNotificationAdmin(query: AdminNotificationQuery): Promise<AdminPage<NotificationAdminListItem>>;
  findNotificationAdmin(id: string): Promise<NotificationAdminSource | null>;
  claimManual(source: NotificationAdminSource, now: Date, leaseToken: string, leaseExpiresAt: Date, adminId: string): Promise<NotificationClaim | null>;
}

// Explicit allowlist of fields for admin list/detail. Never pass lease tokens, hashes or provider credentials to the UI.
export function notificationAdminMetadata(n: SongRequestFulfillmentNotification) {
  return {
    status: n.status, queuedAt: n.queuedAt, attempts: n.attempts ?? 0,
    firstAttemptAt: n.firstAttemptAt, lastAttemptAt: n.lastAttemptAt,
    nextAttemptAt: n.nextAttemptAt, leaseExpiresAt: n.leaseExpiresAt, finishedAt: n.finishedAt,
    sentAt: n.sentAt, failureKind: n.failureKind, mayHaveSent: n.mayHaveSent === true,
    providerPauseUntil: n.providerPauseUntil, providerMessageId: n.providerMessageId,
    manualRetryAt: n.manualRetryAt, manualRetryBy: n.manualRetryBy,
    deliveryGeneration: n.deliveryGeneration ?? 0,
    history: (n.history ?? []).map(event => ({ at: event.at, status: event.status, attempt: event.attempt, failureKind: event.failureKind })),
  };
}
export interface NotificationAdminListItem {
  id: string;
  songName: string;
  artist: string;
  status: SongRequestFulfillmentNotification["status"];
  queuedAt: Date;
  attempts: number;
  sentAt?: Date;
  retryVersion?: string;
  providerPauseUntil?: Date;
}

/** An opaque freshness value is not an authorization token; the server still checks the exact snapshot. */
export function notificationRetryVersion(n: SongRequestFulfillmentNotification): string {
  return [n.status, n.attempts ?? 0, n.deliveryGeneration ?? 0, n.leaseExpiresAt?.getTime() ?? 0].join(":");
}

export function manualRetryBlock(source: NotificationAdminSource, now: Date): string | undefined {
  const n = source.notification;
  if (!n) return "No notification was queued.";
  if (source.status !== "completed") return "The request is not completed.";
  if (n.sentAt || n.providerMessageId || n.mayHaveSent === true || n.status === "sent" || n.status === "uncertain") {
    return "An earlier email may have been accepted. Resending is blocked.";
  }
  if (!SongRequestNotificationEmailSchema.safeParse(source.notifyEmail).success ||
      !Number.isSafeInteger(source.fulfilledSongMmid) || source.fulfilledSongMmid! <= 0) {
    return "The recipient or linked song is unavailable.";
  }
  if (!Number.isSafeInteger(n.attempts ?? 0) || (n.attempts ?? 0) < 0 ||
      !Number.isSafeInteger(n.deliveryGeneration ?? 0) || (n.deliveryGeneration ?? 0) < 0 ||
      (n.attempts ?? 0) >= Number.MAX_SAFE_INTEGER || (n.deliveryGeneration ?? 0) >= Number.MAX_SAFE_INTEGER) {
    return "The attempt record is incomplete.";
  }
  // Missing uncertainty metadata is only safe if no send was ever journaled.
  if (Boolean(n.firstAttemptAt) !== Boolean(n.payloadFingerprint) ||
      (n.lastAttemptAt && !n.firstAttemptAt) ||
      (n.mayHaveSent !== false && (n.firstAttemptAt || n.lastAttemptAt || n.payloadFingerprint))) {
    return "The previous send outcome is not known.";
  }
  if (n.eventDelivery !== true && !((n.status === "failed" || n.status === "retry_wait") && n.mayHaveSent === false && (n.attempts ?? 0) > 0)) {
    return "This historical notification was not eligible for event-driven delivery.";
  }
  if (n.queuedAt > now) return "The notification is not yet eligible.";
  if (n.providerPauseUntil && n.providerPauseUntil > now) return "The provider cooldown has not expired.";
  if (n.status === "sending") {
    if (!n.leaseToken || !n.leaseExpiresAt || n.leaseExpiresAt > now) return "An email attempt is still processing.";
    // The expired owner cannot journal a new send after this atomic claim.
  } else {
    if (n.leaseToken || n.leaseExpiresAt) return "The attempt record has an active or inconsistent lease.";
    if (n.status === "failed" || n.status === "retry_wait") {
      if (n.mayHaveSent !== false || !n.failureKind || ["ambiguous", "idempotency_conflict"].includes(n.failureKind)) {
        return "The previous send outcome is not known.";
      }
      if (n.status === "failed" && !n.finishedAt) return "The attempt record is incomplete.";
      if (n.status === "retry_wait" && (!n.nextAttemptAt || n.nextAttemptAt > now)) return "The retry delay has not expired.";
    } else if (n.status !== "pending") return "This notification cannot be retried.";
  }
}

export type ManualDeliveryResult = { ok: boolean; message: string };
export interface AdminDeliveryControl {
  availability: (queuedAt: Date) => string | undefined;
  deliver: (source: NotificationAdminSource, adminId: string) => Promise<ManualDeliveryResult>;
}

export class SongRequestNotificationAdminService {
  constructor(private readonly repository: NotificationAdminRepository,
    private readonly getPublishedSong: (mmid: number) => Promise<Pick<SongEntity, "mmid" | "songName" | "artistName">>,
    private readonly now = () => new Date(),
    private readonly delivery?: AdminDeliveryControl,
  ) {}

  async list(query: AdminNotificationQuery) {
    const page = await this.repository.listNotificationAdmin(AdminNotificationQuerySchema.parse(query));
    return { ...page, items: page.items.map(row => ({
      ...row,
      retryVersion: row.retryVersion &&
        (!row.providerPauseUntil || row.providerPauseUntil <= this.now()) &&
        this.delivery && !this.delivery.availability(row.queuedAt) ? row.retryVersion : undefined,
    })) };
  }

  async detail(id: string) {
    const source = await this.repository.findNotificationAdmin(SongRequestIdSchema.parse(id));
    if (!source) throw new NotFoundError("Song request not found.");
    const n = source.notification;
    let preview: EmailContent | undefined;
    let previewUnavailable = false;
    if (n && source.status === "completed" && source.fulfilledSongMmid &&
        SongRequestNotificationEmailSchema.safeParse(source.notifyEmail).success) {
      try {
        const song = await this.getPublishedSong(source.fulfilledSongMmid);
        if (song.mmid !== source.fulfilledSongMmid) throw new Error("Song link changed.");
        preview = renderSongRequestFulfilledEmail(song);
      } catch {
        previewUnavailable = true;
      }
    }
    return {
      notification: n ? notificationAdminMetadata(n) : undefined,
      preview, previewUnavailable,
      retryBlocked: manualRetryBlock(source, this.now()) ?? (n && this.delivery?.availability(n.queuedAt)),
      retryVersion: n ? notificationRetryVersion(n) : undefined,
      hasValidEmail: SongRequestNotificationEmailSchema.safeParse(source.notifyEmail).success,
    };
  }

  async retry(id: string, adminId: string, version: string): Promise<ManualDeliveryResult> {
    const source = await this.repository.findNotificationAdmin(SongRequestIdSchema.parse(id));
    if (!source) return { ok: false, message: "Song request not found." };
    const blocked = manualRetryBlock(source, this.now());
    if (blocked) return { ok: false, message: blocked };
    if (notificationRetryVersion(source.notification!) !== version) {
      return { ok: false, message: "The notification changed. Reload before trying again." };
    }
    if (!this.delivery) return { ok: false, message: "Email delivery is not configured." };
    const unavailable = this.delivery.availability(source.notification!.queuedAt);
    if (unavailable) return { ok: false, message: unavailable };
    // The delivery service claims the exact snapshot and reads the canonical song
    // again immediately before sending; it returns the actual recorded outcome.
    return this.delivery.deliver(source, adminId);
  }
}
