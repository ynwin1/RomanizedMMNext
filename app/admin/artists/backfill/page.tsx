import Link from "next/link";
import { requireAdmin } from "@/infrastructure/auth";
import { logger } from "@/infrastructure/logging/logger";
import { listArtistsForHealth } from "@/modules/artists";
import { listSongsForArtistHealth } from "@/modules/songs";
import { loadArtistBackfill } from "@/modules/admin/application/artist-backfill";
import BackfillForm from "./backfill-form";

const pageSize = 50;

export default async function ArtistBackfillPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const principal = await requireAdmin();
  let plan: Awaited<ReturnType<typeof loadArtistBackfill>>;
  try {
    plan = await loadArtistBackfill({ authorize: async () => principal, listArtists: listArtistsForHealth, listSongs: listSongsForArtistHealth });
  } catch (error) {
    logger.error("Artist backfill preview failed", error);
    return <section className="space-y-4"><h1 className="text-3xl font-bold">Artist backfill</h1>
      <p role="alert" className="text-amber-300">Could not complete the full catalogue preview. No candidates or writes were produced.</p>
      <Link href="/admin/artists/health" className="underline">Back to artist health</Link></section>;
  }
  const { page: param } = await searchParams;
  const requested = typeof param === "string" && /^\d+$/.test(param) ? Number(param) : 1;
  const pages = Math.max(1, Math.ceil(plan.candidates.length / pageSize));
  const page = Math.min(pages, Math.max(1, Number.isSafeInteger(requested) ? requested : 1));
  const rows = plan.candidates.slice((page - 1) * pageSize, page * pageSize);
  const eligible = plan.candidates.filter(row => !row.reason).length;
  return <section className="space-y-5">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div><h1 className="text-3xl font-bold">Artist backfill</h1><p className="mt-2 max-w-3xl text-sm text-zinc-400">Preview credited names with no matching profile. Select only those you can confirm. This creates basic profiles; existing songs and artists are not edited.</p></div>
      <Link href="/admin/artists/health" className="rounded border border-zinc-700 px-4 py-2">Artist health</Link>
    </div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {[
        ["Unmatched names", plan.candidates.length], ["Eligible for review", eligible],
        ["Needs individual profile review", plan.candidates.length - eligible], ["Existing-profile link candidates", plan.matchingProfileGroups],
      ].map(([label, count]) => <div key={label} className="rounded-xl border border-zinc-800 bg-zinc-900 p-4"><p className="text-sm text-zinc-400">{label}</p><p className="mt-2 text-2xl font-semibold">{count}</p></div>)}
    </div>
    <p className="text-sm text-zinc-400">{plan.manualCreditGroups} other credit-review groups require the identity/association repair workflow. See Artist health for matching and ambiguous credits. A suggested profile name or slug is not evidence of shared artist identity.</p>
    {rows.length ? <>
      <nav aria-label="Backfill pages" className="flex gap-4 text-sm text-zinc-400"><span>Page {page} of {pages}</span>
        {page > 1 && <Link className="underline" href={`?page=${page - 1}`}>Previous</Link>}
        {page < pages && <Link className="underline" href={`?page=${page + 1}`}>Next</Link>}</nav>
      <BackfillForm key={page} candidates={rows} />
    </> : <p className="rounded border border-zinc-800 p-4 text-sm">No unmatched names found. Existing-profile credits may still need linking.</p>}
  </section>;
}
