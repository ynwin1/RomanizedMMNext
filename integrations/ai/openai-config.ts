/** Shared runtime defaults; existing environment overrides remain supported. */
export const DEFAULT_OPENAI_CONTENT_MODEL = "gpt-6.2-sol";
export const DEFAULT_OPENAI_CONTENT_TIMEOUT_MS = 90_000;

export function resolveOpenAIContentModel(environment: Readonly<Record<string, string | undefined>> = process.env): string {
  return environment.OPENAI_CONTENT_MODEL?.trim() || DEFAULT_OPENAI_CONTENT_MODEL;
}

export function resolveMoodometerModel(environment: Readonly<Record<string, string | undefined>> = process.env): string {
  return environment.MOODOMETER_MODEL?.trim() || resolveOpenAIContentModel(environment);
}

/** Limit each provider call, not the whole multi-step generation workflow. */
export function resolveOpenAIContentTimeoutMs(environment: Readonly<Record<string, string | undefined>> = process.env): number {
  const configured = Number(environment.OPENAI_CONTENT_TIMEOUT_MS);
  return Number.isInteger(configured) && configured >= 1_000 && configured <= 180_000
    ? configured
    : DEFAULT_OPENAI_CONTENT_TIMEOUT_MS;
}
