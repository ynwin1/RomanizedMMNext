import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/infrastructure/auth";
import { artistService, ArtistSlugSchema } from "@/modules/artists";
import { NotFoundError } from "@/shared/errors/not-found.error";
import ArtistForm from "../../artist-form";
import { AdminAuditMeta } from "../../../admin-audit-meta";

export default async function EditArtistPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  await requireAdmin();
  const { slug } = await params;
  const parsed = ArtistSlugSchema.safeParse(slug);
  if (!parsed.success) notFound();

  const artist = await artistService.getArtistForEdit(parsed.data).catch(error => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const { saved } = await searchParams;

  if (artist.mergedInto) return <section className="space-y-4">
    <h1 className="text-3xl font-bold">{artist.name}</h1>
    <p>This profile is archived and its public URL redirects to the canonical artist. The original metadata remains stored for audit.</p>
    <Link className="underline" href={"/admin/artists/" + encodeURIComponent(artist.mergedInto.slug) + "/edit"}>Edit canonical artist</Link>
    <AdminAuditMeta createdAt={artist.createdAt} updatedAt={artist.updatedAt} updatedBy={artist.updatedBy} />
  </section>;
  return <section>
    <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-3xl font-bold">Edit artist</h1><Link href={`/admin/artists/${artist.slug}/research`} className="rounded border border-zinc-700 px-4 py-2">Research artist</Link></div>
    {saved === "1" && <p role="status" className="mt-4 text-emerald-300">Artist saved successfully.</p>}
    <AdminAuditMeta createdAt={artist.createdAt} updatedAt={artist.updatedAt} updatedBy={artist.updatedBy} />
    <ArtistForm key={artist.slug + ":" + artist.revision} artist={artist} />
  </section>;
}
