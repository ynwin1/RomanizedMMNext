import Link from "next/link";
import { requireAdmin } from "@/infrastructure/auth";
import { logger } from "@/infrastructure/logging/logger";
import { listArtistsForHealth } from "@/modules/artists";
import { listSongsForArtistHealth } from "@/modules/songs";
import { loadArtistBackfill } from "@/modules/admin/application/artist-backfill";
import { ARTIST_BACKFILL_BATCH_LIMIT } from "@/modules/admin/application/artist-backfill.constants";
import BackfillForm from "./backfill-form";

const pageSize = ARTIST_BACKFILL_BATCH_LIMIT;

export default async function ArtistBackfillPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const principal = await requireAdmin();
  let plan: Awaited<ReturnType<typeof loadArtistBackfill>>;
  try {
    plan = await loadArtistBackfill({ authorize: async () => principal, listArtists: listArtistsForHealth, listSongs: listSongsForArtistHealth });
  } catch (error) {
    logger.error("Artist backfill preview failed", error);
    return <section className="space-y-4"><h1 className="text-3xl font-bold">Missing artists</h1>
      <p role="alert" className="text-amber-300">Could not load missing artists. No changes were made.</p>
      <Link href="/admin/artists" className="underline">Back to artists</Link></section>;
  }
  const eligible = plan.candidates.filter(row => !row.reason);
  const manual = plan.candidates.filter(row => row.reason);
  const { page: param } = await searchParams;
  const requested = typeof param === "string" && /^\d+$/.test(param) ? Number(param) : 1;
  const pages = Math.max(1, Math.ceil(eligible.length / pageSize));
  const page = Math.min(pages, Math.max(1, Number.isSafeInteger(requested) ? requested : 1));
  const rows = eligible.slice((page - 1) * pageSize, page * pageSize).map(({ key, name, songs }) => ({ key, name, songs }));
  return <section className="space-y-5">
    <Link href="/admin/artists" className="text-sm text-zinc-400 underline">Back to artists</Link>
    <div>
      <h1 className="text-3xl font-bold">Missing artists</h1>
      <p className="mt-2 text-sm text-zinc-400">Select the artists you recognize to create their profiles and link their credited songs.</p>
    </div>
    <p className="text-sm font-medium">{eligible.length} ready to create</p>
    <BackfillForm candidates={rows} />
    {pages > 1 && <nav aria-label="Missing artist pages" className="flex items-center gap-4 text-sm text-zinc-400">
      {page > 1 && <Link className="underline" href={`?page=${page - 1}`}>Previous</Link>}
      <span>Page {page} of {pages}</span>
      {page < pages && <Link className="underline" href={`?page=${page + 1}`}>Next</Link>}
    </nav>}
    {manual.length > 0 && <p className="text-sm text-zinc-400">{manual.length} missing artists need individual review. <Link href="/admin/artists/health" className="underline">Review in Artist health</Link>.</p>}
  </section>;
}
