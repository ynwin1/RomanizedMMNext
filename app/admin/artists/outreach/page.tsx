import Link from "next/link";
import { requireAdmin } from "@/infrastructure/auth";
import { listDueArtistInvitations } from "@/modules/artists";
export default async function DueOutreachPage() {
  await requireAdmin();
  const invites = await listDueArtistInvitations();
  return <section className="space-y-5">
    <Link href="/admin/artists" className="underline text-sm">Back to artists</Link>
    <h1 className="text-3xl font-bold">Artist outreach follow-ups</h1>
    <p className="text-zinc-400 text-sm">Up to 50 open invitations with a recorded sending date and a due follow-up. No messages are sent automatically.</p>
    {invites.length ? <ul className="divide-y divide-zinc-800 rounded border border-zinc-800">{invites.map(invite =>
      <li key={invite.id} className="p-4"><Link className="font-semibold underline" href={`/admin/artists/${invite.artistSlug}/outreach`}>{invite.artistName}</Link>
        <p className="text-sm text-zinc-400">Follow-up due {invite.followUpDueAt?.toISOString().slice(0,10)} · Expires {invite.expiresAt.toISOString().slice(0,10)}</p></li>)}</ul> : <p>No follow-ups due.</p>}
  </section>;
}
