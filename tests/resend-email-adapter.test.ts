import test from "node:test";
import assert from "node:assert/strict";
import { ResendEmailTransport } from "@/integrations/notifications/resend-email.adapter";
import { EmailSendError, type EmailSendFailureKind } from "@/shared/email";

const id = "49a3999c-0ce1-4ea6-ab68-afcd6dc2e794";
const config = { apiKey: "re_test_not_a_real_key", fromEmail: "notifications@example.com" };
const input = {
  to: "listener@example.com",
  subject: "Your requested song is ready!",
  html: "<p>Hello</p>",
  text: "Hello",
  idempotencyKey: "song-request/507f1f77bcf86cd799439011",
};
const success = () => Response.json({ id });

function assertFailure(kind: EmailSendFailureKind, status?: number, retryAfterMs?: number) {
  return (error: unknown) => {
    assert.ok(error instanceof EmailSendError);
    assert.equal(error.kind, kind);
    assert.equal(error.statusCode, status);
    assert.equal(error.retryAfterMs, retryAfterMs);
    assert.doesNotMatch(error.message, /listener@example|re_test_not|provider-secret/);
    return true;
  };
}

test("Resend adapter sends exactly one recipient, both content formats and the caller's idempotency key", async () => {
  const calls: RequestInit[] = [];
  const transport = new ResendEmailTransport(config, async (url, init) => {
    assert.equal(url, "https://api.resend.com/emails");
    assert.ok(init);
    calls.push(init);
    return success();
  });
  assert.deepEqual(await transport.send(input), { providerMessageId: id });
  await transport.send(input);
  assert.equal(calls.length, 2);
  const [first, second] = calls;
  const headers = new Headers(first.headers);
  assert.equal(headers.get("authorization"), "Bearer " + config.apiKey);
  assert.equal(headers.get("idempotency-key"), input.idempotencyKey);
  assert.equal(headers.get("content-type"), "application/json");
  assert.equal(first.method, "POST");
  assert.equal(first.redirect, "error");
  assert.ok(first.signal instanceof AbortSignal);
  assert.deepEqual(JSON.parse(String(first.body)), {
    from: "RomanizedMM <" + config.fromEmail + ">",
    to: [input.to], subject: input.subject, html: input.html, text: input.text,
  });
  assert.equal(first.body, second.body);
  assert.equal(new Headers(second.headers).get("idempotency-key"), input.idempotencyKey);
});

test("invalid config or message never reaches the provider", async () => {
  let calls = 0;
  const fetcher: typeof fetch = async () => { calls++; return success(); };
  for (const conf of [{ ...config, apiKey: "" }, { ...config, apiKey: "bad\nheader" }, { ...config, fromEmail: "bad,other@example.com" }]) {
    assert.throws(() => new ResendEmailTransport(conf, fetcher), assertFailure("configuration"));
  }
  const transport = new ResendEmailTransport(config, fetcher);
  for (const message of [
    { ...input, to: "one@example.com,two@example.com" },
    { ...input, to: "invalid" },
    { ...input, subject: "Hello\r\nBcc: someone@example.com" },
    { ...input, idempotencyKey: "" },
    { ...input, idempotencyKey: "x".repeat(257) },
    { ...input, idempotencyKey: "hello\nheader" },
    { ...input, text: "" },
    { ...input, html: "" },
    { ...input, bcc: "someone@example.com" },
  ]) {
    await assert.rejects(transport.send(message), assertFailure("invalid_input"));
  }
  assert.equal(calls, 0);
});

for (const scenario of [
  { status: 429, name: "rate_limit_exceeded", kind: "rate_limited", retry: "3", millis: 3000 },
  { status: 429, name: "daily_quota_exceeded", kind: "quota_exceeded" },
  { status: 429, name: "monthly_quota_exceeded", kind: "quota_exceeded" },
  { status: 401, name: "validation_error", kind: "configuration" },
  { status: 403, name: "validation_error", kind: "configuration" },
  { status: 422, name: "validation_error", kind: "rejected" },
  { status: 400, name: "invalid_idempotency_key", kind: "rejected" },
  { status: 409, name: "invalid_idempotent_request", kind: "idempotency_conflict" },
  { status: 409, name: "concurrent_idempotent_requests", kind: "ambiguous" },
  { status: 500, name: "application_error", kind: "ambiguous" },
  { status: 503, name: "service_unavailable", kind: "ambiguous" },
  { status: 408, name: "timeout", kind: "ambiguous" },
  { status: 499, name: "unknown", kind: "ambiguous" },
  { status: 422, name: "invalid_idempotent_request", kind: "idempotency_conflict" },
] as const) {
  test("Resend classifies HTTP " + scenario.status + " " + scenario.name + " without leaking the provider response", async () => {
    let calls = 0;
    const transport = new ResendEmailTransport(config, async () => {
      calls++;
      return Response.json({ name: scenario.name, message: "provider-secret listener@example.com " + config.apiKey }, {
        status: scenario.status,
        headers: "retry" in scenario && typeof scenario.retry === "string" ? { "Retry-After": scenario.retry } : {},
      });
    });
    await assert.rejects(transport.send(input), assertFailure(scenario.kind, scenario.status, "millis" in scenario ? scenario.millis : undefined));
    assert.equal(calls, 1, "transport never autonomously retries");
  });
}

test("network failure or lost acknowledgement is ambiguous and must not be counted as sent", async () => {
  const network = new ResendEmailTransport(config, async () => { throw new Error("provider-secret listener@example.com"); });
  await assert.rejects(network.send(input), assertFailure("ambiguous"));
  for (const response of [new Response("<html>proxy error</html>", { status: 200 }), Response.json({ id: "provider-secret" }), Response.json({})]) {
    const transport = new ResendEmailTransport(config, async () => response);
    await assert.rejects(transport.send(input), assertFailure("ambiguous", 200));
  }
});
