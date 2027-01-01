"use server";

import { requireAdmin } from "@/infrastructure/auth";
import { revalidatePath } from "next/cache";
import { notificationService } from "./notification.data";
import { createNotificationRetryHandler, type NotificationRetryState } from "./notification-action-handler";

const retry = createNotificationRetryHandler({
  authorize: requireAdmin,
  retry: (id, adminId) => notificationService.retry(id, adminId),
  refresh(id) {
    revalidatePath("/admin/requests/" + id);
    revalidatePath("/admin/requests/notifications");
  },
});

export async function retryNotificationAction(id: string, previous: NotificationRetryState, form: FormData) {
  return retry(id, previous, form);
}
