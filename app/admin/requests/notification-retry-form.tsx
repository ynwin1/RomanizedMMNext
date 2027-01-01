"use client";

import { useActionState } from "react";
import { retryNotificationAction } from "./notification-actions";

export default function NotificationRetryForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(retryNotificationAction.bind(null, id), { ok: false, message: "" });
  return <form action={action} className="mt-4 space-y-3">
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" name="confirm" value="retry" required disabled={pending || state.ok} className="mt-1"/>
      <span>I confirm this failed notification may be queued again. The worker still checks the original recipient, payload, activation cutoff and retry window.</span>
    </label>
    <button disabled={pending || state.ok} className="rounded bg-indigo-600 px-4 py-2 font-medium disabled:opacity-50">
      {pending ? "Queueing…" : "Queue one manual retry"}
    </button>
    {state.message && <p role="status" className="text-sm text-zinc-300">{state.message}</p>}
  </form>;
}
