import { SongRequestIdSchema } from "@/modules/requests/application/song-request.validation";

export interface NotificationRetryState { ok: boolean; message: string }

export function createNotificationRetryHandler(deps: {
  authorize: () => Promise<{ userId: string }>;
  retry: (id: string, adminId: string) => Promise<NotificationRetryState>;
  refresh: (id: string) => void;
}) {
  return async (id: string, _prev: NotificationRetryState, form: FormData): Promise<NotificationRetryState> => {
    const principal = await deps.authorize();
    if (!SongRequestIdSchema.safeParse(id).success || form.get("confirm") !== "retry") {
      return { ok: false, message: "Confirm the retry to continue." };
    }
    try {
      const result = await deps.retry(id, principal.userId);
      if (result.ok) deps.refresh(id);
      return result;
    } catch {
      // Never expose provider data, recipient or raw exception text.
      return { ok: false, message: "Unable to queue the retry. Reload and check the status before retrying." };
    }
  };
}
