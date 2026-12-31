import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_OPENAI_CONTENT_MODEL, DEFAULT_OPENAI_CONTENT_TIMEOUT_MS, resolveOpenAIContentModel, resolveMoodometerModel, resolveOpenAIContentTimeoutMs } from "@/integrations/ai/openai-config";

test("content and Moodometer use the active shared default and preserve explicit overrides", () => {
  assert.equal(DEFAULT_OPENAI_CONTENT_MODEL, "gpt-6.2-sol");
  assert.equal(resolveOpenAIContentModel({}), DEFAULT_OPENAI_CONTENT_MODEL);
  assert.equal(resolveMoodometerModel({}), DEFAULT_OPENAI_CONTENT_MODEL);
  assert.equal(resolveOpenAIContentModel({ OPENAI_CONTENT_MODEL: "  " }), DEFAULT_OPENAI_CONTENT_MODEL);
  assert.equal(resolveMoodometerModel({ OPENAI_CONTENT_MODEL: " model-a " }), "model-a");
  assert.equal(resolveMoodometerModel({ OPENAI_CONTENT_MODEL: "model-a", MOODOMETER_MODEL: " model-b " }), "model-b");
  assert.equal(resolveMoodometerModel({ OPENAI_CONTENT_MODEL: "model-a", MOODOMETER_MODEL: " " }), "model-a");
});

test("generation timeout validates optional environment configuration", () => {
  assert.equal(resolveOpenAIContentTimeoutMs({}), DEFAULT_OPENAI_CONTENT_TIMEOUT_MS);
  assert.equal(resolveOpenAIContentTimeoutMs({ OPENAI_CONTENT_TIMEOUT_MS: "45000" }), 45000);
  for (const invalid of ["", "NaN", "-1", "999", "180001", "1000.5"]) {
    assert.equal(resolveOpenAIContentTimeoutMs({ OPENAI_CONTENT_TIMEOUT_MS: invalid }), DEFAULT_OPENAI_CONTENT_TIMEOUT_MS);
  }
});
