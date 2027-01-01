import test from "node:test";
import assert from "node:assert/strict";
import { readSongRequestDeliveryConfig, runSongRequestNotificationBatch } from "@/infrastructure/notifications/song-request-notification-job";
import { EmailSendError } from "@/shared/email";

const env = {
  SONG_REQUEST_EMAIL_ENABLED: "true",
  SONG_REQUEST_EMAIL_START_AT: "2026-12-31T00:00:00.000Z",
  MONGODB_URI: "mongodb://example.invalid/db",
  RESEND_API_KEY: "re_test_fake",
  RESEND_FROM_EMAIL: "notifications@romanizedmm.com",
};
const counts = { claimed: 0, sent: 0, retry_wait: 0, failed: 0, uncertain: 0, skipped: 0, lost_claim: 0, paused: false };

test("production processor defaults to disabled before creating any DB/provider work", async () => {
  for (const enabled of [undefined, "", "false", "TRUE", "1"]) {
    assert.deepEqual(await runSongRequestNotificationBatch({ ...env, SONG_REQUEST_EMAIL_ENABLED: enabled }, async () => {
      throw new Error("must not execute");
    }), { enabled: false });
  }
});

test("enabled delivery requires explicit cutoff, DB config, key and a RomanizedMM sender (not provider test sender)", async () => {
  for (const override of [
    { SONG_REQUEST_EMAIL_START_AT: undefined }, { SONG_REQUEST_EMAIL_START_AT: "yesterday" },
    { MONGODB_URI: "" }, { RESEND_API_KEY: "" }, { RESEND_FROM_EMAIL: undefined },
    { RESEND_FROM_EMAIL: "onboarding@resend.dev" }, { RESEND_FROM_EMAIL: "bad@romanizedmm.com.example.com" },
  ]) {
    await assert.rejects(runSongRequestNotificationBatch({ ...env, ...override }, async () => {
      throw new Error("must not execute");
    }), EmailSendError);
  }
  assert.equal(readSongRequestDeliveryConfig({ ...env, RESEND_FROM_EMAIL: "notify@mail.romanizedmm.com" })?.fromEmail, "notify@mail.romanizedmm.com");
  assert.deepEqual(await runSongRequestNotificationBatch(env, async config => {
    assert.equal(config.startAt.toISOString(), env.SONG_REQUEST_EMAIL_START_AT);
    assert.equal(config.fromEmail, env.RESEND_FROM_EMAIL);
    return counts;
  }), { enabled: true, result: counts });
});
