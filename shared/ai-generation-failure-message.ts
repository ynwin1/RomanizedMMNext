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
  output_quality: "AI-generated output did not pass validation. Your Burmese source was not changed; retry generation to see any remaining issues.",
  output_alignment: "AI returned incomplete or misaligned output. Your Burmese source was not changed; retry generation.",
} as const;
type ProviderNotice = keyof typeof providerNotices;

/** Only known, non-sensitive codes may travel through the ingestion redirect. */
export function generationFailureNoticeCode(error: unknown): ProviderNotice | undefined {
  if (error instanceof GeneratedContentQualityError) return "output_quality";
  if (error instanceof InvalidGeneratedContentError || error instanceof IncompleteAiGenerationError) return "output_alignment";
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
    case "output_quality": return providerNotices.output_quality;
    case "output_alignment": return providerNotices.output_alignment;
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
    const issue = error.issues[0];
    const label = issue?.field === "romanized" ? "Romanization" : issue?.field === "meaning" ? "English Meaning" : issue?.field === "about" ? "About" : issue?.field === "whenToListen" ? "When to listen" : "Generated content";
    const related = error.issues.filter(item => item.code === issue?.code && item.field === issue?.field);
    const lineNumbers = [...new Set(related.flatMap(item =>
      typeof item.lineIndex === "number" && Number.isSafeInteger(item.lineIndex) && item.lineIndex >= 0
        ? [item.lineIndex + 1] : [],
    ))].sort((a, b) => a - b);
    const location = lineNumbers.length
      ? " (generated line" + (lineNumbers.length === 1 ? " " : "s ") + lineNumbers.slice(0, 5).join(", ") + (lineNumbers.length > 5 ? ", …" : "") + ")"
      : "";
    const reason = issue?.code === "meaning_contains_myanmar_script" || issue?.code === "romanization_contains_myanmar_script"
      ? "the AI left Myanmar characters in the output"
      : issue?.code === "meaning_sentence_not_capitalized" || issue?.code === "romanization_sentence_not_capitalized"
        ? "a generated sentence starts with a lowercase letter"
        : issue?.code === "about_multiline" || issue?.code === "when_to_listen_multiline"
          ? "the AI returned multiple lines instead of one"
          : "the AI output did not meet the required format";
    return label + " did not pass validation" + location + ": " + reason + ". Your Burmese source was not changed; retry generation.";
  }
  if (error instanceof InvalidGeneratedContentError || error instanceof IncompleteAiGenerationError) {
    return providerNotices.output_alignment;
  }
  return "Unable to generate AI content. Please try again.";
}
