import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/infrastructure/auth";
import { artistService, ArtistResearchIdSchema, getResearchCandidate, currentResearchField } from "@/modules/artists";
import { NotFoundError } from "@/shared/errors/not-found.error";
import ReviewForm from "./review-form";

function DisplayValue({ value }: { value: unknown }) {
  return <pre className="mt-2 whitespace-pre-wrap break-words font-sans text-sm">{value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length) ? "Not recorded" : typeof value === "string" ? value : JSON.stringify(value, null, 2)}</pre>;
}

export default async function ResearchReviewPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const parsed = ArtistResearchIdSchema.safeParse((await params).id);
  if (!parsed.success) notFound();
  const candidate = await getResearchCandidate(parsed.data);
  if (!candidate) notFound();
  const artist = await artistService.getArtistForEdit(candidate.artistSlug).catch(error => {
    if (error instanceof NotFoundError) return null;
    throw error;
  });
  const active = artist && !artist.mergedInto && artist.id === candidate.artistId ? artist : null;
  return <section className="space-y-5">
    <Link className="underline text-sm" href="/admin/artists/research">Back to research queue</Link>
    <div><h1 className="text-3xl font-bold">{candidate.artistName} · {candidate.field}</h1>
      <p className="text-sm text-zinc-400 capitalize">{candidate.status} · captured {candidate.createdAt.toISOString().slice(0,10)} by {candidate.createdBy}</p></div>
    {active && candidate.baseRevision !== active.revision && <p className="text-sm text-zinc-300">The artist has changed since capture. Compare against the current value below.</p>}
    {!active && <p className="text-sm text-zinc-300">Artist is missing or archived. You can reject but not publish this suggestion.</p>}
    <div className="grid gap-4 md:grid-cols-2">
      <div className="min-w-0 rounded border border-zinc-800 p-4"><h2 className="font-semibold">{candidate.status === "accepted" ? "Previous value when accepted" : "Current profile value"}</h2><DisplayValue value={candidate.status === "accepted" ? candidate.previousValue : active ? currentResearchField(active,candidate.field) : null} /></div>
      <div className="min-w-0 rounded border border-zinc-800 p-4"><h2 className="font-semibold">Proposed value</h2><DisplayValue value={candidate.value} /></div>
    </div>
    <div className="space-y-2 rounded border border-zinc-800 p-4"><h2 className="font-semibold">Source evidence (private)</h2>
      <p>{candidate.source.kind}</p>
      {candidate.source.url && /^https?:\/\//i.test(candidate.source.url) && <a className="break-all underline" href={candidate.source.url} target="_blank" rel="noreferrer noopener">{candidate.source.url}</a>}
      {candidate.source.notes && <p className="whitespace-pre-wrap break-words text-sm">{candidate.source.notes}</p>}
      {candidate.source.submissionId && <p className="text-xs text-zinc-400">Submission: {candidate.source.submissionId}</p>}
    </div>
    {candidate.status === "pending" ? <ReviewForm id={candidate.id} revision={active?.revision} /> :
      <div className="rounded border border-zinc-800 p-4 text-sm">Reviewed by {candidate.reviewedBy} {candidate.reviewedAt?.toISOString().slice(0,10)}{candidate.reviewNote && <p className="mt-2 whitespace-pre-wrap">{candidate.reviewNote}</p>}</div>}
  </section>;
}
