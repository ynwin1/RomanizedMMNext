import { SongRequestService } from "./application/song-request.service";
import { MongoSongRequestNotificationRepository } from "./infrastructure/song-request-notification.repository";
import { logger } from "@/infrastructure/logging/logger";
import { MongoSongRequestRepository } from "./infrastructure/song-request.repository";

const songRequestRepository = new MongoSongRequestRepository();

export const songRequestService = new SongRequestService(songRequestRepository, async requestId => {
  try {
    // Lazy composition avoids a circular initialization with the delivery repository.
    const { runSongRequestNotificationForRequest } = await import("@/infrastructure/notifications/song-request-notification-job");
    await runSongRequestNotificationForRequest(requestId);
  } catch {
    logger.warn("Song request email attempt interrupted or misconfigured; check admin notification history.");
  }
});
export const songRequestNotificationRepository = new MongoSongRequestNotificationRepository();

export * from "./domain/song-request.types";
export * from "./application/song-request.dto";
export * from "./application/song-request.validation";
export * from "./application/song-request-write.error";

export { SongRequestNotificationAdminService, AdminNotificationQuerySchema } from "./application/song-request-notification-admin";
