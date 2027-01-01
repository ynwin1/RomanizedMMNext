import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/infrastructure/auth";
import { artistService, artistResearchService, ArtistSlugSchema } from "@/modules/artists";
import { NotFoundError } from "@/shared/errors/not-found.error";
import ResearchForms from "./research-forms";

export default async function ArtistResearchPage({ params }: { params: Promise<{ slug: string }> }) {
  await requireAdmin();
  const { slug } = await params;
  const parsed = ArtistSlugSchema.safeParse(slug);
  if (!parsed.success) notFound();
  const artist = await artistService.getArtistForEdit(parsed.data).catch(error => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  if (artist.mergedInto) return <p>Archived profile. <Link className="underline" href={`/admin/artists/${artist.mergedInto.slug}/research`}>Research canonical artist</Link></p>;
  const candidates = await artistResearchService.listForArtist(slug);
  const missing = [
    !artist.nameMy && "Burmese name", !artist.type && "Type", !artist.imageLink && "Photo",
    !artist.musicGenre.length && "Genres", !artist.biography && !artist.biographyMy && "Biography",
    !Object.values(artist.socials ?? {}).some(Boolean) && "Social links",
    !artist.origin?.length && "Origins",
  ].filter(Boolean);
  return <section className="space-y-6">
    <div className="flex gap-4"><Link className="underline text-sm" href={`/admin/artists/${slug}/edit`}>Back to artist</Link><Link className="underline text-sm" href={`/admin/artists/${slug}/outreach`}>Artist outreach</Link></div>
    <div><h1 className="text-3xl font-bold">Research {artist.name}</h1>
      {!!missing.length && <p className="mt-2 text-sm text-zinc-400">Missing: {missing.join(" · ")}</p>}</div>
    <ResearchForms slug={slug} spotify={artist.socials?.spotify} />
    <section className="rounded-xl border border-zinc-800 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-semibold">Recent captured fields</h2><Link className="underline text-sm" href={`/admin/artists/research?slug=${encodeURIComponent(slug)}`}>Review queue</Link></div>
      {candidates.length ? <ul className="mt-3 divide-y divide-zinc-800">{candidates.map(candidate =>
        <li key={candidate.id} className="py-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><Link href={`/admin/artists/research/${candidate.id}`} className="font-medium underline">{candidate.field}</Link><span className="text-zinc-400">{candidate.source.kind} · {candidate.status}</span></div>
          <p className="mt-1 break-words text-zinc-300">{JSON.stringify(candidate.value).slice(0, 200)}</p></li>)}</ul>
      : <p className="mt-2 text-sm text-zinc-400">No research captured for this artist yet.</p>}
    </section>
  </section>;
}
