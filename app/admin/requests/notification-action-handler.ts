import { SongRequestIdSchema } from "@/modules/requests/application/song-request.validation";

export interface NotificationRetryState { ok: boolean; message: string }

export function createNotificationRetryHandler(deps: {
  authorize: () => Promise<{ userId: string }>;
  retry: (id: string, adminId: string, version: string) => Promise<NotificationRetryState>;
  refresh: (id: string) => void;
}) {
  return async (id: string, version: string, _prev: NotificationRetryState, form: FormData): Promise<NotificationRetryState> => {
    const principal = await deps.authorize();
    if (!SongRequestIdSchema.safeParse(id).success || form.get("confirm") !== "retry" || typeof version !== "string" || version.length > 150 || !version) {
      return { ok: false, message: "Confirm the retry to continue." };
    }
    try {
      const result = await deps.retry(id, principal.userId, version);
      // Failure can also persist a new outcome, so refresh either result.
      deps.refresh(id);
      return result;
    } catch {
      // Never expose provider data, recipient or raw exception text.
      return { ok: false, message: "Unable to confirm the retry result. Reload and check the status before retrying." };
    }
  };
}
