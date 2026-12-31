import test from "node:test";
import assert from "node:assert/strict";
import { GeneratedContentQualityError } from "@/modules/content-generation/application/content-generation.error";
import { logger, sanitizeLogString } from "@/infrastructure/logging/logger";

test("logger sanitization redacts Mongo connection strings", () => {
  assert.equal(
    sanitizeLogString("connect failed mongodb+srv://user:pass@cluster.example/db?retryWrites=true"),
    "connect failed [REDACTED_DATABASE_URL]",
  );
  assert.equal(
    sanitizeLogString("mongodb://secret-host/internal"),
    "[REDACTED_DATABASE_URL]",
  );
});

test("logger sanitization redacts common secret query values and bearer tokens", () => {
  assert.equal(
    sanitizeLogString("https://example.com/callback?token=abc123&next=/home"),
    "https://example.com/callback?token=[REDACTED]&next=/home",
  );
  assert.equal(
    sanitizeLogString("Authorization: Bearer abc.def.ghi"),
    "Authorization: Bearer [REDACTED]",
  );
});

test("logger sanitization preserves ordinary diagnostic text", () => {
  assert.equal(
    sanitizeLogString("Song request persistence failed for request 17"),
    "Song request persistence failed for request 17",
  );
});

test("quality errors log issue codes and zero-based indexes without generated text", t => {
  const spy = t.mock.method(console, "error", () => {});
  logger.error("generation failed", new GeneratedContentQualityError([
    { code: "meaning_contains_myanmar_script", field: "meaning", lineIndex: 4, message: "private generated text" },
  ]), { requestId: "test-request" });
  const [, diagnostic] = spy.mock.calls[0].arguments as unknown as [unknown, unknown];
  assert.match(JSON.stringify(diagnostic), /meaning_contains_myanmar_script/);
  assert.match(JSON.stringify(diagnostic), /"lineIndex":4/);
  assert.match(JSON.stringify(diagnostic), /test-request/);
  assert.doesNotMatch(JSON.stringify(diagnostic), /private generated text/);
});
