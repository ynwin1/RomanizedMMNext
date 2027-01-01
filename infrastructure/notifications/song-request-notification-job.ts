import { createHash } from "node:crypto";
import { z } from "zod";
import { songRequestNotificationRepository } from "@/modules/requests";
import { songService } from "@/modules/songs";
import { SongRequestNotificationProcessor, type NotificationBatchResult } from "@/modules/requests/application/song-request-notification.processor";
import { ResendEmailTransport } from "@/integrations/notifications/resend-email.adapter";
import { EmailSendError } from "@/shared/email";

type Environment = Readonly<Record<string, string | undefined>>;
interface EnabledConfig {
  apiKey: string;
  fromEmail: string;
  startAt: Date;
}

export function readSongRequestDeliveryConfig(env: Environment): EnabledConfig | null {
  if (env.SONG_REQUEST_EMAIL_ENABLED !== "true") return null;
  const apiKey = env.RESEND_API_KEY?.trim();
  const fromEmail = env.RESEND_FROM_EMAIL?.trim();
  const start = z.string().datetime().safeParse(env.SONG_REQUEST_EMAIL_START_AT);
  const address = z.string().email().safeParse(fromEmail);
  const domain = fromEmail?.split("@").pop()?.toLowerCase() ?? "";
  if (!apiKey || !address.success || !(domain === "romanizedmm.com" || domain.endsWith(".romanizedmm.com")) || !start.success || !env.MONGODB_URI?.trim()) {
    throw new EmailSendError("configuration");
  }
  const startAt = new Date(start.data);
  if (!Number.isFinite(startAt.getTime())) throw new EmailSendError("configuration");
  return { apiKey, fromEmail: address.data, startAt };
}

async function execute(config: EnabledConfig): Promise<NotificationBatchResult> {
  const transport = new ResendEmailTransport(config);
  // Bind retry fingerprints to the precise sender/provider credentials; a key
  // rotation is deliberately treated as a payload change, not a new send identity.
  const providerIdentity = createHash("sha256").update(JSON.stringify(["resend", config.apiKey, config.fromEmail])).digest("hex");
  return new SongRequestNotificationProcessor({
    store: songRequestNotificationRepository,
    getPublishedSong: mmid => songService.getSongPage(mmid),
    transport,
    providerIdentity,
  }).runBatch(config.startAt);
}

/** Fail closed before any DB or provider work, unless explicitly enabled and fully configured. */
export async function runSongRequestNotificationBatch(
  env: Environment = process.env,
  run: (config: EnabledConfig) => Promise<NotificationBatchResult> = execute,
): Promise<{ enabled: false } | { enabled: true; result: NotificationBatchResult }> {
  const config = readSongRequestDeliveryConfig(env);
  if (!config) return { enabled: false };
  return { enabled: true, result: await run(config) };
}
