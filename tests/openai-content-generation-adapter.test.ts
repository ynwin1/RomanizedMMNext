import test from "node:test";
import assert from "node:assert/strict";
import { OpenAIContentGenerationAdapter } from "@/integrations/ai/openai-content-generation.adapter";
import { OpenAIResponsesClient } from "@/integrations/ai/openai-responses.client";
import { ContentGenerationProviderError } from "@/modules/content-generation";
import { logger } from "@/infrastructure/logging/logger";

function response(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function completed(text: string) {
  return {
    status: "completed",
    output: [{
      type: "message",
      content: [{ type: "output_text", text }],
    }],
  };
}

test("OpenAI adapter uses Responses structured output without storing responses", async () => {
  let requestBody: any;
  const fetcher: typeof fetch = async (_input, init) => {
    requestBody = JSON.parse(String(init?.body));
    return response(completed(JSON.stringify({
      lines: [{ index: 0, text: "min ga lar par" }],
    })));
  };

  const adapter = new OpenAIContentGenerationAdapter(new OpenAIResponsesClient({
    apiKey: "test-key",
    model: "test-model",
    baseUrl: "https://example.test/v1",
    fetcher,
  }));

  const result = await adapter.romanize({ lines: [{ index: 0, text: "မင်္ဂလာပါ" }] });
  assert.equal(result.lines[0]?.text, "min ga lar par");
  assert.equal(requestBody.model, "test-model");
  assert.equal(requestBody.store, false);
  assert.equal(requestBody.reasoning.effort, "low");
  assert.equal(requestBody.text.format.type, "json_schema");
  assert.equal(requestBody.text.format.strict, true);
  assert.equal(requestBody.text.format.name, "romanized_lyrics");
  assert.match(requestBody.instructions, /Use sentence case, NOT Title Case/);
  assert.match(requestBody.instructions, /not the first letter of every word/);
  assert.match(requestBody.instructions, /except proper names, acronyms/);
});

test("editorial generation instructs consistent About and When to listen openings", async () => {
  let requestBody: any;
  const adapter = new OpenAIContentGenerationAdapter(new OpenAIResponsesClient({
    apiKey: "test-key",
    model: "test-model",
    baseUrl: "https://example.test/v1",
    fetcher: async (_input, init) => {
      requestBody = JSON.parse(String(init?.body));
      return response(completed(JSON.stringify({
        about: "Song Name, meaning My Lost Love, is a Burmese song about heartbreak.",
        whenToListen: "When you are missing someone you love.",
      })));
    },
  }));

  const result = await adapter.generateEditorialMetadata({
    songName: "Song Name",
    artistNames: ["Artist"],
    lines: [{ index: 0, text: "မြန်မာ" }],
    romanizedLines: [{ index: 0, text: "Myanmar" }],
    meaningLines: [{ index: 0, text: "Myanmar" }],
  });

  assert.match(requestBody.instructions, /MUST start with this exact structure/);
  assert.match(requestBody.instructions, /3-4 words/);
  assert.match(requestBody.instructions, /Use the provided songName verbatim/);
  assert.match(requestBody.instructions, /MUST begin with the exact words 'When you are '/);
  assert.equal(result.whenToListen, "When you are missing someone you love.");
});

test("OpenAI client classifies retryable HTTP failures without leaking response bodies", async () => {
  const client = new OpenAIResponsesClient({
    apiKey: "test-key",
    model: "test-model",
    fetcher: async () => response({ secret: "provider-body" }, 429),
  });

  await assert.rejects(
    () => client.generateStructured({
      instructions: "test",
      input: "test",
      schemaName: "test_schema",
      schema: { type: "object" },
    }),
    (error: unknown) => {
      assert.ok(error instanceof ContentGenerationProviderError);
      assert.equal(error.retryable, true);
      assert.equal(error.causeCode, "http_429");
      assert.doesNotMatch(error.message, /provider-body|secret/);
      return true;
    },
  );
});

test("OpenAI client rejects refusals and malformed structured output", async () => {
  const refusal = new OpenAIResponsesClient({
    apiKey: "test-key",
    model: "test-model",
    fetcher: async () => response({
      status: "completed",
      output: [{ content: [{ type: "refusal", refusal: "No" }] }],
    }),
  });
  await assert.rejects(
    () => refusal.generateStructured({ instructions: "", input: "", schemaName: "x", schema: {} }),
    (error: unknown) => error instanceof ContentGenerationProviderError && error.causeCode === "refusal",
  );

  const malformed = new OpenAIResponsesClient({
    apiKey: "test-key",
    model: "test-model",
    fetcher: async () => response(completed("not-json")),
  });
  await assert.rejects(
    () => malformed.generateStructured({ instructions: "", input: "", schemaName: "x", schema: {} }),
    (error: unknown) => error instanceof ContentGenerationProviderError && error.causeCode === "malformed_output",
  );
});


const request = { instructions: "private instructions", input: "private source lyrics", schemaName: "english_meaning", schema: {} };

test("provider timeout aborts an outstanding request and returns a retryable error", async () => {
  const client = new OpenAIResponsesClient({
    apiKey: "test-key",
    model: "test-model",
    timeoutMs: 10,
    fetcher: async (_input, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    }),
  });
  await assert.rejects(() => client.generateStructured(request),
    (error: unknown) => error instanceof ContentGenerationProviderError &&
      error.causeCode === "timeout" && error.retryable);
});

test("a retired model records safe diagnostics without retrying or leaking provider text", async t => {
  const warn = t.mock.method(logger, "warn", () => {});
  let calls = 0;
  const client = new OpenAIResponsesClient({
    apiKey: "test-key", model: "test-model",
    fetcher: async () => {
      calls++;
      return new Response(JSON.stringify({ error: { code: "model_not_found", message: "private provider body" } }), {
        status: 404, headers: { "x-request-id": "req_test_123" },
      });
    },
  });
  await assert.rejects(() => client.generateStructured(request), (error: unknown) =>
    error instanceof ContentGenerationProviderError && error.causeCode === "http_404" &&
      !error.retryable && !error.message.includes("private provider body"));
  assert.equal(calls, 1);
  const [message, metadata] = warn.mock.calls[0].arguments as unknown as [string, Record<string, unknown>];
  assert.equal(message, "OpenAI content generation failed");
  assert.equal(metadata.model, "test-model");
  assert.equal(metadata.stage, "english_meaning");
  assert.equal(metadata.providerRequestId, "req_test_123");
  assert.equal(metadata.providerCode, "model_not_found");
  assert.equal(metadata.status, 404);
  assert.doesNotMatch(JSON.stringify(metadata), /private provider body|private source lyrics|private instructions|test-key/);
});
