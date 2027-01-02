"use client";

import {useActionState} from "react";
import {applyAssociationRepair} from "../associations/actions";

export default function FixLinksButton({keys, scope, artistId, label}: {
  keys: string[]; scope: "existing" | "suggested"; artistId?: string; label: string;
}) {
  const [state, action, pending] = useActionState(applyAssociationRepair, null);
  return <form action={action} className="space-y-2">
    <input type="hidden" name="confirmed" value="on" />
    <input type="hidden" name="scope" value={scope} />
    {artistId && <input type="hidden" name="artistId" value={artistId} />}
    {keys.map(key => <input key={key} type="hidden" name="song" value={key} />)}
    <button type="submit" disabled={pending || !keys.length} className="rounded bg-indigo-600 px-4 py-2 text-sm font-medium disabled:opacity-50">
      {pending ? "Saving…" : label}
    </button>
    {state && <p role="status" className="text-sm text-zinc-300">{state.message}</p>}
  </form>;
}
