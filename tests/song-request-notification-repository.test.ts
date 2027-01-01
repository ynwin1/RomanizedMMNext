import test from "node:test";
import assert from "node:assert/strict";
import SongRequest from "@/modules/requests/infrastructure/song-request.model";
import { MongoSongRequestNotificationRepository } from "@/modules/requests/infrastructure/song-request-notification.repository";
import type { NotificationClaim } from "@/modules/requests/application/song-request-notification.repository";

const database = require("@/infrastructure/database/mongodb") as typeof import("@/infrastructure/database/mongodb");
const model = SongRequest as unknown as {
  findOne: (filter: unknown) => any;
  findOneAndUpdate: (filter: unknown, update: unknown, options: unknown) => any;
  updateOne: (filter: unknown, update: unknown, options: unknown) => Promise<{ modifiedCount: number }>;
};
const id = "507f1f77bcf86cd799439011";
const now = new Date("2026-12-31T00:00:00Z");
const startAt = new Date(now.getTime() - 5000);
const lease = new Date(now.getTime() + 120_000);
const claim: NotificationClaim = {
  id, notifyEmail: "listener@example.com", fulfilledSongMmid: 17, leaseToken: "owner",
  notification: { status: "sending", queuedAt: now, attempts: 1, leaseToken: "owner", leaseExpiresAt: lease },
};
const ownerFilter = { _id: id, "fulfillmentNotification.status": "sending", "fulfillmentNotification.leaseToken": "owner" };

test("Mongo claim is atomic, cutoff-scoped, and only selects pending, due or expired-leased completed requests", async t => {
  t.mock.method(database, "default", async () => {});
  t.mock.method(model, "findOneAndUpdate", (filter: unknown, update: unknown, options: unknown) => {
    assert.deepEqual(filter, {
      status: "completed", "fulfillmentNotification.queuedAt": { $gte: startAt, $lte: now },
      $or: [
        { "fulfillmentNotification.status": "pending" },
        { "fulfillmentNotification.status": "retry_wait", "fulfillmentNotification.nextAttemptAt": { $lte: now } },
        { "fulfillmentNotification.status": "sending", "fulfillmentNotification.leaseExpiresAt": { $lte: now } },
      ],
    });
    assert.deepEqual(update, {
      $set: { "fulfillmentNotification.status": "sending", "fulfillmentNotification.leaseToken": "owner", "fulfillmentNotification.leaseExpiresAt": lease },
      $inc: { "fulfillmentNotification.attempts": 1 },
    });
    assert.deepEqual(options, { new: true, upsert: false, runValidators: true, timestamps: false, sort: { "fulfillmentNotification.queuedAt": 1, _id: 1 } });
    return { select: (fields: string) => {
      assert.equal(fields, "notifyEmail fulfilledSongMmid fulfillmentNotification");
      return { lean: async () => ({ _id: id, notifyEmail: claim.notifyEmail, fulfilledSongMmid: 17, fulfillmentNotification: claim.notification }) };
    } };
  });
  assert.deepEqual(await new MongoSongRequestNotificationRepository().claimNext(now, startAt, "owner", lease), claim);
});

test("pre-send journal compares lease ownership, nonexpired lease, recipient and linked song", async t => {
  t.mock.method(database, "default", async () => {});
  let modifiedCount = 1;
  t.mock.method(model, "updateOne", async (filter: unknown, update: unknown, options: unknown) => {
    assert.deepEqual(filter, {
      ...ownerFilter, status: "completed", notifyEmail: claim.notifyEmail, fulfilledSongMmid: 17,
      "fulfillmentNotification.leaseExpiresAt": { $gt: now },
    });
    assert.deepEqual(update, { $set: {
      "fulfillmentNotification.firstAttemptAt": now,
      "fulfillmentNotification.lastAttemptAt": now,
      "fulfillmentNotification.payloadFingerprint": "hash",
      "fulfillmentNotification.mayHaveSent": true,
      "fulfillmentNotification.leaseExpiresAt": lease,
    } });
    assert.deepEqual(options, { runValidators: true, upsert: false, timestamps: false });
    return { modifiedCount };
  });
  const repo = new MongoSongRequestNotificationRepository();
  const attempt = { at: now, firstAttemptAt: now, payloadFingerprint: "hash", leaseExpiresAt: lease };
  assert.equal(await repo.beginAttempt(claim, attempt), true);
  modifiedCount = 0;
  assert.equal(await repo.beginAttempt(claim, attempt), false);
});

test("finalize compares claim ownership, clears lease/retry fields and preserves private data and audit revision", async t => {
  t.mock.method(database, "default", async () => {});
  let modifiedCount = 1;
  t.mock.method(model, "updateOne", async (filter: unknown, update: any, options: unknown) => {
    assert.deepEqual(filter, ownerFilter);
    assert.equal(update.$set["fulfillmentNotification.status"], "sent");
    assert.equal(update.$set["fulfillmentNotification.providerMessageId"], "provider-id");
    assert.equal(update.$set["fulfillmentNotification.mayHaveSent"], false);
    assert.equal(update.$set["fulfillmentNotification.sentAt"], now);
    assert.equal(update.$unset["fulfillmentNotification.leaseToken"], 1);
    assert.equal(update.$unset["fulfillmentNotification.nextAttemptAt"], 1);
    assert.ok(!update.$inc);
    assert.ok(!("notifyEmail" in update.$set));
    assert.deepEqual(options, { runValidators: true, upsert: false, timestamps: false });
    return { modifiedCount };
  });
  const repo = new MongoSongRequestNotificationRepository();
  const result = { status: "sent" as const, at: now, providerMessageId: "provider-id" };
  assert.equal(await repo.resolve(claim, result), true);
  modifiedCount = 0;
  assert.equal(await repo.resolve(claim, result), false);
});

test("retry writes backoff and global cooldown without losing the attempt fingerprint", async t => {
  t.mock.method(database, "default", async () => {});
  t.mock.method(model, "updateOne", async (filter: unknown, update: any) => {
    assert.deepEqual(filter, ownerFilter);
    assert.equal(update.$set["fulfillmentNotification.status"], "retry_wait");
    assert.equal(update.$set["fulfillmentNotification.nextAttemptAt"], lease);
    assert.equal(update.$set["fulfillmentNotification.providerPauseUntil"], lease);
    assert.equal(update.$set["fulfillmentNotification.failureKind"], "ambiguous");
    assert.equal(update.$set["fulfillmentNotification.mayHaveSent"], true);
    assert.ok(!("fulfillmentNotification.payloadFingerprint" in update.$unset));
    assert.ok(!("fulfillmentNotification.firstAttemptAt" in update.$unset));
    return { modifiedCount: 1 };
  });
  assert.equal(await new MongoSongRequestNotificationRepository().resolve(claim, {
    status: "retry_wait", nextAttemptAt: lease, providerPauseUntil: lease, failureKind: "ambiguous", mayHaveSent: true,
  }), true);
});

test("global cooldown reads only a future cooldown on activation-eligible completed requests", async t => {
  t.mock.method(database, "default", async () => {});
  t.mock.method(model, "findOne", (filter: unknown) => {
    assert.deepEqual(filter, { status: "completed", "fulfillmentNotification.queuedAt": { $gte: startAt }, "fulfillmentNotification.providerPauseUntil": { $gt: now } });
    return { sort: (sort: unknown) => {
      assert.deepEqual(sort, { "fulfillmentNotification.providerPauseUntil": -1 });
      return { select: () => ({ lean: async () => ({ fulfillmentNotification: { providerPauseUntil: lease } }) }) };
    } };
  });
  assert.equal(await new MongoSongRequestNotificationRepository().getProviderPauseUntil(now, startAt), lease);
});
