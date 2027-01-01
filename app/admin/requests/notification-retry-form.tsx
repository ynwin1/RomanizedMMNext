"use client";

import { useActionState } from "react";
import { retryNotificationAction } from "./notification-actions";

export default function NotificationRetryForm({ id, version, initial = false }: { id: string; version: string; initial?: boolean }) {
  const [state, action, pending] = useActionState(retryNotificationAction.bind(null, id, version), { ok: false, message: "" });
  return <form action={action} className="space-y-2">
    <button name="confirm" value="retry" disabled={pending || state.ok} className="rounded bg-indigo-600 px-3 py-2 text-sm font-medium disabled:opacity-50">
      {pending ? "Sending…" : initial ? "Send email" : "Retry email"}
    </button>
    {state.message && <p role="status" className="text-sm text-zinc-300">{state.message}</p>}
  </form>;
}
