import Link from "next/link";
import type { SongRequestNotificationAdminService } from "@/modules/requests/application/song-request-notification-admin";
import { adminTimestamp } from "../admin-list-view";
import { notificationFailureLabel, notificationStatusLabel } from "./notification-status";
import NotificationRetryForm from "./notification-retry-form";

type Detail = Awaited<ReturnType<SongRequestNotificationAdminService["detail"]>>;

export default function NotificationDetail({ id, detail }: { id: string; detail: Detail }) {
  const n = detail.notification;
  const date = (value?: Date) => value ? adminTimestamp(value) : "—";
  return <section id="notification" className="mt-6 space-y-4 rounded-xl border border-zinc-800 p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-semibold">Fulfillment email</h2>
      <Link href="/admin/requests/notifications" className="text-sm underline">Email history</Link>
    </div>
    {!n ? <p className="text-sm text-zinc-400">{detail.hasValidEmail
      ? "No email was queued for this request. Historical completions are not backfilled."
      : "No valid notification email was provided."}</p> : <>
      <p className="font-medium">{notificationStatusLabel(n.status)}</p>
      {n.status === "sent" && <p className="text-sm text-zinc-400">Accepted by the provider; inbox delivery is not confirmed.</p>}
      {(n.status === "uncertain" || n.mayHaveSent) && <p className="text-sm text-amber-300">An attempt may have been accepted. Do not send a replacement without investigating the provider records.</p>}
      {n.status === "pending" && <p className="text-sm text-zinc-400">Queued does not mean delivery is enabled. Email delivery must be enabled and the notification must be eligible for a manual attempt.</p>}
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        {[
          ["Queued", date(n.queuedAt)], ["Processing claims", String(n.attempts)],
          ["Current delivery first attempt", date(n.firstAttemptAt)], ["Last send attempt", date(n.lastAttemptAt)],
          ["Next retry", date(n.nextAttemptAt)], ["Processing lease ends", date(n.status === "sending" ? n.leaseExpiresAt : undefined)],
          ["Accepted by provider", date(n.sentAt)], ["Last terminal outcome", date(n.finishedAt)],
          ["Provider cooldown until", date(n.providerPauseUntil)],
          ["Last failure", n.failureKind ? notificationFailureLabel(n.failureKind) : "—"],
          ["Provider message ID", n.providerMessageId ?? "—"], ["Last manual retry", date(n.manualRetryAt)],
          ...(n.manualRetryBy ? [["Manual retry by", n.manualRetryBy]] : []),
        ].map(([name, value]) => <div key={name} className="break-words"><dt className="text-zinc-400">{name}</dt><dd>{value}</dd></div>)}
      </dl>
      {n.history.length > 0 && <div>
        <h3 className="font-medium">Recorded outcomes</h3>
        <ul className="mt-2 divide-y divide-zinc-800 text-sm">
          {[...n.history].reverse().map((event, index) => <li key={index} className="py-2">
            {date(event.at)} · {notificationStatusLabel(event.status)} · claim {event.attempt}
            {event.failureKind && <span className="block text-zinc-400">{notificationFailureLabel(event.failureKind)}</span>}
          </li>)}
        </ul>
      </div>}
      {["failed", "pending", "sending", "retry_wait"].includes(n.status) &&
        (detail.retryBlocked ? <p className="text-sm text-zinc-400">{detail.retryBlocked}</p> :
          <NotificationRetryForm key={detail.retryVersion} id={id} version={detail.retryVersion!} initial={n.status === "pending" && n.attempts === 0}/>)}
      {detail.preview && <details className="rounded-lg border border-zinc-800 p-3">
        <summary className="cursor-pointer font-medium">Preview current email</summary>
        <p className="my-3 text-sm text-zinc-400">Uses the current published song and template. This is not a stored copy of a previously sent email and does not send anything.</p>
        <p className="mb-3 text-sm"><strong>Subject:</strong> {detail.preview.subject}</p>
        <iframe title="Fulfillment email HTML preview" sandbox="" srcDoc={detail.preview.html}
          className="h-[44rem] w-full rounded bg-white" referrerPolicy="no-referrer"/>
        <details className="mt-3"><summary className="cursor-pointer text-sm">Plain text</summary>
          <pre className="mt-3 whitespace-pre-wrap break-words text-sm">{detail.preview.text}</pre>
        </details>
      </details>}
      {detail.previewUnavailable && <p className="text-sm text-zinc-400">Preview is unavailable because the linked song could not be loaded or rendered.</p>}
    </>}
  </section>;
}
