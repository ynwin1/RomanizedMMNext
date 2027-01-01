import { z } from "zod";
import { EmailSendError, type EmailSendFailureKind, type EmailSendInput, type EmailSendReceipt, type EmailTransport } from "@/shared/email";

const SEND_URL = "https://api.resend.com/emails";
const REQUEST_TIMEOUT_MS = 10_000;
const Address = z.string().email();
const IdempotencyKey = /^[A-Za-z0-9._:/-]{1,256}$/;

const Message = z.object({
  to: Address,
  subject: z.string().min(1).refine(value => !/[\u0000-\u001f\u007f]/.test(value)),
  html: z.string().min(1),
  text: z.string().min(1),
  idempotencyKey: z.string().regex(IdempotencyKey),
}).strict();

export interface ResendEmailConfig {
  readonly apiKey: string;
  /** Bare, verified sender address (onboarding@resend.dev for test-only sending). */
  readonly fromEmail: string;
}

function retryAfterMs(headers: Headers): number | undefined {
  const value = headers.get("retry-after");
  if (value === null) return undefined;
  // Provider uses seconds; also support the standard HTTP-date format.
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isSafeInteger(ms) && ms >= 0 ? ms : undefined;
}

function failureKind(status: number, name: unknown): EmailSendFailureKind {
  if (name === "invalid_idempotent_request") return "idempotency_conflict";
  if (name === "concurrent_idempotent_requests") return "ambiguous";
  if (status === 401 || status === 403) return "configuration";
  if (status === 429) {
    return name === "daily_quota_exceeded" || name === "monthly_quota_exceeded"
      ? "quota_exceeded" : "rate_limited";
  }
  if (status === 409) {
    // A concurrent send may already have reached the provider. A changed payload
    // on an old key must never be silently retried under a fresh key.
    return name === "concurrent_idempotent_requests" ? "ambiguous" : "idempotency_conflict";
  }
  // Only known explicit client rejections prove non-acceptance. Unexpected
  // statuses must not permit a fresh send identity through manual retry.
  if ([400, 404, 405, 413, 415, 422].includes(status)) return "rejected";
  return "ambiguous";
}

export class ResendEmailTransport implements EmailTransport {
  private readonly apiKey: string;
  private readonly fromEmail: string;

  constructor(config: ResendEmailConfig, private readonly fetcher: typeof fetch = fetch) {
    if (!config.apiKey || !/^[^\s\u0000-\u001f\u007f]+$/.test(config.apiKey) ||
        !Address.safeParse(config.fromEmail).success) {
      throw new EmailSendError("configuration");
    }
    this.apiKey = config.apiKey;
    this.fromEmail = config.fromEmail;
  }

  async send(input: EmailSendInput): Promise<EmailSendReceipt> {
    const parsed = Message.safeParse(input);
    if (!parsed.success) throw new EmailSendError("invalid_input");
    const { to, subject, html, text, idempotencyKey } = parsed.data;
    let response: Response;
    try {
      response = await this.fetcher(SEND_URL, {
        method: "POST",
        // Do not forward credentials or request content to redirected hosts.
        redirect: "error",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: {
          Authorization: "Bearer " + this.apiKey,
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          from: `RomanizedMM <${this.fromEmail}>`,
          to: [to], subject, html, text,
        }),
      });
    } catch {
      // Network/timeout failures can occur after the provider accepted the send.
      throw new EmailSendError("ambiguous");
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      // A success status with a lost/unparseable body is still ambiguous.
      if (response.ok) throw new EmailSendError("ambiguous", response.status);
    }

    if (!response.ok) {
      const errorName = typeof payload === "object" && payload !== null && "name" in payload
        ? payload.name : undefined;
      throw new EmailSendError(failureKind(response.status, errorName), response.status, retryAfterMs(response.headers));
    }

    const accepted = z.object({ id: z.string().uuid() }).safeParse(payload);
    if (!accepted.success) throw new EmailSendError("ambiguous", response.status);
    return { providerMessageId: accepted.data.id };
  }
}
