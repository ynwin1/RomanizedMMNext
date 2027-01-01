import test from "node:test";
import assert from "node:assert/strict";
import { AdminNotificationQuerySchema, manualRetryBlock, notificationAdminMetadata, SongRequestNotificationAdminService, type NotificationAdminRepository, type NotificationAdminSource } from "@/modules/requests/application/song-request-notification-admin";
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
  notification: { status: "failed", queuedAt: first, attempts: 5, mayHaveSent: false,
    finishedAt: now, failureKind: "configuration", firstAttemptAt: first, lastAttemptAt: now, payloadFingerprint: "private hash", ...overrides },
});

function fixture(row: NotificationAdminSource | null = source()) {
  let writes = 0, reads = 0, updatedBy = "";
  let canWrite = true, available = true;
  const repository: NotificationAdminRepository = {
    async findNotificationAdmin(requestId) { reads++; assert.equal(requestId, id); return row; },
    async listNotificationAdmin(query) { return adminPage([], 0, query); },
    async requeueFailedNotification(snapshot, at, principal) {
      assert.equal(snapshot, row); assert.equal(at, now); updatedBy = principal; writes++;
      return canWrite;
    },
  };
  const service = new SongRequestNotificationAdminService(repository, async mmid => {
    assert.equal(mmid, 17);
    if (!available) throw new Error("private failure");
    return song;
  }, () => now);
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
  assert.equal((await missing.service.retry(id, "admin")).ok, false);
  const f = fixture();
  f.unavailable();
  const detail = await f.service.detail(id);
  assert.equal(detail.previewUnavailable, true);
  assert.equal((await f.service.retry(id, "admin")).ok, false);
  assert.equal(f.writes, 0);
  assert.equal(missing.writes, 0);
});

test("only known inactive failed outcomes may be manually requeued", () => {
  for (const status of ["pending", "sending", "retry_wait", "sent", "uncertain", "skipped"] as const) {
    assert.ok(manualRetryBlock(source({ status }), now), status);
  }
  for (const overrides of [
    { mayHaveSent: true }, { mayHaveSent: undefined }, { providerMessageId: "accepted" },
    { sentAt: now }, { leaseToken: "owner" }, { leaseExpiresAt: now },
    { manualRetryAt: now }, { manualRetryBy: "admin" }, { attempts: 6 },
    { finishedAt: undefined }, { attempts: undefined }, { firstAttemptAt: undefined },
    { failureKind: "payload_changed" as const }, { failureKind: "idempotency_conflict" as const },
    { failureKind: "retry_window_expired" as const }, { failureKind: "ambiguous" as const },
    { firstAttemptAt: new Date(now.getTime() - NOTIFICATION_RETRY_WINDOW_MS) },
    { providerPauseUntil: new Date(now.getTime() + NOTIFICATION_RETRY_WINDOW_MS) },
  ]) assert.ok(manualRetryBlock(source(overrides), now), JSON.stringify(overrides));
  assert.ok(manualRetryBlock({ ...source(), status: "accepted" }, now));
  assert.ok(manualRetryBlock({ ...source(), notifyEmail: "Not Provided" }, now));
  assert.ok(manualRetryBlock({ ...source(), fulfilledSongMmid: undefined }, now));
  assert.equal(manualRetryBlock(source(), now), undefined);
  assert.equal(manualRetryBlock(source({ firstAttemptAt: undefined, payloadFingerprint: undefined, lastAttemptAt: undefined, failureKind: "source_lookup" }), now), undefined);
});

test("retry rechecks canonical source and delegates one conditional requeue with the authenticated actor", async () => {
  const f = fixture();
  assert.equal((await f.service.retry(id, "admin-user")).ok, true);
  assert.equal(f.writes, 1);
  assert.equal(f.updatedBy, "admin-user");
  f.stale();
  assert.match((await f.service.retry(id, "admin-user")).message, /changed/);
  await assert.rejects(f.service.retry("bad id", "admin-user"));
  const blocked = fixture(source({ status: "uncertain" }));
  assert.equal((await blocked.service.retry(id, "admin-user")).ok, false);
  assert.equal(blocked.writes, 0);
});

test("retry rechecks the safe time window after a slow canonical lookup", async () => {
  let time = now;
  const row = source({ firstAttemptAt: new Date(now.getTime() - NOTIFICATION_RETRY_WINDOW_MS + 5) });
  const service = new SongRequestNotificationAdminService({
    listNotificationAdmin: async query => adminPage([], 0, query),
    findNotificationAdmin: async () => row,
    requeueFailedNotification: async () => { assert.fail("expired retry must not be persisted"); },
  }, async () => { time = new Date(now.getTime() + 5); return song; }, () => time);
  assert.equal((await service.retry(id, "admin")).ok, false);
});
