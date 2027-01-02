import Link from "next/link";
import {requireAdmin} from "@/infrastructure/auth";
import {logger} from "@/infrastructure/logging/logger";
import {listArtistsForHealth} from "@/modules/artists";
import {listSongsForArtistHealth} from "@/modules/songs";
import {buildArtistHealth, loadArtistHealthSnapshot} from "@/modules/admin/application/artist-health";
import {buildArtistAssociationPlan, type ArtistAssociationCandidate} from "@/modules/admin/application/artist-association";
import {ARTIST_ASSOCIATION_BATCH_LIMIT as batchSize} from "@/modules/admin/application/artist-association.constants";
import FixLinksButton from "./fix-links-button";

const reviewPageSize = 20;

function groupArtists(rows: ArtistAssociationCandidate[], scope: "existing" | "suggested") {
  const groups = new Map<string, {id: string; name: string; songs: ArtistAssociationCandidate[]}>();
  for (const row of rows) for (const artist of row.artists) {
    if (artist.match !== scope) continue;
    const group = groups.get(artist.id) ?? {id: artist.id, name: artist.name, songs: []};
    group.songs.push(row);
    groups.set(artist.id, group);
  }
  return [...groups.values()].sort((a, b) => b.songs.length - a.songs.length || a.name.localeCompare(b.name));
}

function ArtistGroups({groups, scope}: {groups: ReturnType<typeof groupArtists>; scope: "existing" | "suggested"}) {
  return <div className="divide-y divide-zinc-800 rounded-lg border border-zinc-800">
    {groups.map(group => <details key={group.id} className="p-3">
      <summary className="cursor-pointer text-sm font-medium">{group.name} <span className="ml-2 font-normal text-zinc-400">{group.songs.length} {group.songs.length === 1 ? "song" : "songs"}</span></summary>
      <div className="mt-3 space-y-3 pl-4">
        <ul className="space-y-1 text-sm">{group.songs.slice(0, batchSize).map(song => <li key={song.key}>
          <Link href={`/admin/songs/${song.mmid}/edit`} className="underline decoration-zinc-500">{song.title}</Link>
        </li>)}</ul>
        {group.songs.length > batchSize && <p className="text-xs text-zinc-400">The first {batchSize} songs will be updated.</p>}
        <FixLinksButton keys={group.songs.slice(0, batchSize).map(song => song.key)} artistId={group.id} scope={scope}
          label={scope === "existing" ? "Fix links" : "Confirm & link songs"} />
      </div>
    </details>)}
  </div>;
}

export default async function ArtistHealthPage({searchParams}: {searchParams: Promise<Record<string, string | string[] | undefined>>}) {
  const principal = await requireAdmin();
  let plan: ReturnType<typeof buildArtistAssociationPlan>;
  let report: ReturnType<typeof buildArtistHealth>;
  try {
    const snapshot = await loadArtistHealthSnapshot({authorize: async () => principal, listArtists: listArtistsForHealth, listSongs: listSongsForArtistHealth});
    plan = buildArtistAssociationPlan(snapshot.artists, snapshot.songs);
    report = buildArtistHealth(snapshot.artists, snapshot.songs);
  } catch (error) {
    logger.error("Artist health scan failed", error);
    return <section className="space-y-4"><h1 className="text-3xl font-bold">Artist health</h1>
      <p role="alert">Could not load artist health. Reload to try again.</p>
      <Link href="/admin/artists" className="underline">Back to artists</Link>
    </section>;
  }
  const existing = plan.candidates.filter(row => row.artists.some(artist => artist.match === "existing"));
  const existingGroups = groupArtists(existing, "existing");
  const suggestedGroups = groupArtists(plan.candidates, "suggested");
  const rawPage = (await searchParams).review;
  const requested = typeof rawPage === "string" && /^\d+$/.test(rawPage) ? Number(rawPage) : 1;
  const pages = Math.max(1, Math.ceil(plan.manual.length / reviewPageSize));
  const page = Math.min(pages, Math.max(1, Number.isSafeInteger(requested) ? requested : 1));
  const manual = plan.manual.slice((page - 1) * reviewPageSize, page * reviewPageSize);

  return <section className="max-w-4xl space-y-8">
    <header className="space-y-3">
      <Link href="/admin/artists" className="text-sm text-zinc-400 underline">Back to artists</Link>
      <h1 className="text-3xl font-bold">Artist health</h1>
      <div className="flex flex-wrap gap-2 text-sm">
        <Link className="rounded border border-zinc-700 px-3 py-2" href="/admin/artists/backfill">Missing artists{report.counts.missingProfileNames ? ` (${report.counts.missingProfileNames})` : ""}</Link>
        {report.duplicates.length > 0 && <Link className="rounded border border-zinc-700 px-3 py-2" href="/admin/artists/merge">Possible duplicates ({report.duplicates.length})</Link>}
      </div>
    </header>

    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-xl font-semibold">Fix existing artist links</h2>
          <p className="mt-1 text-sm text-zinc-400">{existing.length ? `${existing.length} songs have verified artist links that can be fixed.` : "No existing artist links to fix."}</p></div>
        {existing.length > 0 && <FixLinksButton keys={existing.slice(0, batchSize).map(song => song.key)} scope="existing"
          label={`Fix ${Math.min(existing.length, batchSize)} songs`} />}
      </div>
      {existingGroups.length > 0 && <details className="space-y-3">
        <summary className="cursor-pointer text-sm text-zinc-400">View artists and affected songs ({existingGroups.length})</summary>
        <ArtistGroups groups={existingGroups} scope="existing" />
      </details>}
    </section>

    {suggestedGroups.length > 0 && <details className="space-y-3 border-t border-zinc-800 pt-6">
      <summary className="cursor-pointer text-lg font-semibold">Suggested artist links ({suggestedGroups.length} artists)</summary>
      <p className="text-sm text-zinc-400">These songs match an existing artist by name. Check the songs before linking.</p>
      <ArtistGroups groups={suggestedGroups} scope="suggested" />
    </details>}

    {plan.manual.length > 0 && <details className="space-y-3 border-t border-zinc-800 pt-6" open={rawPage !== undefined ? true : undefined}>
      <summary className="cursor-pointer text-lg font-semibold">{plan.manual.length} songs need your review</summary>
      <p className="text-sm text-zinc-400">Open a song to correct the artist listed below, or use Missing artists if a profile does not exist.</p>
      <div className="divide-y divide-zinc-800 rounded-lg border border-zinc-800">
        {manual.map((song, index) => <div key={`${song.mmid}-${index}`} className="flex flex-wrap items-start justify-between gap-3 p-3">
          <div className="min-w-0 space-y-1"><p className="text-sm font-medium">{song.title}</p>
            <ul className="text-sm text-zinc-400">{song.issues.map(issue => <li key={issue}>{issue}</li>)}</ul></div>
          {song.mmid !== null && <Link href={`/admin/songs/${song.mmid}/edit`} className="text-sm underline">Edit song</Link>}
        </div>)}
      </div>
      {pages > 1 && <nav aria-label="Songs needing review" className="flex items-center gap-4 text-sm text-zinc-400">
        {page > 1 && <Link href={`?review=${page - 1}`} className="underline">Previous</Link>}
        <span>Page {page} of {pages}</span>
        {page < pages && <Link href={`?review=${page + 1}`} className="underline">Next</Link>}
      </nav>}
    </details>}

    <Link href="/admin/artists/health/details" className="inline-block text-sm text-zinc-400 underline">Detailed audit</Link>
  </section>;
}
