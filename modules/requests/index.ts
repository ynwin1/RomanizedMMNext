import { SongRequestService } from "./application/song-request.service";
import { MongoSongRequestNotificationRepository } from "./infrastructure/song-request-notification.repository";
import { MongoSongRequestRepository } from "./infrastructure/song-request.repository";

const songRequestRepository = new MongoSongRequestRepository();

export const songRequestService = new SongRequestService(songRequestRepository);
export const songRequestNotificationRepository = new MongoSongRequestNotificationRepository();

export * from "./domain/song-request.types";
export * from "./application/song-request.dto";
export * from "./application/song-request.validation";
export * from "./application/song-request-write.error";

export { SongRequestNotificationAdminService, AdminNotificationQuerySchema } from "./application/song-request-notification-admin";
