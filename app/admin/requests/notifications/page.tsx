import Link from "next/link";
import { requireAdmin } from "@/infrastructure/auth";
import { AdminNotificationQuerySchema, FULFILLMENT_NOTIFICATION_STATUSES } from "@/modules/requests";
import { notificationAdmin } from "../notification.data";
import { AdminListView, EmptyAdminRow, adminTimestamp } from "../../admin-list-view";
import { parseAdminSearchParams, type AdminSearchParams } from "../../admin-query";
import NotificationRetryForm from "../notification-retry-form";
import { notificationStatusLabel } from "../notification-status";

const statuses = FULFILLMENT_NOTIFICATION_STATUSES.map(status => [status, notificationStatusLabel(status)] as const);

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<AdminSearchParams> }) {
  await requireAdmin();
  const params = await searchParams;
  const parsed = AdminNotificationQuerySchema.shape.status.safeParse(Array.isArray(params.status) ? params.status[0] : params.status);
  const common = parseAdminSearchParams(params);
  const query = { page: common.page, limit: common.limit, q: common.q, status: parsed.success ? parsed.data : undefined };
  const page = await notificationAdmin.list(query);
  return <div className="space-y-5">
    <Link href="/admin/requests" className="underline">Back to requests</Link>
    <p className="text-sm text-zinc-400">Only requests with a queued notification are shown. Accepted means the email provider accepted it, not that it reached the inbox. Emails are attempted immediately when a request is fulfilled. Use Retry email for a confirmed failure.</p>
    <AdminListView title="Request emails" base="/admin/requests/notifications" query={query} page={page}
      statusOptions={statuses} headers={["Song", "Artist", "Email status", "Queued (UTC)", "Attempts", "Accepted (UTC)", "Actions"]}
      rows={page.items.length ? page.items.map(row => <tr key={row.id}>
        <td className="p-4">{row.songName}</td><td className="p-4">{row.artist}</td>
        <td className="p-4">{notificationStatusLabel(row.status)}</td>
        <td className="p-4">{adminTimestamp(row.queuedAt)}</td><td className="p-4">{row.attempts}</td>
        <td className="p-4">{row.sentAt ? adminTimestamp(row.sentAt) : "—"}</td>
        <td className="p-4"><div className="space-y-2">
          <Link className="underline" href={"/admin/requests/" + row.id + "#notification"}>View<span className="sr-only"> {row.songName} email</span></Link>
          {row.retryVersion && <NotificationRetryForm key={row.retryVersion} id={row.id} version={row.retryVersion}/>}
        </div></td>
      </tr>) : <EmptyAdminRow columns={7}/>}/>
  </div>;
}
