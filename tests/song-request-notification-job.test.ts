import test from "node:test";
import assert from "node:assert/strict";
import { readSongRequestDeliveryConfig, runSongRequestNotificationForRequest, notificationDeliveryUnavailable, manualDeliveryResult } from "@/infrastructure/notifications/song-request-notification-job";
import type { NotificationAdminSource } from "@/modules/requests/application/song-request-notification-admin";
import type { NotificationClaim, NotificationResolution } from "@/modules/requests/application/song-request-notification.repository";
import { EmailSendError } from "@/shared/email";

const env = {
  SONG_REQUEST_EMAIL_ENABLED: "true",
  MONGODB_URI: "mongodb://example.invalid/db",
  RESEND_API_KEY: "re_test_fake",
  RESEND_FROM_EMAIL: "notifications@romanizedmm.com",
};
const id = "507f1f77bcf86cd799439011";

test("production processor defaults to disabled before creating any DB/provider work", async () => {
  for (const enabled of [undefined, "", "false", "TRUE", "1"]) {
    assert.deepEqual(await runSongRequestNotificationForRequest(id, { ...env, SONG_REQUEST_EMAIL_ENABLED: enabled }, async () => {
      throw new Error("must not execute");
    }), { enabled: false });
  }
});

test("enabled delivery requires DB config, key and a RomanizedMM sender (not provider test sender)", async () => {
  for (const override of [
    { MONGODB_URI: "" }, { RESEND_API_KEY: "" }, { RESEND_FROM_EMAIL: undefined },
    { RESEND_FROM_EMAIL: "onboarding@resend.dev" }, { RESEND_FROM_EMAIL: "bad@romanizedmm.com.example.com" },
  ]) {
    await assert.rejects(runSongRequestNotificationForRequest(id, { ...env, ...override }, async () => {
      throw new Error("must not execute");
    }), EmailSendError);
  }
  assert.equal(readSongRequestDeliveryConfig({ ...env, RESEND_FROM_EMAIL: "notify@mail.romanizedmm.com" })?.fromEmail, "notify@mail.romanizedmm.com");
  assert.deepEqual(readSongRequestDeliveryConfig(env), { apiKey: env.RESEND_API_KEY, fromEmail: env.RESEND_FROM_EMAIL });
  assert.deepEqual(readSongRequestDeliveryConfig({ ...env, SONG_REQUEST_EMAIL_START_AT: "ignored legacy value" }),
    readSongRequestDeliveryConfig(env));
});

test("single-request delivery is disabled by default, validates ID, and forwards only the target", async () => {
  const id = "507f1f77bcf86cd799439011";
  assert.deepEqual(await runSongRequestNotificationForRequest(id, { ...env, SONG_REQUEST_EMAIL_ENABLED: "false" }, async () => assert.fail()), { enabled: false });
  await assert.rejects(runSongRequestNotificationForRequest("invalid", env, async () => assert.fail()));
  assert.deepEqual(await runSongRequestNotificationForRequest(id, env, async (config, target) => {
    assert.equal(target, id); assert.equal(config.fromEmail, env.RESEND_FROM_EMAIL);
    return "sent";
  }), { enabled: true, result: "sent" });
  assert.equal(notificationDeliveryUnavailable(new Date("2020-01-01T00:00:00Z"), env), undefined);
  assert.match(notificationDeliveryUnavailable(new Date(), { ...env, SONG_REQUEST_EMAIL_ENABLED: "false" })!, /disabled/);
  assert.equal(manualDeliveryResult("sent").ok, true);
  assert.equal(manualDeliveryResult("uncertain").ok, false);
  assert.equal(manualDeliveryResult("failed").ok, false);
});

test("manual admin delivery performs one real transport invocation through the claimed request and returns the recorded result", async t => {
  const { notificationDeliveryControl } = await import("@/infrastructure/notifications/song-request-notification-job");
  const { songRequestNotificationRepository: repo } = await import("@/modules/requests");
  const { songService } = await import("@/modules/songs");
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const id = "507f1f77bcf86cd799439011";
  const queuedAt = new Date("2020-01-01T00:00:00Z");
  const source = {
    id, songName: "Song", artist: "Artist", status: "completed" as const, notifyEmail: "listener@example.com",
    fulfilledSongMmid: 17, notification: { status: "failed" as const, queuedAt, attempts: 1, mayHaveSent: false,
      failureKind: "configuration" as const, finishedAt: queuedAt },
  };
  const providerId = "49a3999c-0ce1-4ea6-ab68-afcd6dc2e794";
  let sends = 0, journaled = false, acknowledged = false, claimed = false;
  try {
    t.mock.method(repo, "getProviderPauseUntil", async () => null);
    t.mock.method(repo, "claimManual", async (snapshot: NotificationAdminSource, now: Date, leaseToken: string, expires: Date, actor: string) => {
      assert.equal(snapshot, source);
      assert.equal(actor, "admin");
      if (claimed) return null;
      claimed = true;
      return { id, notifyEmail: source.notifyEmail, fulfilledSongMmid: 17, leaseToken,
        notification: { status: "sending", queuedAt, attempts: 2, deliveryGeneration: 1,
          mayHaveSent: false, leaseToken, leaseExpiresAt: expires, manualRetryAt: now, manualRetryBy: actor } };
    });
    t.mock.method(songService, "getSongPage", async () => ({ mmid: 17, songName: "Canonical song", artistName: [{ name: "Artist" }] }));
    t.mock.method(repo, "beginAttempt", async () => { journaled = true; return true; });
    t.mock.method(repo, "resolve", async (_claim: NotificationClaim, resolution: NotificationResolution) => {
      assert.equal(resolution.status, "sent");
      assert.equal((resolution as { providerMessageId: string }).providerMessageId, providerId);
      acknowledged = true; return true;
    });
    t.mock.method(globalThis, "fetch", async (_url: string | URL | Request, options?: RequestInit) => {
      assert.equal(journaled, true);
      assert.equal(new Headers(options?.headers).get("idempotency-key"), "song-request-fulfilled/" + id + "/manual-1");
      sends++;
      return Response.json({ id: providerId });
    });
    assert.equal((await notificationDeliveryControl.deliver(source, "admin")).ok, true);
    assert.equal(acknowledged, true);
    assert.equal((await notificationDeliveryControl.deliver(source, "admin")).ok, false);
    assert.equal(sends, 1);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});
