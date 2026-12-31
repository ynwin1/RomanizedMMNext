import {
  ContentGenerationProviderError,
  GeneratedContentQualityError,
  InvalidGeneratedContentError,
} from "@/modules/content-generation";
import { IncompleteAiGenerationError } from "@/modules/ingestions/application/ingestion-generation.error";

const providerNotices = {
  model_unavailable: "AI model unavailable. Check the configured OpenAI model and project access before retrying.",
  timeout: "AI generation timed out. Your source is still saved; retry generation.",
  quota: "AI provider rate limit or quota reached. Check your OpenAI quota and retry when available.",
} as const;
type ProviderNotice = keyof typeof providerNotices;

/** Only known, non-sensitive codes may travel through the ingestion redirect. */
export function generationFailureNoticeCode(error: unknown): ProviderNotice | undefined {
  if (!(error instanceof ContentGenerationProviderError)) return undefined;
  if (error.causeCode === "http_404" || error.causeCode === "model_not_found") return "model_unavailable";
  if (error.causeCode === "timeout") return "timeout";
  if (error.causeCode === "http_429") return "quota";
  return undefined;
}

export function generationFailureNotice(code: string | undefined): string {
  switch (code) {
    case "model_unavailable": return providerNotices.model_unavailable;
    case "timeout": return providerNotices.timeout;
    case "quota": return providerNotices.quota;
    default: return "AI generation failed. You can retry without re-entering the source.";
  }
}

/** Safe, actionable admin-facing messages; never expose provider response bodies. */
export function generationFailureMessage(error: unknown): string {
  if (error instanceof ContentGenerationProviderError) {
    const code = generationFailureNoticeCode(error);
    if (code) return providerNotices[code];
    if (!error.retryable) return "AI provider rejected generation. Check the model configuration or provider access before retrying.";
    return "AI provider is temporarily unavailable. Retry generation.";
  }
  if (error instanceof GeneratedContentQualityError) {
    const field = error.issues[0]?.field;
    const label = field === "romanized" ? "Romanization" : field === "meaning" ? "English Meaning" : "Generated content";
    return label + " did not pass quality checks. Review the source lyrics, then retry.";
  }
  if (error instanceof InvalidGeneratedContentError || error instanceof IncompleteAiGenerationError) {
    return "AI returned incomplete or misaligned lyrics. Check the Burmese source lines and retry.";
  }
  return "Unable to generate AI content. Please try again.";
}
