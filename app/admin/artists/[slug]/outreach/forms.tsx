"use client";
import { useActionState, useState } from "react";
import { createInvitationAction, updateInvitationAction } from "./actions";

export function CreateInvitation({ slug, name }: { slug: string; name: string }) {
  const [state, action, pending] = useActionState(createInvitationAction.bind(null,slug), {});
  const [copied, setCopied] = useState(false);
  const message = state.link ? "Hi " + name + "! I'm updating the artist profiles on RomanizedMM, a Myanmar music discovery site. If you're happy to share a few details about your music, you can fill in this short form whenever you have time. We review the information before publishing it. Thank you!\n\n" + state.link : "";
  return <div className="space-y-3 rounded border border-zinc-800 p-4">
    <form action={action} className="space-y-3">
      <h2 className="font-semibold">Create a private invitation</h2>
      <p className="text-sm text-zinc-400">One submission, valid for 30 days. Share it directly with the artist or their manager. No email or DM is sent automatically.</p>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirmed" required />I will share the link privately with an authorized recipient.</label>
      <button disabled={pending} className="rounded bg-indigo-600 px-4 py-2 disabled:opacity-50">Generate link</button>
    </form>
    {state.message && <p role="status" className="text-sm">{state.message}</p>}
    {state.link && <><label className="block text-sm">Invitation link<input readOnly value={state.link} className="mt-1 w-full rounded border border-zinc-700 bg-transparent p-2" /></label>
      <label className="block text-sm">Suggested message<textarea readOnly value={message} rows={5} className="mt-1 w-full rounded border border-zinc-700 bg-transparent p-2" /></label>
      <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(message); setCopied(true); } catch { setCopied(false); } }} className="rounded border border-zinc-700 px-4 py-2">{copied ? "Copied message" : "Copy message"}</button></>}
  </div>;
}

export function InvitationTracking({ slug, id, sent }: { slug: string; id: string; sent: boolean }) {
  const [state, action, pending] = useActionState(updateInvitationAction.bind(null,slug), {});
  return <form action={action} className="mt-3 flex flex-wrap items-center gap-2 text-sm">
    <input type="hidden" name="id" value={id} />
    <button name="action" value={sent ? "followed-up" : "sent"} disabled={pending} className="rounded border border-zinc-700 px-3 py-1">{sent ? "Record follow-up" : "Mark sent"}</button>
    <button name="action" value="revoke" disabled={pending} className="rounded border border-zinc-700 px-3 py-1">Revoke</button>
    {state.message && <span role="status">{state.message}</span>}
  </form>;
}
