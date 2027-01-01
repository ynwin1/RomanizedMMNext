import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { songRequestNotificationRepository } from "@/modules/requests";
import { songService } from "@/modules/songs";
import { NOTIFICATION_LEASE_MS, SongRequestNotificationProcessor, type NotificationOutcome } from "@/modules/requests/application/song-request-notification.processor";
import { ResendEmailTransport } from "@/integrations/notifications/resend-email.adapter";
import type { AdminDeliveryControl, NotificationAdminSource, ManualDeliveryResult } from "@/modules/requests/application/song-request-notification-admin";
import { SongRequestIdSchema } from "@/modules/requests/application/song-request.validation";
import { EmailSendError } from "@/shared/email";

type Environment = Readonly<Record<string, string | undefined>>;
interface EnabledConfig {
  apiKey: string;
  fromEmail: string;
}

export function readSongRequestDeliveryConfig(env: Environment): EnabledConfig | null {
  if (env.SONG_REQUEST_EMAIL_ENABLED !== "true") return null;
  const apiKey = env.RESEND_API_KEY?.trim();
  const fromEmail = env.RESEND_FROM_EMAIL?.trim();
  const address = z.string().email().safeParse(fromEmail);
  const domain = fromEmail?.split("@").pop()?.toLowerCase() ?? "";
  if (!apiKey || /[\s\u0000-\u001f\u007f]/.test(apiKey) || !address.success || !(domain === "romanizedmm.com" || domain.endsWith(".romanizedmm.com")) || !env.MONGODB_URI?.trim()) {
    throw new EmailSendError("configuration");
  }
  return { apiKey, fromEmail: address.data };
}

function createProcessor(config: EnabledConfig): SongRequestNotificationProcessor {
  const transport = new ResendEmailTransport(config);
  // Bind retry fingerprints to the precise sender/provider credentials; a key
  // rotation is treated as a payload change within a delivery generation.
  const providerIdentity = createHash("sha256").update(JSON.stringify(["resend", config.apiKey, config.fromEmail])).digest("hex");
  return new SongRequestNotificationProcessor({
    store: songRequestNotificationRepository,
    getPublishedSong: mmid => songService.getSongPage(mmid),
    transport,
    providerIdentity,
  });
}

/** Publication calls this for one newly fulfilled request. No queue sweep or scheduler. */
export async function runSongRequestNotificationForRequest(
  id: string, env: Environment = process.env,
  run: (config: EnabledConfig, id: string) => Promise<NotificationOutcome | "not_eligible"> =
    (config, requestId) => createProcessor(config).runRequest(requestId),
): Promise<{ enabled: false } | { enabled: true; result: NotificationOutcome | "not_eligible" }> {
  const config = readSongRequestDeliveryConfig(env);
  if (!config) return { enabled: false };
  return { enabled: true, result: await run(config, SongRequestIdSchema.parse(id)) };
}

export function notificationDeliveryUnavailable(_queuedAt: Date, env: Environment = process.env): string | undefined {
  try {
    const config = readSongRequestDeliveryConfig(env);
    if (!config) return "Email delivery is disabled.";
  } catch {
    return "Email delivery configuration is incomplete. Check the server environment.";
  }
}

export function manualDeliveryResult(outcome: NotificationOutcome): ManualDeliveryResult {
  switch (outcome) {
    case "sent": return { ok: true, message: "Email sent — accepted by the provider." };
    case "failed": return { ok: false, message: "Email failed. Check the recorded failure and retry when ready." };
    case "uncertain": return { ok: false, message: "Email acceptance could not be confirmed. Resending is blocked." };
    case "skipped": return { ok: false, message: "Email skipped: the recipient or published song is unavailable." };
    case "retry_wait": return { ok: false, message: "Email was not sent. Check the retry delay." };
    case "lost_claim": return { ok: false, message: "The notification changed. Reload to check its current status." };
  }
}

async function deliverManual(source: NotificationAdminSource, adminId: string): Promise<ManualDeliveryResult> {
  const config = readSongRequestDeliveryConfig(process.env);
  if (!config) return { ok: false, message: "Email delivery is disabled." };
  const now = new Date();
  // Check the provider cooldown before claiming; a paused retry should not
  // consume a new generation or change any notification state.
  if (await songRequestNotificationRepository.getProviderPauseUntil(now)) {
    return { ok: false, message: "The provider cooldown has not expired. Try again later." };
  }
  const claim = await songRequestNotificationRepository.claimManual(
    source, now, randomUUID(), new Date(now.getTime() + NOTIFICATION_LEASE_MS), adminId,
  );
  if (!claim) return { ok: false, message: "The notification changed or is not eligible. Reload and check its status." };
  return manualDeliveryResult(await createProcessor(config).runClaim(claim));
}

export const notificationDeliveryControl: AdminDeliveryControl = {
  availability: notificationDeliveryUnavailable,
  deliver: deliverManual,
};
