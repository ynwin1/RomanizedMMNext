import connectDB from "@/infrastructure/database/mongodb";
import type { NotificationAttempt, NotificationClaim, NotificationResolution, SongRequestNotificationRepository } from "../application/song-request-notification.repository";
import SongRequest, { type ISongRequest } from "./song-request.model";
import { adminPage } from "@/shared/admin-list";
import { literalSearch } from "@/shared/literal-search";
import type { FilterQuery } from "mongoose";
import { manualRetryBlock, notificationRetryVersion, type AdminNotificationQuery, type NotificationAdminRepository, type NotificationAdminSource } from "../application/song-request-notification-admin";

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
        .select("songName artist fulfillmentNotification.status fulfillmentNotification.queuedAt fulfillmentNotification.attempts fulfillmentNotification.sentAt fulfillmentNotification.mayHaveSent fulfillmentNotification.deliveryGeneration fulfillmentNotification.providerPauseUntil fulfillmentNotification.leaseExpiresAt").lean(),
      SongRequest.countDocuments(filter),
    ]);
    return adminPage(rows.flatMap(row => row.fulfillmentNotification ? [{
      id: String(row._id), songName: row.songName, artist: row.artist,
      status: row.fulfillmentNotification.status, queuedAt: row.fulfillmentNotification.queuedAt,
      attempts: row.fulfillmentNotification.attempts ?? 0, sentAt: row.fulfillmentNotification.sentAt,
      retryVersion: row.fulfillmentNotification.status === "failed" && row.fulfillmentNotification.mayHaveSent === false &&
        !row.fulfillmentNotification.sentAt && !row.fulfillmentNotification.leaseExpiresAt
        ? notificationRetryVersion(row.fulfillmentNotification) : undefined,
      providerPauseUntil: row.fulfillmentNotification.providerPauseUntil,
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

  async claimManual(source: NotificationAdminSource, now: Date, leaseToken: string, leaseExpiresAt: Date, adminId: string): Promise<NotificationClaim | null> {
    if (!adminId || manualRetryBlock(source, now)) return null;
    const n = source.notification!;
    await connectDB();
    // A new key is safe only because this exact snapshot has no prior possible
    // acceptance. Claim it atomically; preserve the original queue time and audit count.
    const fields = ["status", "mayHaveSent", "attempts", "queuedAt", "eventDelivery", "finishedAt", "failureKind",
      "firstAttemptAt", "lastAttemptAt", "payloadFingerprint", "providerPauseUntil", "nextAttemptAt",
      "leaseToken", "leaseExpiresAt", "sentAt", "providerMessageId", "manualRetryAt", "manualRetryBy", "deliveryGeneration"] as const;
    const snapshot = Object.fromEntries(fields.map(field => [PREFIX + field, n[field] ?? { $exists: false }]));
    const row = await SongRequest.findOneAndUpdate({
      _id: source.id, status: "completed", notifyEmail: source.notifyEmail, fulfilledSongMmid: source.fulfilledSongMmid,
      ...snapshot,
    }, {
      $set: { [PREFIX + "status"]: "sending", [PREFIX + "leaseToken"]: leaseToken, [PREFIX + "leaseExpiresAt"]: leaseExpiresAt,
        [PREFIX + "mayHaveSent"]: false, [PREFIX + "manualRetryAt"]: now, [PREFIX + "manualRetryBy"]: adminId },
      $inc: { [PREFIX + "attempts"]: 1, [PREFIX + "deliveryGeneration"]: 1 },
      $unset: Object.fromEntries(["failureKind", "finishedAt", "nextAttemptAt", "firstAttemptAt",
        "lastAttemptAt", "payloadFingerprint", "providerPauseUntil"].map(field => [PREFIX + field, 1])),
      $push: { [PREFIX + "history"]: { $each: [{ at: now, status: "sending", attempt: (n.attempts ?? 0) + 1 }], $slice: -16 } },
    }, { new: true, runValidators: true, upsert: false, timestamps: false })
      .select("notifyEmail fulfilledSongMmid fulfillmentNotification").lean();
    return row?.fulfillmentNotification ? { id: String(row._id), notifyEmail: row.notifyEmail,
      fulfilledSongMmid: row.fulfilledSongMmid, notification: row.fulfillmentNotification, leaseToken } : null;
  }

  async claimRequest(id: string, now: Date, leaseToken: string, leaseExpiresAt: Date): Promise<NotificationClaim | null> {
    await connectDB();
    const row = await SongRequest.findOneAndUpdate({
      _id: id, status: "completed", [PREFIX + "queuedAt"]: { $lte: now },
      [PREFIX + "eventDelivery"]: true,
      [PREFIX + "status"]: "pending",
      // Only the freshly queued outbox is eligible from the publication event.
      [PREFIX + "attempts"]: { $exists: false },
      [PREFIX + "deliveryGeneration"]: { $exists: false },
      [PREFIX + "mayHaveSent"]: { $exists: false },
    }, {
      $set: { [PREFIX + "status"]: "sending", [PREFIX + "leaseToken"]: leaseToken, [PREFIX + "leaseExpiresAt"]: leaseExpiresAt },
      $inc: { [PREFIX + "attempts"]: 1 },
    }, { new: true, runValidators: true, upsert: false, timestamps: false })
      .select("notifyEmail fulfilledSongMmid fulfillmentNotification").lean();
    return row?.fulfillmentNotification ? { id: String(row._id), notifyEmail: row.notifyEmail,
      fulfilledSongMmid: row.fulfilledSongMmid, notification: row.fulfillmentNotification, leaseToken } : null;
  }

  async getProviderPauseUntil(now: Date, startAt?: Date): Promise<Date | null> {
    await connectDB();
    const row = await SongRequest.findOne({
      status: "completed",
      ...(startAt ? { [PREFIX + "queuedAt"]: { $gte: startAt } } : {}),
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
