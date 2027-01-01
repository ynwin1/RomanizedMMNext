import { createHash, randomUUID } from "node:crypto";
import { EmailSendError, type EmailSendInput, type EmailTransport } from "@/shared/email";
import { NotFoundError } from "@/shared/errors/not-found.error";
import type { SongEntity } from "@/modules/songs/domain/song.types";
import type { NotificationFailureKind } from "../domain/song-request.types";
import { SongRequestNotificationEmailSchema } from "./song-request.validation";
import { renderSongRequestFulfilledEmail } from "./song-request-notification-email";
import type { NotificationClaim, NotificationResolution, SongRequestNotificationRepository } from "./song-request-notification.repository";

export const NOTIFICATION_LEASE_MS = 2 * 60_000;
export const NOTIFICATION_MAX_ATTEMPTS = 5;
// Resend retains idempotency keys for 24 hours; leave an hour's safety margin.
export const NOTIFICATION_RETRY_WINDOW_MS = 23 * 60 * 60_000;
const BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000];
const MAX_BATCH_SIZE = 10;

type NotificationSong = Pick<SongEntity, "songName" | "artistName" | "mmid">;
export type NotificationOutcome = NotificationResolution["status"] | "lost_claim";
export interface NotificationBatchResult {
  claimed: number;
  sent: number;
  retry_wait: number;
  failed: number;
  uncertain: number;
  skipped: number;
  lost_claim: number;
  paused: boolean;
}

interface ProcessorDependencies {
  store: SongRequestNotificationRepository;
  getPublishedSong: (mmid: number) => Promise<NotificationSong>;
  transport: EmailTransport;
  /** Non-secret digest binding retries to the same provider credentials/sender. */
  providerIdentity: string;
  now?: () => Date;
  token?: () => string;
}

function fingerprint(input: EmailSendInput, providerIdentity: string): string {
  return createHash("sha256").update(JSON.stringify([
    providerIdentity, input.idempotencyKey, input.to, input.subject, input.html, input.text,
  ])).digest("hex");
}

function providerPause(kind: NotificationFailureKind, retryAfterMs: number | undefined, now: Date): Date | undefined {
  let minimum: number;
  switch (kind) {
    case "configuration": minimum = 60 * 60_000; break;
    case "quota_exceeded": minimum = 6 * 60 * 60_000; break;
    case "rate_limited": case "ambiguous": minimum = 60_000; break;
    default: return undefined;
  }
  // Keep provider-wide pauses bounded; the individual job has a stricter retry deadline.
  return new Date(now.getTime() + Math.min(24 * 60 * 60_000, Math.max(minimum, retryAfterMs ?? 0)));
}

export class SongRequestNotificationProcessor {
  private readonly now: () => Date;
  private readonly token: () => string;

  constructor(private readonly dependencies: ProcessorDependencies) {
    this.now = dependencies.now ?? (() => new Date());
    this.token = dependencies.token ?? randomUUID;
  }

  async runBatch(startAt: Date, limit = MAX_BATCH_SIZE): Promise<NotificationBatchResult> {
    if (!Number.isFinite(startAt.getTime()) || !Number.isInteger(limit) || limit < 1 || limit > MAX_BATCH_SIZE) {
      throw new Error("Invalid email notification batch configuration.");
    }
    const result: NotificationBatchResult = {
      claimed: 0, sent: 0, retry_wait: 0, failed: 0, uncertain: 0, skipped: 0, lost_claim: 0, paused: false,
    };
    if ((await this.dependencies.store.getProviderPauseUntil(this.now(), startAt))) {
      result.paused = true;
      return result;
    }
    for (let i = 0; i < limit; i++) {
      const now = this.now();
      const claim = await this.dependencies.store.claimNext(now, startAt, this.token(), new Date(now.getTime() + NOTIFICATION_LEASE_MS));
      if (!claim) break;
      result.claimed++;
      const { outcome, pause } = await this.process(claim);
      result[outcome]++;
      // Don't burn more attempts across the queue on a provider-wide limit/outage.
      if (pause) { result.paused = true; break; }
    }
    return result;
  }

  /** The event path never sweeps other requests or schedules automatic retry work. */
  async runRequest(id: string): Promise<NotificationOutcome | "not_eligible"> {
    const now = this.now();
    const claim = await this.dependencies.store.claimRequest(id, now, this.token(), new Date(now.getTime() + NOTIFICATION_LEASE_MS));
    return claim ? this.runClaim(claim) : "not_eligible";
  }

  /** The initial or explicitly claimed manual send makes exactly one provider attempt. */
  async runClaim(claim: NotificationClaim): Promise<NotificationOutcome> {
    const pause = await this.dependencies.store.getProviderPauseUntil(this.now());
    if (pause) {
      return await this.dependencies.store.resolve(claim, {
        status: claim.notification.mayHaveSent ? "uncertain" : "failed",
        at: this.now(), failureKind: "provider_paused",
        mayHaveSent: claim.notification.mayHaveSent === true, providerPauseUntil: pause,
      }) ? (claim.notification.mayHaveSent ? "uncertain" : "failed") : "lost_claim";
    }
    return (await this.process(claim, true)).outcome;
  }

  private async process(claim: NotificationClaim, direct = false): Promise<{ outcome: NotificationOutcome; pause: boolean }> {
    const current = claim.notification;
    // One explicitly audited requeue may add at most one claim to the lifetime budget.
    const maxAttempts = NOTIFICATION_MAX_ATTEMPTS + (current.manualRetryAt && current.manualRetryBy ? 1 : 0);
    const priorUncertainty = current.mayHaveSent === true;
    const first = current.firstAttemptAt;
    const expired = (at: Date) => first !== undefined && at.getTime() >= first.getTime() + NOTIFICATION_RETRY_WINDOW_MS;
    const finish = async (resolution: NotificationResolution) => ({
      outcome: await this.dependencies.store.resolve(claim, resolution) ? resolution.status : "lost_claim" as const,
      pause: resolution.status !== "sent" && resolution.providerPauseUntil !== undefined,
    });
    const terminal = (failureKind: NotificationFailureKind, mayHaveSent: boolean, skip = false, pause?: Date) =>
      finish({
        status: mayHaveSent ? "uncertain" : skip ? "skipped" : "failed",
        at: this.now(), failureKind, mayHaveSent, providerPauseUntil: pause,
      });
    const retry = (kind: NotificationFailureKind, mayHaveSent: boolean, firstAttemptAt?: Date, pause?: Date) => {
      const now = this.now();
      const attempts = current.attempts ?? 1;
      const nextAttemptAt = new Date(Math.max(now.getTime() + (BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)] ?? BACKOFF_MS[0]), pause?.getTime() ?? 0));
      if (direct || attempts >= maxAttempts) return terminal(kind, mayHaveSent, false, pause);
      if (firstAttemptAt && nextAttemptAt.getTime() >= firstAttemptAt.getTime() + NOTIFICATION_RETRY_WINDOW_MS) {
        return terminal("retry_window_expired", mayHaveSent, false, pause);
      }
      return finish({ status: "retry_wait", at: now, nextAttemptAt, failureKind: kind, mayHaveSent, providerPauseUntil: pause });
    };

    if (!direct && (current.attempts ?? 1) > maxAttempts) return terminal("attempts_exhausted", priorUncertainty);
    if (expired(this.now())) return terminal("retry_window_expired", priorUncertainty);
    // Inconsistent attempt metadata must fail closed; don't risk a fresh delivery.
    if (Boolean(first) !== Boolean(current.payloadFingerprint) || (priorUncertainty && !first)) {
      return terminal("payload_changed", true);
    }
    const email = SongRequestNotificationEmailSchema.safeParse(claim.notifyEmail);
    const mmid = claim.fulfilledSongMmid;
    if (!email.success || typeof mmid !== "number" || !Number.isSafeInteger(mmid) || mmid <= 0) {
      return terminal("source_unavailable", priorUncertainty, true);
    }

    let song: NotificationSong;
    try {
      song = await this.dependencies.getPublishedSong(mmid);
    } catch (error) {
      if (error instanceof NotFoundError) return terminal("source_unavailable", priorUncertainty, true);
      return retry("source_lookup", priorUncertainty, first);
    }

    let input: EmailSendInput;
    try {
      if (song.mmid !== mmid) return terminal("source_unavailable", priorUncertainty, true);
      input = {
        ...renderSongRequestFulfilledEmail(song),
        to: email.data,
        // Stable for this delivery generation across crashes; only a confirmed
        // non-acceptance allows a new generation through the authorized manual claim.
        idempotencyKey: "song-request-fulfilled/" + claim.id +
          (current.deliveryGeneration ? "/manual-" + current.deliveryGeneration : ""),
      };
    } catch {
      return terminal("source_unavailable", priorUncertainty, true);
    }
    const hash = fingerprint(input, this.dependencies.providerIdentity);
    if (current.payloadFingerprint && current.payloadFingerprint !== hash) {
      // Never re-render a different payload under a new key to "fix" an uncertain send.
      return terminal("payload_changed", priorUncertainty);
    }

    const at = this.now();
    if (expired(at)) return terminal("retry_window_expired", priorUncertainty);
    const firstAttemptAt = first ?? at;
    const leaseExpiresAt = new Date(at.getTime() + NOTIFICATION_LEASE_MS);
    if (!await this.dependencies.store.beginAttempt(claim, { at, firstAttemptAt, payloadFingerprint: hash, leaseExpiresAt })) {
      // Eligibility changed or another worker owns the lease. Never call the provider.
      return { outcome: "lost_claim", pause: false };
    }

    // A long process pause after journaling must not start a send outside this lease/window.
    const beforeSend = this.now().getTime();
    if (beforeSend >= leaseExpiresAt.getTime() || beforeSend >= firstAttemptAt.getTime() + NOTIFICATION_RETRY_WINDOW_MS) {
      return terminal("retry_window_expired", priorUncertainty);
    }

    let receipt;
    try {
      receipt = await this.dependencies.transport.send(input);
    } catch (error) {
      // The transport exposes known rejections vs uncertain network/acknowledgement outcomes.
      const kind = error instanceof EmailSendError ? error.kind : "ambiguous";
      const mayHaveSent = priorUncertainty || kind === "ambiguous" || kind === "idempotency_conflict";
      // Configuration can be corrected immediately by the administrator. Rate/quota
      // pauses still protect the provider from repeated clicks and publication events.
      const pause = direct && kind === "configuration" ? undefined : providerPause(kind, error instanceof EmailSendError ? error.retryAfterMs : undefined, this.now());
      if (kind === "rate_limited" || kind === "quota_exceeded" || kind === "configuration" || kind === "ambiguous") {
        return retry(kind, mayHaveSent, firstAttemptAt, pause);
      }
      return terminal(kind, mayHaveSent);
    }
    // Intentionally outside the send catch: if recording acceptance fails, leave the
    // durable uncertain marker and recover later with exactly the same key/body.
    return finish({ status: "sent", at: this.now(), providerMessageId: receipt.providerMessageId });
  }
}
