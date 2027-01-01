import Link from "next/link";
import BulkRejectOpenRequests from "./bulk-reject-open-requests";
import { songRequestService } from "@/modules/requests";
import { requireAdmin } from "@/infrastructure/auth";
import { adminReads } from "../admin.data";
import { parseAdminSearchParams, type AdminSearchParams } from "../admin-query";
import { AdminListView, EmptyAdminRow, adminDate } from "../admin-list-view";

export default async function RequestsPage({ searchParams }: { searchParams: Promise<AdminSearchParams> }) {
  await requireAdmin();
  const parsed = parseAdminSearchParams(await searchParams);
  const query = { ...parsed, status: parsed.status ?? "pending" };
  const [page, openCount] = await Promise.all([adminReads.listRequests(query), songRequestService.getAdminCount("pending")]);

  return <div className="space-y-6">
    <Link href="/admin/requests/notifications" className="inline-block rounded border border-zinc-700 px-4 py-2 text-sm hover:bg-zinc-900">Request email history</Link>
    <BulkRejectOpenRequests count={openCount} cutoff={new Date().toISOString()}/>
    <AdminListView title="Requests" base="/admin/requests" query={query} page={page} requestStatus
    headers={["Song", "Artist", "Status", "Requested (UTC)", "Actions"]}
    rows={page.items.length ? page.items.map(request => <tr key={request.id}>
      <td className="p-4">{request.songName}</td>
      <td className="p-4">{request.artist}</td>
      <td className="p-4">{request.status}</td>
      <td className="p-4">{adminDate(request.createdAt)}</td>
      <td className="p-4">
        <Link className="underline" href={"/admin/requests/" + request.id}>
          Review<span className="sr-only"> {request.songName}</span>
        </Link>
      </td>
    </tr>) : <EmptyAdminRow columns={5} />} />
  </div>;
}
