import test from "node:test";
import assert from "node:assert/strict";
import { AdminNotificationQuerySchema, manualRetryBlock, notificationAdminMetadata, notificationRetryVersion, SongRequestNotificationAdminService, type NotificationAdminRepository, type NotificationAdminSource } from "@/modules/requests/application/song-request-notification-admin";
import { NOTIFICATION_RETRY_WINDOW_MS } from "@/modules/requests/application/song-request-notification.processor";
import type { SongRequestFulfillmentNotification } from "@/modules/requests/domain/song-request.types";
import { adminPage } from "@/shared/admin-list";

const id = "507f1f77bcf86cd799439011";
const now = new Date("2026-12-31T00:00:00Z");
const first = new Date(now.getTime() - 1000);
const song = { mmid: 17, songName: "Canonical <song>", artistName: [{ name: "Canonical artist" }] };
const source = (overrides: Partial<SongRequestFulfillmentNotification> = {}): NotificationAdminSource => ({
  id, songName: "Untrusted request title", artist: "Untrusted artist", status: "completed",
  notifyEmail: "listener@example.com", fulfilledSongMmid: 17,
  notification: { status: "failed", queuedAt: first, eventDelivery: true, attempts: 5, mayHaveSent: false,
    finishedAt: now, failureKind: "configuration", firstAttemptAt: first, lastAttemptAt: now, payloadFingerprint: "private hash", ...overrides },
});

function fixture(row: NotificationAdminSource | null = source()) {
  let writes = 0, reads = 0, updatedBy = "";
  let canWrite = true, available = true;
  const repository: NotificationAdminRepository = {
    async findNotificationAdmin(requestId) { reads++; assert.equal(requestId, id); return row; },
    async listNotificationAdmin(query) { return adminPage([], 0, query); },
    async claimManual() { throw new Error("admin service delegates to delivery control"); },
  };
  const service = new SongRequestNotificationAdminService(repository, async mmid => {
    assert.equal(mmid, 17);
    if (!available) throw new Error("private failure");
    return song;
  }, () => now, {
    availability: () => undefined,
    async deliver(snapshot, principal) {
      assert.equal(snapshot, row); updatedBy = principal; writes++;
      return canWrite && available ? { ok: true, message: "Sent" } : { ok: false, message: "Notification changed or source unavailable" };
    },
  });
  return { service, get writes() { return writes; }, get reads() { return reads; }, get updatedBy() { return updatedBy; },
    stale: () => { canWrite = false; }, unavailable: () => { available = false; } };
}

test("notification list query validates status, bounds and paging", async () => {
  const f = fixture();
  assert.equal((await f.service.list(AdminNotificationQuerySchema.parse({ status: "uncertain" }))).limit, 20);
  assert.equal(AdminNotificationQuerySchema.safeParse({ status: "completed" }).success, false);
  assert.equal(AdminNotificationQuerySchema.safeParse({ limit: 101 }).success, false);
  assert.equal(AdminNotificationQuerySchema.safeParse({ q: "x".repeat(101) }).success, false);
});

test("detail previews the canonical escaped template and never writes or exposes sensitive worker fields", async () => {
  const row = source({ history: [{ at: now, status: "failed", attempt: 5, failureKind: "configuration" }] });
  const f = fixture(row);
  const detail = await f.service.detail(id);
  assert.match(detail.preview!.html, /Canonical &lt;song&gt;/);
  assert.match(detail.preview!.text, /Canonical artist/);
  assert.doesNotMatch(JSON.stringify(detail), /Untrusted request title|listener@example.com|private hash|payloadFingerprint|leaseToken/);
  assert.equal(detail.notification!.history.length, 1);
  assert.equal(f.writes, 0);
  assert.equal(detail.retryBlocked, undefined);
  const metadata = notificationAdminMetadata({ ...row.notification!, leaseToken: "secret lease" });
  assert.doesNotMatch(JSON.stringify(metadata), /secret lease/);
});

test("missing/legacy outbox is not backfilled and missing canonical source has no preview", async () => {
  const row = source();
  delete row.notification;
  const missing = fixture(row);
  assert.equal((await missing.service.detail(id)).preview, undefined);
  assert.equal((await missing.service.retry(id, "admin", "")).ok, false);
  const f = fixture();
  f.unavailable();
  const detail = await f.service.detail(id);
  assert.equal(detail.previewUnavailable, true);
  assert.equal((await f.service.retry(id, "admin", notificationRetryVersion(source().notification!))).ok, false);
  assert.equal(f.writes, 1);
  assert.equal(missing.writes, 0);
});

test("only confirmed non-acceptance or a safe unstarted/expired claim may be retried", () => {
  for (const status of ["sent", "uncertain", "skipped"] as const) {
    assert.ok(manualRetryBlock(source({ status }), now), status);
  }
  for (const overrides of [
    { mayHaveSent: true }, { mayHaveSent: undefined }, { providerMessageId: "accepted" },
    { sentAt: now }, { leaseToken: "owner" }, { leaseExpiresAt: now },
    { finishedAt: undefined }, { firstAttemptAt: undefined },
    { failureKind: "idempotency_conflict" as const }, { failureKind: "ambiguous" as const },
    { providerPauseUntil: new Date(now.getTime() + 1) },
    { status: "sending" as const, leaseToken: "owner", leaseExpiresAt: new Date(now.getTime() + 1) },
    { status: "sending" as const, leaseToken: "owner", leaseExpiresAt: new Date(now.getTime() - 1), mayHaveSent: true },
    { status: "retry_wait" as const, nextAttemptAt: new Date(now.getTime() + 1) },
  ]) assert.ok(manualRetryBlock(source(overrides), now), JSON.stringify(overrides));
  assert.ok(manualRetryBlock({ ...source(), status: "accepted" }, now));
  assert.ok(manualRetryBlock({ ...source(), notifyEmail: "Not Provided" }, now));
  assert.ok(manualRetryBlock({ ...source(), fulfilledSongMmid: undefined }, now));
  assert.equal(manualRetryBlock(source(), now), undefined);
  assert.equal(manualRetryBlock(source({ firstAttemptAt: new Date(now.getTime() - NOTIFICATION_RETRY_WINDOW_MS - 1), manualRetryAt: first, manualRetryBy: "admin", deliveryGeneration: 1 }), now), undefined);
  assert.equal(manualRetryBlock(source({ status: "pending", attempts: undefined, firstAttemptAt: undefined, payloadFingerprint: undefined, lastAttemptAt: undefined, mayHaveSent: undefined }), now), undefined);
  assert.equal(manualRetryBlock(source({ status: "sending", leaseToken: "old", leaseExpiresAt: first, firstAttemptAt: undefined, lastAttemptAt: undefined, payloadFingerprint: undefined, mayHaveSent: undefined }), now), undefined);
});

test("retry delegates actual delivery, uses authenticated actor and rejects stale buttons", async () => {
  const f = fixture();
  const version = notificationRetryVersion(source().notification!);
  assert.equal((await f.service.retry(id, "admin-user", version)).ok, true);
  assert.equal(f.writes, 1);
  assert.equal(f.updatedBy, "admin-user");
  assert.match((await f.service.retry(id, "admin-user", "failed:0:0:0")).message, /changed/);
  assert.equal(f.writes, 1);
  f.stale();
  assert.match((await f.service.retry(id, "admin-user", version)).message, /changed/);
  await assert.rejects(f.service.retry("bad id", "admin-user", version));
  const blocked = fixture(source({ status: "uncertain" }));
  assert.equal((await blocked.service.retry(id, "admin-user", version)).ok, false);
  assert.equal(blocked.writes, 0);
});

test("disabled delivery cannot trigger a manual send", async () => {
  const row = source();
  const service = new SongRequestNotificationAdminService({
    listNotificationAdmin: async query => adminPage([], 0, query),
    findNotificationAdmin: async () => row,
    claimManual: async () => assert.fail("disabled claim"),
  }, async () => song, () => now, {
    availability: () => "Email delivery is disabled.",
    deliver: async () => assert.fail("disabled delivery"),
  });
  assert.match((await service.detail(id)).retryBlocked!, /disabled/);
  assert.equal((await service.retry(id, "admin", notificationRetryVersion(row.notification!))).ok, false);
});

test("historical unattempted outboxes remain blocked; confirmed legacy failures can be retried", () => {
  assert.match(manualRetryBlock(source({ eventDelivery: undefined, status: "pending", attempts: undefined,
    firstAttemptAt: undefined, lastAttemptAt: undefined, payloadFingerprint: undefined, mayHaveSent: undefined }), now)!, /historical/);
  assert.equal(manualRetryBlock(source({ eventDelivery: undefined }), now), undefined);
});
