"use client";
import { useActionState } from "react";
import { reviewResearchAction } from "./actions";

export default function ReviewForm({ id, revision }: { id: string; revision?: number }) {
  const [state, action, pending] = useActionState(reviewResearchAction.bind(null, id, revision), {});
  return <form action={action} className="space-y-4 rounded border border-zinc-800 p-4">
    <label className="block text-sm">Private review note<textarea name="note" maxLength={2000} rows={3} className="mt-1 block w-full rounded border border-zinc-700 bg-transparent p-2" /></label>
    <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirmed" required />I reviewed the source, current profile value and proposed value. Acceptance replaces only this field.</label>
    <div className="flex flex-wrap gap-3">
      {revision !== undefined && <button disabled={pending || state.ok} name="decision" value="accepted" className="rounded bg-indigo-600 px-4 py-2 disabled:opacity-50">Accept and publish field</button>}
      <button disabled={pending || state.ok} name="decision" value="rejected" className="rounded border border-zinc-700 px-4 py-2 disabled:opacity-50">Reject suggestion</button>
    </div>
    {state.message && <p role="status">{state.message}</p>}
  </form>;
}
