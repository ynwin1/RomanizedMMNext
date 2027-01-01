import Link from "next/link";
import { requireAdmin } from "@/infrastructure/auth";
import { logger } from "@/infrastructure/logging/logger";
import { artistService, ArtistSlugSchema, listArtistsForHealth, hasArchivedArtistRedirects } from "@/modules/artists";
import { listSongsForArtistHealth } from "@/modules/songs";
import { loadArtistHealthSnapshot } from "@/modules/admin/application/artist-health";
import MergeForm from "./merge-form";
import { buildArtistMergePlan } from "@/modules/admin/application/artist-merge-plan";

function artistEdit(slug: string) { return `/admin/artists/${encodeURIComponent(slug)}/edit`; }

export default async function ArtistMergePage({ searchParams }: { searchParams: Promise<{ source?: string | string[]; target?: string | string[] }> }) {
  const principal = await requireAdmin();
  const params = await searchParams;
  const source = typeof params.source === "string" ? params.source.slice(0, 200) : "";
  const target = typeof params.target === "string" ? params.target.slice(0, 200) : "";
  let plan: ReturnType<typeof buildArtistMergePlan> | undefined, error: string | undefined;
  if (source || target) {
    if (!ArtistSlugSchema.safeParse(source).success || !ArtistSlugSchema.safeParse(target).success || source === target) {
      error = "Choose two distinct valid artist slugs.";
    } else {
      try {
        const [sourceArtist, targetArtist, snapshot] = await Promise.all([
          artistService.getArtistForEdit(source), artistService.getArtistForEdit(target),
          loadArtistHealthSnapshot({ authorize: async () => principal, listArtists: listArtistsForHealth, listSongs: listSongsForArtistHealth }),
        ]);
        plan = buildArtistMergePlan(sourceArtist, targetArtist, snapshot.songs, await hasArchivedArtistRedirects(sourceArtist.id));
      } catch (cause) {
        logger.error("Artist merge preview failed", cause);
        error = "Could not generate a complete preview. Make sure both artists exist and retry.";
      }
    }
  }
  return <section className="space-y-5">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div><h1 className="text-3xl font-bold">Artist merge preview</h1>
        <p className="mt-2 max-w-3xl text-sm text-zinc-400">Compare two profiles confirmed to represent the same performer. Preview first, then apply only after confirming the identities.</p></div>
      <Link href="/admin/artists/health" className="rounded border border-zinc-700 px-4 py-2">Artist health</Link>
    </div>
    <form method="get" className="grid gap-3 rounded-xl border border-zinc-800 p-4 sm:grid-cols-2">
      <label className="space-y-1 text-sm"><span className="block">Duplicate profile (source slug)</span><input name="source" required maxLength={200} defaultValue={source} className="w-full rounded border border-zinc-700 bg-zinc-900 p-3" /></label>
      <label className="space-y-1 text-sm"><span className="block">Keep this profile (target slug)</span><input name="target" required maxLength={200} defaultValue={target} className="w-full rounded border border-zinc-700 bg-zinc-900 p-3" /></label>
      <button type="submit" className="w-fit rounded bg-indigo-600 px-4 py-2">Preview merge</button>
      <Link href="/admin/artists" className="text-sm underline self-center">Find profile slugs</Link>
    </form>
    {error && <p role="alert" className="rounded border border-amber-800 bg-amber-950/30 p-4 text-sm">{error}</p>}
    {plan && <>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4"><p className="text-sm text-zinc-400">Duplicate source (retain archive)</p><Link href={artistEdit(plan.source.slug)} className="mt-2 block text-xl font-semibold underline">{plan.source.name}</Link><p className="text-sm text-zinc-400">{plan.source.slug}</p></div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4"><p className="text-sm text-zinc-400">Canonical target (keep)</p><Link href={artistEdit(plan.target.slug)} className="mt-2 block text-xl font-semibold underline">{plan.target.name}</Link><p className="text-sm text-zinc-400">{plan.target.slug}</p></div>
      </div>
      <p className="rounded border border-zinc-800 p-4 text-sm">The proposed merge would redirect the source slug to the target, retain the source record for audit, and combine relevant song references without overwriting target metadata. Name-only credits remain unresolved and require separate review. Only explicit source credits are transferred. Source-only reverse references and conflicting facts remain archived for review.</p>
      {plan.blockers.length > 0 && <div role="alert" className="rounded border border-red-800 bg-red-950/30 p-4"><h2 className="font-semibold">Blockers</h2><ul className="mt-2 list-disc pl-5 text-sm">{plan.blockers.map((warning, i) => <li key={i}>{warning}</li>)}</ul></div>}
      {plan.warnings.length > 0 && <div className="rounded border border-amber-800 p-4"><h2 className="font-semibold">Review before merging</h2><ul className="mt-2 list-disc pl-5 text-sm text-zinc-300">{plan.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul></div>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded border border-zinc-800 p-4"><h2 className="font-semibold">Combined known names ({plan.aliases.length})</h2><p className="mt-2 break-words text-sm text-zinc-400">{plan.aliases.join(", ") || "No additional names"}</p></div>
        <div className="rounded border border-zinc-800 p-4"><h2 className="font-semibold">Combined existing song references</h2><p className="mt-2 text-2xl font-semibold">{plan.targetSongs.length}</p></div>
      </div>
      {plan.metadata.length > 0 && <div className="rounded border border-zinc-800 p-4"><h2 className="font-semibold">Metadata differences (not overwritten)</h2><ul className="mt-2 list-disc pl-5 text-sm">{plan.metadata.map(row => <li key={row.field}>{row.field}: {row.status === "source-only" ? "Only source has data" : "Values differ"}</li>)}</ul></div>}
      <section className="space-y-3"><h2 className="text-xl font-semibold">Songs with source-linked credits ({plan.changes.length})</h2>
        {plan.changes.length ? <div className="overflow-x-auto rounded border border-zinc-800"><table className="w-full min-w-[600px] text-left text-sm"><thead className="bg-zinc-900"><tr>{["Song", "Before", "Proposed"].map(col => <th scope="col" className="p-3" key={col}>{col}</th>)}</tr></thead><tbody className="divide-y divide-zinc-800">
        {plan.changes.slice(0, 100).map(row => <tr key={row.mmid}><td className="p-3"><Link className="underline" href={`/admin/songs/${row.mmid}/edit`}>{row.title} (#{row.mmid})</Link></td><td className="p-3">{row.before.map(c => `${c.name} [${c.slug || "unlinked"}]`).join(", ")}</td><td className="p-3">{row.after.map(c => `${c.name} [${c.slug || "unlinked"}]`).join(", ")}</td></tr>)}
        </tbody></table></div> : <p className="text-sm text-zinc-400">No explicit source-slug credits found.</p>}
        {plan.changes.length > 100 && <p className="text-sm text-amber-300">Preview displays the first 100 affected songs. Total includes all changes.</p>}
      </section>
      {!plan.blockers.length && <MergeForm key={plan.fingerprint} source={plan.source.slug} target={plan.target.slug} fingerprint={plan.fingerprint} />}
    </>}
  </section>;
}
