import connectDB from "@/infrastructure/database/mongodb";
import type { NotificationAttempt, NotificationClaim, NotificationResolution, SongRequestNotificationRepository } from "../application/song-request-notification.repository";
import SongRequest, { type ISongRequest } from "./song-request.model";
import { adminPage } from "@/shared/admin-list";
import { literalSearch } from "@/shared/literal-search";
import type { FilterQuery } from "mongoose";
import { manualRetryBlock, type AdminNotificationQuery, type NotificationAdminRepository, type NotificationAdminSource } from "../application/song-request-notification-admin";

const PREFIX = "fulfillmentNotification.";

function owned(claim: NotificationClaim) {
  return {
    _id: claim.id,
    [PREFIX + "status"]: "sending",
    [PREFIX + "leaseToken"]: claim.leaseToken,
  };
}

export class MongoSongRequestNotificationRepository implements SongRequestNotificationRepository, NotificationAdminRepository {
  async listNotificationAdmin(query: AdminNotificationQuery) {
    await connectDB();
    const filter: FilterQuery<ISongRequest> = {
      [PREFIX + "status"]: query.status ?? { $exists: true },
      ...(query.q ? { $or: [{ songName: literalSearch(query.q) }, { artist: literalSearch(query.q) }] } : {}),
    };
    const [rows, total] = await Promise.all([
      SongRequest.find(filter).sort({ [PREFIX + "queuedAt"]: -1, _id: -1 })
        .skip((query.page - 1) * query.limit).limit(query.limit)
        .select("songName artist fulfillmentNotification.status fulfillmentNotification.queuedAt fulfillmentNotification.attempts fulfillmentNotification.sentAt").lean(),
      SongRequest.countDocuments(filter),
    ]);
    return adminPage(rows.flatMap(row => row.fulfillmentNotification ? [{
      id: String(row._id), songName: row.songName, artist: row.artist,
      status: row.fulfillmentNotification.status, queuedAt: row.fulfillmentNotification.queuedAt,
      attempts: row.fulfillmentNotification.attempts ?? 0, sentAt: row.fulfillmentNotification.sentAt,
    }] : []), total, query);
  }

  async findNotificationAdmin(id: string): Promise<NotificationAdminSource | null> {
    await connectDB();
    const row = await SongRequest.findById(id)
      .select("songName artist status notifyEmail fulfilledSongMmid fulfillmentNotification").lean();
    return row ? {
      id: String(row._id), songName: row.songName, artist: row.artist, status: row.status,
      notifyEmail: row.notifyEmail, fulfilledSongMmid: row.fulfilledSongMmid, notification: row.fulfillmentNotification,
    } : null;
  }

  async requeueFailedNotification(source: NotificationAdminSource, at: Date, adminId: string): Promise<boolean> {
    if (!adminId || manualRetryBlock(source, at)) return false;
    await connectDB();
    const n = source.notification!;
    // Compare the exact failed snapshot. No stale/double-click/concurrent worker can
    // overwrite a different result. Keep the original queuedAt (activation cutoff),
    // attempts, first attempt, fingerprint, provider cooldown, and idempotency key.
    const absent = { $exists: false };
    const result = await SongRequest.updateOne({
      _id: source.id, status: "completed", notifyEmail: source.notifyEmail, fulfilledSongMmid: source.fulfilledSongMmid,
      [PREFIX + "status"]: "failed", [PREFIX + "mayHaveSent"]: false,
      [PREFIX + "attempts"]: n.attempts, [PREFIX + "queuedAt"]: n.queuedAt,
      [PREFIX + "finishedAt"]: n.finishedAt, [PREFIX + "failureKind"]: n.failureKind,
      [PREFIX + "firstAttemptAt"]: n.firstAttemptAt ?? absent,
      [PREFIX + "lastAttemptAt"]: n.lastAttemptAt ?? absent,
      [PREFIX + "payloadFingerprint"]: n.payloadFingerprint ?? absent,
      [PREFIX + "providerPauseUntil"]: n.providerPauseUntil ?? absent,
      ...Object.fromEntries(["leaseToken", "leaseExpiresAt", "sentAt", "providerMessageId", "manualRetryAt", "manualRetryBy"].map(field => [PREFIX + field, absent])),
    }, {
      $set: { [PREFIX + "status"]: "pending", [PREFIX + "manualRetryAt"]: at, [PREFIX + "manualRetryBy"]: adminId },
      $unset: { [PREFIX + "failureKind"]: 1, [PREFIX + "finishedAt"]: 1, [PREFIX + "nextAttemptAt"]: 1 },
      $push: { [PREFIX + "history"]: { $each: [{ at, status: "pending", attempt: n.attempts }], $slice: -16 } },
    }, { runValidators: true, upsert: false, timestamps: false });
    return result.modifiedCount === 1;
  }

  async getProviderPauseUntil(now: Date, startAt: Date): Promise<Date | null> {
    await connectDB();
    const row = await SongRequest.findOne({
      status: "completed",
      [PREFIX + "queuedAt"]: { $gte: startAt },
      [PREFIX + "providerPauseUntil"]: { $gt: now },
    }).sort({ [PREFIX + "providerPauseUntil"]: -1 }).select(PREFIX + "providerPauseUntil").lean();
    return row?.fulfillmentNotification?.providerPauseUntil ?? null;
  }

  async claimNext(now: Date, startAt: Date, leaseToken: string, leaseExpiresAt: Date): Promise<NotificationClaim | null> {
    await connectDB();
    const row = await SongRequest.findOneAndUpdate({
      status: "completed",
      [PREFIX + "queuedAt"]: { $gte: startAt, $lte: now },
      $or: [
        { [PREFIX + "status"]: "pending" },
        { [PREFIX + "status"]: "retry_wait", [PREFIX + "nextAttemptAt"]: { $lte: now } },
        { [PREFIX + "status"]: "sending", [PREFIX + "leaseExpiresAt"]: { $lte: now } },
      ],
    }, {
      $set: { [PREFIX + "status"]: "sending", [PREFIX + "leaseToken"]: leaseToken, [PREFIX + "leaseExpiresAt"]: leaseExpiresAt },
      $inc: { [PREFIX + "attempts"]: 1 },
    }, {
      new: true, upsert: false, runValidators: true, timestamps: false,
      sort: { [PREFIX + "queuedAt"]: 1, _id: 1 },
    }).select("notifyEmail fulfilledSongMmid fulfillmentNotification").lean();

    if (!row?.fulfillmentNotification) return null;
    return {
      id: String(row._id), notifyEmail: row.notifyEmail,
      fulfilledSongMmid: row.fulfilledSongMmid,
      notification: row.fulfillmentNotification, leaseToken,
    };
  }

  async beginAttempt(claim: NotificationClaim, attempt: NotificationAttempt): Promise<boolean> {
    await connectDB();
    const result = await SongRequest.updateOne({
      ...owned(claim),
      status: "completed",
      notifyEmail: claim.notifyEmail,
      fulfilledSongMmid: claim.fulfilledSongMmid,
      [PREFIX + "leaseExpiresAt"]: { $gt: attempt.at },
    }, {
      $set: {
        [PREFIX + "firstAttemptAt"]: attempt.firstAttemptAt,
        [PREFIX + "lastAttemptAt"]: attempt.at,
        [PREFIX + "payloadFingerprint"]: attempt.payloadFingerprint,
        [PREFIX + "mayHaveSent"]: true,
        [PREFIX + "leaseExpiresAt"]: attempt.leaseExpiresAt,
      },
    }, { runValidators: true, upsert: false, timestamps: false });
    return result.modifiedCount === 1;
  }

  async resolve(claim: NotificationClaim, resolution: NotificationResolution): Promise<boolean> {
    await connectDB();
    // A current owner may finalize even after expiry if no replacement has claimed.
    // This also records a provider acceptance if an admin changed the request status in flight.
    const set: Record<string, unknown> = {
      [PREFIX + "status"]: resolution.status,
      [PREFIX + "mayHaveSent"]: resolution.status === "sent" ? false : resolution.mayHaveSent,
    };
    const unset: Record<string, 1> = Object.fromEntries([
      "leaseToken", "leaseExpiresAt", "nextAttemptAt", "failureKind", "providerPauseUntil",
      "providerMessageId", "sentAt", "finishedAt",
    ].map(field => [PREFIX + field, 1]));
    const put = (field: string, value: unknown) => {
      set[PREFIX + field] = value;
      delete unset[PREFIX + field];
    };
    if (resolution.status === "sent") {
      put("providerMessageId", resolution.providerMessageId);
      put("sentAt", resolution.at);
      put("finishedAt", resolution.at);
    } else {
      put("failureKind", resolution.failureKind);
      if (resolution.providerPauseUntil) put("providerPauseUntil", resolution.providerPauseUntil);
      if (resolution.status === "retry_wait") put("nextAttemptAt", resolution.nextAttemptAt);
      else put("finishedAt", resolution.at);
    }
    const event = {
      at: resolution.at, status: resolution.status, attempt: claim.notification.attempts ?? 1,
      ...(resolution.status !== "sent" ? { failureKind: resolution.failureKind } : {}),
    };
    const result = await SongRequest.updateOne(owned(claim), { $set: set, $unset: unset,
      $push: { [PREFIX + "history"]: { $each: [event], $slice: -16 } },
    }, {
      runValidators: true, upsert: false, timestamps: false,
    });
    return result.modifiedCount === 1;
  }
}
