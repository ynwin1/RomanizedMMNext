import Link from "next/link";
import { adminReads } from "../admin.data";
import { parseAdminSearchParams, type AdminSearchParams } from "../admin-query";
import { AdminListView, EmptyAdminRow } from "../admin-list-view";

export default async function ArtistsPage({ searchParams }: { searchParams: Promise<AdminSearchParams> }) {
  const query = parseAdminSearchParams(await searchParams);
  const page = await adminReads.listArtists(query);
  return <><div className="mb-6 flex flex-wrap gap-3"><Link href="/admin/artists/new" className="inline-block rounded bg-indigo-600 px-4 py-2">Create artist</Link><Link href="/admin/artists/backfill" className="inline-block rounded border border-zinc-700 px-4 py-2">Missing artists</Link><Link href="/admin/artists/health" className="inline-block rounded border border-zinc-700 px-4 py-2">Artist health</Link><Link href="/admin/artists/research" className="rounded border border-zinc-700 px-4 py-2">Research queue</Link><Link href="/admin/artists/outreach" className="rounded border border-zinc-700 px-4 py-2">Outreach follow-ups</Link></div>
    <AdminListView title="Artists" base="/admin/artists" query={query} page={page}
      headers={["Artist", "Slug", "Type", "Genres", "Songs", "Actions"]}
      rows={page.items.length ? page.items.map(artist => <tr key={artist.slug}>
        <td className="p-4">{artist.name}{artist.mergedInto && <span className="ml-2 text-xs text-zinc-400">Archived</span>}</td><td className="p-4">{artist.slug}</td>
        <td className="p-4">{artist.type}</td><td className="p-4">{artist.musicGenre.join(", ")}</td>
        <td className="p-4">{artist.songCount}</td>
        <td className="p-4"><Link className="underline" href={"/admin/artists/" + encodeURIComponent(artist.slug) + "/edit"}>{artist.mergedInto ? "View" : "Edit"}<span className="sr-only"> {artist.name}</span></Link></td>
      </tr>) : <EmptyAdminRow columns={6} />} />
  </>;
}
