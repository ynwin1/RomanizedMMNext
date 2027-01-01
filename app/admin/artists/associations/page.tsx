import Link from "next/link";
import {requireAdmin} from "@/infrastructure/auth";
import {logger} from "@/infrastructure/logging/logger";
import {listArtistsForHealth} from "@/modules/artists";
import {listSongsForArtistHealth} from "@/modules/songs";
import {loadArtistAssociationPlan} from "@/modules/admin/application/artist-association";
import RepairForm from "./repair-form";

const size = 50;
export default async function AssociationsPage({searchParams}: {searchParams: Promise<{page?: string | string[]}>}) {
  const principal = await requireAdmin();
  let plan: Awaited<ReturnType<typeof loadArtistAssociationPlan>>;
  try { plan = await loadArtistAssociationPlan({authorize: async()=>principal, listArtists:listArtistsForHealth, listSongs:listSongsForArtistHealth}); }
  catch (error) {
    logger.error("Artist association preview failed", error);
    return <section className="space-y-4"><h1 className="text-3xl font-bold">Artist associations</h1><p role="alert">The catalogue preview could not complete. No changes were made.</p><Link className="underline" href="/admin/artists/health">Artist health</Link></section>;
  }
  const raw = (await searchParams).page;
  const requested = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : 1;
  const pages = Math.max(1, Math.ceil(plan.candidates.length / size));
  const page = Math.min(pages, Math.max(1, Number.isSafeInteger(requested) ? requested : 1));
  const rows = plan.candidates.slice((page - 1) * size, page * size);
  return <section className="space-y-5">
    <div className="flex flex-wrap justify-between gap-3"><div><h1 className="text-3xl font-bold">Artist associations</h1><p className="mt-2 text-sm text-zinc-400">Review unique exact name/alias matches, existing slug links missing immutable artist IDs, and missing reverse song references. No ambiguous or mixed-unresolved song is changed.</p></div><Link href="/admin/artists/health" className="rounded border border-zinc-700 px-4 py-2">Artist health</Link></div>
    <div className="grid gap-3 sm:grid-cols-3">{[["Repair candidates",plan.candidates.length],["Already consistent",plan.cleanSongs],["Manual review",plan.manualSongs]].map(([label,value])=><div key={label} className="rounded border border-zinc-800 bg-zinc-900 p-4"><p className="text-sm text-zinc-400">{label}</p><p className="mt-2 text-2xl font-semibold">{value}</p></div>)}</div>
    <p className="text-sm text-zinc-400">Both artist and song writes use one version-guarded MongoDB transaction. Stale, unresolved and ambiguous credits require review; no legacy reverse references are removed. Review evidence before selecting any candidate.</p>
    {rows.length ? <><nav aria-label="Association pages" className="flex gap-3 text-sm"><span>Page {page} of {pages}</span>{page>1&&<Link className="underline" href={`?page=${page-1}`}>Previous</Link>}{page<pages&&<Link className="underline" href={`?page=${page+1}`}>Next</Link>}</nav><RepairForm key={page} rows={rows}/></> : <p className="rounded border border-zinc-800 p-4">No eligible repairs. Check manual review issues in Artist health.</p>}
  </section>;
}
