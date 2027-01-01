import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/infrastructure/auth";
import { artistService, ArtistSlugSchema, listArtistInvitations, inviteIsOpen } from "@/modules/artists";
import { NotFoundError } from "@/shared/errors/not-found.error";
import { CreateInvitation, InvitationTracking } from "./forms";

const date = (value?: Date) => value?.toISOString().slice(0,10);
export default async function OutreachPage({ params }: { params: Promise<{ slug: string }> }) {
  await requireAdmin();
  const parsed = ArtistSlugSchema.safeParse((await params).slug);
  if (!parsed.success) notFound();
  const artist = await artistService.getArtistForEdit(parsed.data).catch(error => { if (error instanceof NotFoundError) notFound(); throw error; });
  const invites = await listArtistInvitations(parsed.data);
  const now = new Date();
  return <section className="space-y-5">
    <Link href={`/admin/artists/${artist.slug}/edit`} className="underline text-sm">Back to artist</Link>
    <h1 className="text-3xl font-bold">Outreach · {artist.name}</h1>
    {!artist.mergedInto ? <CreateInvitation slug={artist.slug} name={artist.name} /> : <p>Archived artist. New invitations cannot be created.</p>}
    <div className="flex flex-wrap gap-4"><Link className="underline" href="/admin/artists/outreach">Due follow-ups</Link><Link className="underline" href={`/admin/artists/research?slug=${artist.slug}`}>Research queue</Link></div>
    <h2 className="text-xl font-semibold">Recent invitations</h2>
    {invites.length ? <ul className="divide-y divide-zinc-800 rounded border border-zinc-800">{invites.map(invite =>
      <li key={invite.id} className="p-4"><p className="font-medium capitalize">{invite.status === "open" && !inviteIsOpen(invite,now) ? "Expired" : invite.status} · Created {date(invite.createdAt)}</p>
        <p className="mt-1 text-sm text-zinc-400">Expires {date(invite.expiresAt)}{invite.sentAt ? " · Sent " + date(invite.sentAt) : " · Not marked sent"}{invite.followUpAt ? " · Followed up " + date(invite.followUpAt) : ""}{invite.followUpDueAt ? " · Follow-up due " + date(invite.followUpDueAt) : ""}{invite.submittedAt ? " · Responded " + date(invite.submittedAt) : ""}</p>
        {inviteIsOpen(invite,now) && <InvitationTracking slug={artist.slug} id={invite.id} sent={!!invite.sentAt} />}</li>)}</ul> : <p className="text-zinc-400">No invitations yet.</p>}
  </section>;
}
