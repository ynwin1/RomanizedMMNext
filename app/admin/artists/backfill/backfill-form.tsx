"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import type { buildArtistBackfillPlan } from "@/modules/admin/application/artist-backfill";
import { ARTIST_BACKFILL_BATCH_LIMIT } from "@/modules/admin/application/artist-backfill.constants";
import { applyBackfillAction } from "./actions";

type Candidate = ReturnType<typeof buildArtistBackfillPlan>["candidates"][number];

export default function BackfillForm({ candidates }: { candidates: Candidate[] }) {
  const [state, action, pending] = useActionState(applyBackfillAction, null);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const current = new Set(candidates.filter(c => !c.reason).map(c => c.key));
  const chosen = selected.filter(key => current.has(key));
  const toggle = (key: string, checked: boolean) => setSelected(previous => checked
    ? [...new Set([...previous.filter(value => current.has(value)), key])] : previous.filter(value => value !== key));
  return <form action={action} className="space-y-4">
    {state && <div role="status" className="rounded border border-zinc-700 bg-zinc-900 p-4 text-sm space-y-2">
      <p>{state.message}</p>
      {state.created.length > 0 && <ul className="space-y-1">{state.created.map(artist => <li key={artist.slug}>
        <Link href={`/admin/artists/${encodeURIComponent(artist.slug)}/edit`} className="underline">{artist.name}</Link>
      </li>)}</ul>}
    </div>}
    <fieldset disabled={pending} className="space-y-4">
      <div className="overflow-x-auto rounded-xl border border-zinc-800">
        <table className="w-full min-w-[650px] text-left text-sm">
          <thead className="bg-zinc-900"><tr>{["Select", "Credited name", "Proposed slug", "Song evidence", "Review"].map(h => <th key={h} scope="col" className="p-3">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-zinc-800">{candidates.map(row => <tr key={row.key}>
            <td className="p-3"><input type="checkbox" name="candidate" value={row.key} aria-label={`Create profile for ${row.name}`}
              checked={chosen.includes(row.key)} onChange={event => toggle(row.key, event.target.checked)}
              disabled={!!row.reason || (!chosen.includes(row.key) && chosen.length >= ARTIST_BACKFILL_BATCH_LIMIT)} /></td>
            <td className="p-3">{row.name}</td><td className="p-3 break-all text-zinc-400">{row.slug}</td>
            <td className="p-3"><details><summary className="cursor-pointer">{row.songs.length} songs · {row.occurrences} credits</summary>
              <ul className="mt-2 space-y-1">{row.songs.map((song, i) => <li key={i}>{song.mmid === null ? song.title :
                <Link className="underline" href={`/admin/songs/${song.mmid}/edit`}>{song.title} (#{song.mmid})</Link>}</li>)}</ul></details></td>
            <td className="p-3">{row.reason ? <span className="text-amber-300">{row.reason}</span> : <span className="text-zinc-300">Eligible for review</span>}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <label className="flex items-start gap-3 text-sm text-zinc-300">
        <input type="checkbox" name="confirmed" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} className="mt-1" />
        I reviewed the song evidence and confirmed these selected names represent separate missing artist profiles. Create them without inventing metadata; song links will be repaired separately.
      </label>
      <button type="submit" disabled={!confirmed || chosen.length === 0 || pending} className="rounded bg-indigo-600 px-4 py-2 font-medium disabled:opacity-50">
        {pending ? "Creating…" : `Create ${chosen.length} selected profiles`}
      </button>
      <p className="text-xs text-zinc-400">At most {ARTIST_BACKFILL_BATCH_LIMIT} profiles per batch. Stale and ambiguous candidates are skipped.</p>
    </fieldset>
  </form>;
}
