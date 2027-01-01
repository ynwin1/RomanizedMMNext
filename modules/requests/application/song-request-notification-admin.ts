import { z } from "zod";
import { AdminListQuerySchema, type AdminPage } from "@/shared/admin-list";
import type { EmailContent } from "@/shared/email";
import type { SongEntity } from "@/modules/songs/domain/song.types";
import { NotFoundError } from "@/shared/errors/not-found.error";
import { FULFILLMENT_NOTIFICATION_STATUSES, type SongRequestFulfillmentNotification, type StoredSongRequestStatus } from "../domain/song-request.types";
import { NOTIFICATION_MAX_ATTEMPTS, NOTIFICATION_RETRY_WINDOW_MS } from "./song-request-notification.processor";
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
  requeueFailedNotification(source: NotificationAdminSource, at: Date, adminId: string): Promise<boolean>;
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
}

export function manualRetryBlock(source: NotificationAdminSource, now: Date): string | undefined {
  const n = source.notification;
  if (!n) return "No notification was queued.";
  if (source.status !== "completed") return "The request is not completed.";
  if (n.status !== "failed" || n.mayHaveSent !== false || n.sentAt || n.providerMessageId || n.leaseToken || n.leaseExpiresAt) {
    return "Only confirmed, inactive failures can be retried.";
  }
  if (n.manualRetryAt || n.manualRetryBy) return "The one manual retry has already been used.";
  if (!n.finishedAt || !Number.isSafeInteger(n.attempts) || n.attempts! < 1 || n.attempts! > NOTIFICATION_MAX_ATTEMPTS) {
    return "The attempt record is incomplete.";
  }
  if (!SongRequestNotificationEmailSchema.safeParse(source.notifyEmail).success ||
      !Number.isSafeInteger(source.fulfilledSongMmid) || source.fulfilledSongMmid! <= 0) {
    return "The recipient or linked song is unavailable.";
  }
  if (!n.failureKind || !["configuration", "rate_limited", "quota_exceeded", "source_lookup", "rejected", "attempts_exhausted"].includes(n.failureKind)) {
    return "This failure cannot be retried safely.";
  }
  if (Boolean(n.firstAttemptAt) !== Boolean(n.payloadFingerprint) ||
      (n.firstAttemptAt && Math.max(now.getTime(), n.providerPauseUntil?.getTime() ?? 0) >= n.firstAttemptAt.getTime() + NOTIFICATION_RETRY_WINDOW_MS)) {
    return "The original safe retry window is unavailable or expired.";
  }
}

export class SongRequestNotificationAdminService {
  constructor(private readonly repository: NotificationAdminRepository,
    private readonly getPublishedSong: (mmid: number) => Promise<Pick<SongEntity, "mmid" | "songName" | "artistName">>,
    private readonly now = () => new Date(),
  ) {}

  async list(query: AdminNotificationQuery) {
    return this.repository.listNotificationAdmin(AdminNotificationQuerySchema.parse(query));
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
      retryBlocked: manualRetryBlock(source, this.now()),
      hasValidEmail: SongRequestNotificationEmailSchema.safeParse(source.notifyEmail).success,
    };
  }

  async retry(id: string, adminId: string): Promise<{ ok: boolean; message: string }> {
    const source = await this.repository.findNotificationAdmin(SongRequestIdSchema.parse(id));
    if (!source) return { ok: false, message: "Song request not found." };
    const now = this.now();
    const blocked = manualRetryBlock(source, now);
    if (blocked) return { ok: false, message: blocked };
    // Validate the same canonical song used by the worker. Never contact Resend here.
    try {
      const song = await this.getPublishedSong(source.fulfilledSongMmid!);
      if (song.mmid !== source.fulfilledSongMmid) throw new Error("Song link changed.");
      renderSongRequestFulfilledEmail(song);
    } catch {
      return { ok: false, message: "The published song is unavailable. Retry was not queued." };
    }
    const at = this.now();
    const changed = manualRetryBlock(source, at);
    if (changed) return { ok: false, message: changed };
    const queued = await this.repository.requeueFailedNotification(source, at, adminId);
    return queued
      ? { ok: true, message: "Retry queued. The scheduled worker will process it when eligible." }
      : { ok: false, message: "The notification changed. Reload before trying again." };
  }
}
