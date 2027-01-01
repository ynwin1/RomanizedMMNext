"use server";

import { requireAdmin } from "@/infrastructure/auth";
import { revalidatePath } from "next/cache";
import { notificationService } from "./notification.data";
import { createNotificationRetryHandler, type NotificationRetryState } from "./notification-action-handler";

const retry = createNotificationRetryHandler({
  authorize: requireAdmin,
  retry: (id, adminId, version) => notificationService.retry(id, adminId, version),
  refresh(id) {
    revalidatePath("/admin/requests/" + id);
    revalidatePath("/admin/requests/notifications");
  },
});

export async function retryNotificationAction(id: string, version: string, previous: NotificationRetryState, form: FormData) {
  return retry(id, version, previous, form);
}
