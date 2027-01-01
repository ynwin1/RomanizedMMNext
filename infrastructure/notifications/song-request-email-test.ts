import { randomUUID } from "node:crypto";
import { EmailSendError, type EmailSendReceipt } from "@/shared/email";
import { SongRequestNotificationEmailSchema } from "@/modules/requests/application/song-request.validation";
import { renderSongRequestTestEmail } from "@/modules/requests/application/song-request-notification-email";
import { ResendEmailTransport } from "@/integrations/notifications/resend-email.adapter";

/**
 * Deliberately isolated manual test path. No request/song repository, public API,
 * scheduler or production send is wired here. The recipient comes only from
 * server-side test configuration, never user request data or command arguments.
 */
export async function sendSongRequestTestEmail(
  confirmation: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
  fetcher: typeof fetch = fetch,
): Promise<EmailSendReceipt> {
  if (confirmation !== "SEND_TEST_EMAIL") throw new EmailSendError("invalid_input");
  const recipient = SongRequestNotificationEmailSchema.safeParse(env.SONG_REQUEST_EMAIL_TEST_TO?.trim());
  if (!recipient.success) throw new EmailSendError("configuration");
  const sender = new ResendEmailTransport({
    apiKey: env.RESEND_API_KEY?.trim() ?? "",
    fromEmail: env.RESEND_FROM_EMAIL?.trim() || "onboarding@resend.dev",
  }, fetcher);
  return sender.send({
    ...renderSongRequestTestEmail(),
    to: recipient.data,
    // One new identity per explicitly initiated test; never use a requester/job ID.
    idempotencyKey: "song-request-test/" + randomUUID(),
  });
}
