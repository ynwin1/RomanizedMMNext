import { requireAdmin } from "@/infrastructure/auth";
import { SongRequestNotificationAdminService, songRequestNotificationRepository } from "@/modules/requests";
import type { AdminNotificationQuery } from "@/modules/requests/application/song-request-notification-admin";
import { notificationDeliveryControl } from "@/infrastructure/notifications/song-request-notification-job";
import { songService } from "@/modules/songs";

export const notificationService = new SongRequestNotificationAdminService(songRequestNotificationRepository, mmid => songService.getSongPage(mmid), () => new Date(), notificationDeliveryControl);

export const notificationAdmin = {
  async list(query: AdminNotificationQuery) {
    await requireAdmin();
    return notificationService.list(query);
  },
  async detail(id: string) {
    await requireAdmin();
    return notificationService.detail(id);
  },
};
