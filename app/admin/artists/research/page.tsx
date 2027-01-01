import Link from "next/link";
import { requireAdmin } from "@/infrastructure/auth";
import { ArtistResearchQueueSchema, listResearchQueue } from "@/modules/artists";
import type { AdminSearchParams } from "../../admin-query";

const base = "/admin/artists/research";
export default async function ResearchQueuePage({ searchParams }: { searchParams: Promise<AdminSearchParams> }) {
  await requireAdmin();
  const params = await searchParams;
  const parsed = ArtistResearchQueueSchema.safeParse({ status: params.status, slug: params.slug || undefined, page: params.page });
  const query = parsed.success ? parsed.data : ArtistResearchQueueSchema.parse({});
  const { items, hasNext } = await listResearchQueue(query);
  const href = (status: string, page = 1) => base + "?" + new URLSearchParams({ status, page: String(page), ...(query.slug ? { slug: query.slug } : {}) });
  return <section className="space-y-5">
    <Link href="/admin/artists" className="text-sm underline">Back to artists</Link>
    <h1 className="text-3xl font-bold">Artist research queue</h1>
    <form className="flex flex-wrap items-end gap-3" method="get">
      <input type="hidden" name="status" value={query.status} />
      <label className="text-sm">Artist slug<input className="ml-2 rounded border border-zinc-700 bg-transparent px-3 py-2" name="slug" defaultValue={query.slug} maxLength={200} /></label>
      <button className="rounded border border-zinc-700 px-3 py-2">Filter</button>
      {query.slug && <Link className="underline" href={base}>Clear</Link>}
    </form>
    <nav className="flex flex-wrap gap-3">{(["pending","accepted","rejected"] as const).map(status =>
      <Link key={status} href={href(status)} aria-current={query.status === status ? "page" : undefined}
        className={"rounded border px-4 py-2 capitalize " + (query.status === status ? "border-indigo-500" : "border-zinc-700")}>{status}</Link>)}</nav>
    {items.length ? <ul className="divide-y divide-zinc-800 rounded border border-zinc-800">{items.map(item =>
      <li key={item.id} className="p-4"><Link href={base + "/" + item.id} className="font-semibold underline">{item.artistName} · {item.field}</Link>
        <p className="mt-1 break-words text-sm text-zinc-300">{JSON.stringify(item.value).slice(0, 240)}</p><p className="mt-1 text-xs text-zinc-400">{item.source.kind} · {item.createdAt.toISOString().slice(0,10)}</p></li>)}</ul>
      : <p className="text-zinc-400">No {query.status} suggestions.</p>}
    <nav className="flex gap-5 text-sm">{query.page > 1 && <Link className="underline" href={href(query.status, query.page - 1)}>Previous</Link>}
      <span>Page {query.page}</span>{hasNext && query.page < 10_000 && <Link className="underline" href={href(query.status, query.page + 1)}>Next</Link>}</nav>
  </section>;
}
