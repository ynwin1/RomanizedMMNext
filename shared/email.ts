export interface EmailContent {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
}

export interface EmailSendInput extends EmailContent {
  /** Exactly one recipient; no CC/BCC or arbitrary recipient lists. */
  readonly to: string;
  /** Caller-owned stable key. A retry must reuse the same key and identical content. */
  readonly idempotencyKey: string;
}

export interface EmailSendReceipt {
  /** The provider accepted the send; this is not a delivery confirmation. */
  readonly providerMessageId: string;
}

export interface EmailTransport {
  send(input: EmailSendInput): Promise<EmailSendReceipt>;
}

export type EmailSendFailureKind =
  | "configuration"
  | "invalid_input"
  | "rate_limited"
  | "quota_exceeded"
  | "rejected"
  | "idempotency_conflict"
  | "ambiguous";

const FAILURE_MESSAGES: Record<EmailSendFailureKind, string> = {
  configuration: "Email provider configuration or permissions are invalid.",
  invalid_input: "Email input is invalid.",
  rate_limited: "Email provider rate limit reached.",
  quota_exceeded: "Email provider sending quota reached.",
  rejected: "Email provider rejected the request.",
  idempotency_conflict: "Email idempotency key conflicts with an earlier request.",
  ambiguous: "Email send outcome is uncertain. Reconcile before resending.",
};

/** Only fixed, non-sensitive diagnostics are exposed. No raw provider body, key or address. */
export class EmailSendError extends Error {
  constructor(
    readonly kind: EmailSendFailureKind,
    readonly statusCode?: number,
    readonly retryAfterMs?: number,
  ) {
    super(FAILURE_MESSAGES[kind]);
    this.name = "EmailSendError";
  }
}
