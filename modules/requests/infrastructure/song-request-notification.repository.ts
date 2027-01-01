import connectDB from "@/infrastructure/database/mongodb";
import type { NotificationAttempt, NotificationClaim, NotificationResolution, SongRequestNotificationRepository } from "../application/song-request-notification.repository";
import SongRequest from "./song-request.model";

const PREFIX = "fulfillmentNotification.";

function owned(claim: NotificationClaim) {
  return {
    _id: claim.id,
    [PREFIX + "status"]: "sending",
    [PREFIX + "leaseToken"]: claim.leaseToken,
  };
}

export class MongoSongRequestNotificationRepository implements SongRequestNotificationRepository {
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
    const result = await SongRequest.updateOne(owned(claim), { $set: set, $unset: unset }, {
      runValidators: true, upsert: false, timestamps: false,
    });
    return result.modifiedCount === 1;
  }
}
