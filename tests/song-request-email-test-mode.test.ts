import test from "node:test";
import assert from "node:assert/strict";
import { sendSongRequestTestEmail } from "@/infrastructure/notifications/song-request-email-test";
import { EmailSendError } from "@/shared/email";
import { readFileSync } from "node:fs";

const env = { RESEND_API_KEY: "re_test_not_a_real_key", SONG_REQUEST_EMAIL_TEST_TO: "owner@example.com" };
const id = "49a3999c-0ce1-4ea6-ab68-afcd6dc2e794";

test("manual test sends one marked sample email only to the configured test recipient", async () => {
  const keys: string[] = [];
  const fetcher: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(body.to, ["owner@example.com"]);
    assert.equal(body.from, "RomanizedMM <onboarding@resend.dev>");
    assert.match(body.subject, /^\[TEST\]/);
    assert.match(body.html, /Sample Song/);
    assert.match(body.text, /No song request was processed/);
    keys.push(new Headers(init?.headers).get("idempotency-key")!);
    return Response.json({ id });
  };
  assert.deepEqual(await sendSongRequestTestEmail("SEND_TEST_EMAIL", env, fetcher), { providerMessageId: id });
  await sendSongRequestTestEmail("SEND_TEST_EMAIL", env, fetcher);
  assert.equal(keys.length, 2);
  assert.ok(keys.every(key => key.startsWith("song-request-test/")));
  assert.notEqual(keys[0], keys[1]);
});

test("manual test can use an explicitly configured sender after domain verification", async () => {
  const fetcher: typeof fetch = async (_url, init) => {
    assert.equal(JSON.parse(String(init?.body)).from, "RomanizedMM <notifications@romanizedmm.com>");
    return Response.json({ id });
  };
  await sendSongRequestTestEmail("SEND_TEST_EMAIL", { ...env, RESEND_FROM_EMAIL: "notifications@romanizedmm.com" }, fetcher);
});

test("confirmation, key and single test address are mandatory before any network call", async () => {
  let calls = 0;
  const fetcher: typeof fetch = async () => { calls++; return Response.json({ id }); };
  await assert.rejects(sendSongRequestTestEmail("", env, fetcher), EmailSendError);
  for (const config of [
    {},
    { RESEND_API_KEY: env.RESEND_API_KEY },
    { SONG_REQUEST_EMAIL_TEST_TO: env.SONG_REQUEST_EMAIL_TEST_TO },
    { ...env, SONG_REQUEST_EMAIL_TEST_TO: "owner@example.com,listener@example.com" },
    { ...env, RESEND_FROM_EMAIL: "invalid" },
  ]) {
    await assert.rejects(sendSongRequestTestEmail("SEND_TEST_EMAIL", config, fetcher), EmailSendError);
  }
  assert.equal(calls, 0);
});

test("CLI requires an explicit send flag; fulfillment and publishing do not import the sender", () => {
  const cli = readFileSync("scripts/song-request-test-email.mjs", "utf8");
  assert.match(cli, /args\.length === 1 && args\[0\] === "--send"/);
  assert.match(cli, /args\.length === 0/);
  for (const file of [
    "modules/requests/application/song-request.service.ts",
    "modules/requests/infrastructure/song-request.repository.ts",
    "modules/publishing/application/publishing.service.ts",
    "app/admin/songs/song-actions.ts",
  ]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /sendSongRequestTestEmail|ResendEmailTransport|api\.resend\.com/);
  }
});
