import Link from "next/link";
import { requireAdmin } from "@/infrastructure/auth";
import { logger } from "@/infrastructure/logging/logger";
import { listArtistsForHealth } from "@/modules/artists";
import { listSongsForArtistHealth } from "@/modules/songs";
import { ArtistHealthLimitError, loadArtistHealth } from "@/modules/admin/application/artist-health";

const previewLimit = 100;
const labels: Record<string, string> = {
  "missing-profile-candidate": "No matching profile name",
  "name-only-match": "Name-only credit: candidate exists",
  "ambiguous-name": "Name-only credit: multiple candidates",
  "broken-slug": "Slug has no profile",
  "ambiguous-slug": "Slug matches multiple profiles",
  "name-mismatch": "Credit differs from profile name",
  "invalid-credit": "Missing or malformed credit",
  "duplicate-credit": "Repeated credit on a song",
  "identity-mismatch": "Artist ID disagrees with stored slug",
  "missing-artist-id": "Linked slug missing permanent artist ID",
  "missing-reverse": "Missing from artist song list",
  "stale-reverse": "Artist references missing song",
  "reverse-without-link": "Artist song list has no matching linked credit",
  "duplicate-reverse": "Repeated artist song ID",
  "invalid-reverse": "Invalid artist song ID",
};

function SongLink({ mmid, title }: { mmid: number | null; title?: string }) {
  return mmid === null ? <span>{title || "Invalid ID"}</span> :
    <Link className="underline decoration-zinc-500 hover:text-indigo-300" href={`/admin/songs/${mmid}/edit`}>{title ? `${title} (#${mmid})` : `#${mmid}`}</Link>;
}

function ArtistLink({ slug, name }: { slug: string; name: string }) {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ?
    <Link className="underline decoration-zinc-500 hover:text-indigo-300" href={`/admin/artists/${encodeURIComponent(slug)}/edit`}>{name}</Link> : <span>{name}</span>;
}

function auditPage(value: string | string[] | undefined, total: number) {
  const n = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : 1;
  return Math.min(Math.max(1, Number.isSafeInteger(n) ? n : 1), Math.max(1, Math.ceil(total / previewLimit)));
}

function pageRows<T>(rows: T[], page: number) { return rows.slice((page - 1) * previewLimit, page * previewLimit); }

function AuditTable({ title, description, headers, rows, count, page, pageKey }: {
  title: string; description: string; headers: string[]; rows: React.ReactNode[]; count: number; page: number; pageKey: string;
}) {
  return <section id={pageKey} className="mt-8 space-y-3">
    <h2 className="text-xl font-semibold">{title} <span className="text-sm text-zinc-400">({count})</span></h2>
    <p className="text-sm text-zinc-400">{description}</p>
    {count > previewLimit && <div className="flex flex-wrap items-center gap-3 text-sm text-zinc-400">
      <span>Rows {(page - 1) * previewLimit + 1}–{Math.min(page * previewLimit, count)} of {count}</span>
      {page > 1 && <Link className="underline" href={`?${pageKey}=${page - 1}#${pageKey}`}>Previous</Link>}
      {page * previewLimit < count && <Link className="underline" href={`?${pageKey}=${page + 1}#${pageKey}`}>Next</Link>}
    </div>}
    {rows.length ? <div className="overflow-x-auto rounded-xl border border-zinc-800">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead className="bg-zinc-900 text-zinc-300"><tr>{headers.map(header => <th scope="col" className="p-3" key={header}>{header}</th>)}</tr></thead>
        <tbody className="divide-y divide-zinc-800">{rows}</tbody>
      </table>
    </div> : <p className="rounded border border-zinc-800 p-4 text-sm text-zinc-400">No issues in this section.</p>}
  </section>;
}

export default async function ArtistHealthPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Explicit page authorization; the loader independently guards its reads.
  await requireAdmin();
  let report: Awaited<ReturnType<typeof loadArtistHealth>>;
  try {
    report = await loadArtistHealth({ authorize: requireAdmin, listArtists: listArtistsForHealth, listSongs: listSongsForArtistHealth });
  } catch (error) {
    logger.error("Artist health scan failed", error);
    return <section className="space-y-4">
      <h1 className="text-3xl font-bold">Artist health</h1>
      <p role="alert" className="rounded border border-amber-800 bg-amber-950/30 p-4">
        {error instanceof ArtistHealthLimitError ? error.message : "The catalogue scan could not complete. Reload to retry. No partial counts are displayed."}
      </p>
      <Link className="underline" href="/admin/artists">Back to artists</Link>
    </section>;
  }
  const params = await searchParams;
  const c = report.counts;
  const cards = [
    ["Artist profiles", c.artists],
    ["Songs scanned", c.songs],
    ["Distinct credited names", c.creditNames],
    ["Credits linked to a profile", `${c.linkedCredits} / ${c.totalCredits}`],
    ["Songs needing credit review", c.songsNeedingReview],
    ["Name-only credits with no profile candidate", c.missingProfileNames],
    ["Profiles without linked credits", c.artistsWithoutLinkedSongs],
    ["Potential duplicate groups", c.duplicateGroups],
    ["Song-list discrepancies", c.referenceIssues],
    ["Profiles without valid photo URL", c.missingPhoto],
    ["Profiles without either biography", c.missingBiography],
    ["Profiles without social links", c.missingSocials],
  ] as const;
  const incomplete = report.profiles.filter(row => row.missing.length || !row.linkedSongs);
  const creditPage = auditPage(params.credits, report.creditGroups.length);
  const referencePage = auditPage(params.references, report.referenceIssues.length);
  const duplicatePage = auditPage(params.duplicates, report.duplicates.length);
  const profilePage = auditPage(params.profiles, incomplete.length);
  return <section>
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-3xl font-bold">Artist health</h1>
        <p className="mt-2 max-w-3xl text-sm text-zinc-400">Read-only comparison of artist profiles, song credits and stored artist song lists. No records are created, merged or modified.</p>
      </div>
      <div className="flex flex-wrap gap-2"><Link className="rounded border border-zinc-700 px-4 py-2" href="/admin/artists">Back to artists</Link><Link className="rounded bg-indigo-600 px-4 py-2" href="/admin/artists/backfill">Preview backfill</Link><Link className="rounded border border-zinc-700 px-4 py-2" href="/admin/artists/merge">Preview merge</Link><Link className="rounded border border-zinc-700 px-4 py-2" href="/admin/artists/associations">Repair associations</Link></div>
    </div>
    <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {cards.map(([label, value]) => <div key={label} className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
        <p className="text-sm text-zinc-400">{label}</p><p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p>
      </div>)}
    </div>
    <p className="mt-3 text-sm text-zinc-400">Distinct names and exact-name candidates are not proof of distinct people or matches. A linked credit has an existing, unambiguous slug; name-only credits are not counted as linked. {c.songsWithoutCredits} songs have no credit entries; {c.invalidSongIds} have invalid song IDs. Results reflect two current reads, not a transactional snapshot.</p>
    <AuditTable title="Credit review" description="Names missing a profile candidate, unlinked or ambiguous names, broken slugs, and inconsistent or duplicate credits. Review manually before assigning identity."
      headers={["Credit", "Finding", "Occurrences", "Affected songs"]} count={report.creditGroups.length} page={creditPage} pageKey="credits"
      rows={pageRows(report.creditGroups, creditPage).map((row, i) => <tr key={i}>
        <td className="p-3">{row.name || "(No name)"}{row.slug && <div className="break-all text-xs text-zinc-400">{row.slug}</div>}</td>
        <td className="p-3">{labels[row.kind]}{row.candidates.length > 0 && <div className="mt-1 text-xs text-zinc-400">{row.candidates.slice(0, 8).join("; ")}{row.candidates.length > 8 ? ` (+${row.candidates.length - 8} more)` : ""}</div>}</td>
        <td className="p-3 tabular-nums">{row.count}</td>
        <td className="p-3"><ul className="space-y-1">{row.songs.slice(0, 5).map((song, j) => <li key={j}><SongLink mmid={song.mmid} title={song.title}/></li>)}</ul>{row.songs.length > 5 && <details className="mt-1 text-xs text-zinc-400"><summary className="cursor-pointer">{row.songs.length - 5} more songs</summary><ul className="mt-1 space-y-1">{row.songs.slice(5).map((song, j) => <li key={j}><SongLink mmid={song.mmid} title={song.title}/></li>)}</ul></details>}</td>
      </tr>)} />
    <AuditTable title="Song-list discrepancies" description="Forward credits and reverse MMID lists can disagree. A reverse reference without a linked credit may be a legitimate legacy name-only credit, not grounds for deleting it."
      headers={["Artist", "Finding", "Song"]} count={report.referenceIssues.length} page={referencePage} pageKey="references"
      rows={pageRows(report.referenceIssues, referencePage).map((row, i) => <tr key={i}><td className="p-3"><ArtistLink name={row.artistName} slug={row.slug}/></td><td className="p-3">{labels[row.kind]}</td><td className="p-3">{row.kind === "stale-reverse" ? `#${row.mmid}` : <SongLink mmid={row.mmid}/>}</td></tr>)} />
    <AuditTable title="Potential duplicate profiles" description="Same normalized name, reviewed alternate name or stored slug. These are candidates only; separate performers may share a name."
      headers={["Match", "Profiles"]} count={report.duplicates.length} page={duplicatePage} pageKey="duplicates"
      rows={pageRows(report.duplicates, duplicatePage).map((row, i) => <tr key={i}><td className="p-3">{row.kind}: {row.key}</td><td className="p-3">{row.profiles.slice(0, 8).join("; ")}{row.profiles.length > 8 ? ` (+${row.profiles.length - 8} more)` : ""}</td></tr>)} />
    <AuditTable title="Profile completeness" description="Missing optional profile data is informational, not an error. URL format is checked locally; availability, ownership and accuracy are not verified."
      headers={["Artist", "Linked songs", "Stored song IDs", "Missing fields"]} count={incomplete.length} page={profilePage} pageKey="profiles"
      rows={pageRows(incomplete, profilePage).map(row => <tr key={row.id}><td className="p-3"><ArtistLink name={row.name} slug={row.slug}/></td>
        <td className="p-3 tabular-nums">{row.linkedSongs}</td><td className="p-3 tabular-nums">{row.storedSongs}</td><td className="p-3">{row.missing.join(", ") || "None"}</td></tr>)} />
  </section>;
}
