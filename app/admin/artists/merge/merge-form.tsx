"use client";

import { useActionState, useState } from "react";
import { applyArtistMergeAction } from "./actions";

export default function MergeForm({ source, target, fingerprint }: { source: string; target: string; fingerprint: string }) {
  const [state, action, pending] = useActionState(applyArtistMergeAction, null);
  const [confirmed, setConfirmed] = useState(false);
  return <form action={action} className="space-y-4 rounded border border-amber-800 p-4">
    <input type="hidden" name="source" value={source} />
    <input type="hidden" name="target" value={target} />
    <input type="hidden" name="fingerprint" value={fingerprint} />
    {state && <p role="status" className="text-sm">{state.message}</p>}
    <label className="flex items-start gap-3 text-sm">
      <input type="checkbox" name="confirmed" className="mt-1" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={pending || state?.merged} />
      I have independently confirmed that these two profiles represent the same artist. Archive the source and redirect its public URL. The target facts will not be overwritten.
    </label>
    <button disabled={!confirmed || pending || state?.merged} className="rounded bg-indigo-600 px-4 py-2 disabled:opacity-50">
      {pending ? "Applying merge…" : "Archive duplicate and update links"}
    </button>
  </form>;
}
