import test from "node:test";
import assert from "node:assert/strict";
import { generationFailureMessage } from "@/app/admin/ingestions/generation-failure-message";
import { generationFailureNotice } from "@/shared/ai-generation-failure-message";
import { ContentGenerationProviderError, InvalidGeneratedContentError, GeneratedContentQualityError } from "@/modules/content-generation";
import { IncompleteAiGenerationError } from "@/modules/ingestions/application/ingestion-generation.error";

test("generation failures distinguish retryable, quota and configuration problems safely", () => {
  assert.match(generationFailureMessage(new ContentGenerationProviderError("secret", true, "http_429")), /quota reached/);
  assert.match(generationFailureMessage(new ContentGenerationProviderError("secret", true, "http_500")), /temporarily unavailable/);
  assert.match(generationFailureMessage(new ContentGenerationProviderError("secret", false, "http_404")), /model unavailable/);
  assert.match(generationFailureMessage(new ContentGenerationProviderError("secret", true, "timeout")), /timed out/);
  assert.match(generationFailureMessage(new ContentGenerationProviderError("secret", false, "invalid_auth")), /configuration/);
  assert.doesNotMatch(generationFailureMessage(new ContentGenerationProviderError("secret", false)), /secret/);
});

test("generation failures distinguish invalid output and do not blame the source", () => {
  const quality = new GeneratedContentQualityError([{ field: "romanized", code: "romanized_sentence_not_capitalized", message: "Bad" } as any]);
  assert.match(generationFailureMessage(quality), /Romanization did not pass/);
  assert.match(generationFailureMessage(new InvalidGeneratedContentError()), /source was not changed/);
  assert.match(generationFailureMessage(new IncompleteAiGenerationError()), /source was not changed/);
  assert.match(generationFailureMessage(new Error("secret")), /Unable to generate/);
});

test("ingestion redirect notice accepts known codes and does not display arbitrary query text", () => {
  assert.match(generationFailureNotice("model_unavailable"), /model unavailable/);
  assert.match(generationFailureNotice("timeout"), /timed out/);
  assert.match(generationFailureNotice("quota"), /quota reached/);
  assert.doesNotMatch(generationFailureNotice("secret text"), /secret text/);
});

test("English script leakage reports generated line numbers without exposing lyric text", () => {
  const message = generationFailureMessage(new GeneratedContentQualityError([
    { code: "meaning_contains_myanmar_script", field: "meaning", lineIndex: 4, message: "private generated text" },
    { code: "meaning_contains_myanmar_script", field: "meaning", lineIndex: 7, message: "private generated text" },
  ]));
  assert.match(message, /English Meaning did not pass validation/);
  assert.match(message, /generated lines 5, 8/);
  assert.match(message, /AI left Myanmar characters/);
  assert.match(message, /source was not changed/);
  assert.doesNotMatch(message, /private generated text|Review the source/);
});
