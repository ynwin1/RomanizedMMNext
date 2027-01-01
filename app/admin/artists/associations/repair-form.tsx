"use client";

import {useActionState, useState} from "react";
import Link from "next/link";
import type {ArtistAssociationCandidate} from "@/modules/admin/application/artist-association";
import {ARTIST_ASSOCIATION_BATCH_LIMIT} from "@/modules/admin/application/artist-association.constants";
import {applyAssociationRepair} from "./actions";

export default function RepairForm({rows}: {rows: ArtistAssociationCandidate[]}) {
  const [state, action, pending] = useActionState(applyAssociationRepair, null);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const available = new Set(rows.map(row => row.key));
  const chosen = selected.filter(key => available.has(key));
  return <form action={action} className="space-y-4">
    {state && <p role="status" className="rounded border border-zinc-700 bg-zinc-900 p-4 text-sm">{state.message}</p>}
    <fieldset disabled={pending} className="space-y-4">
      <div className="overflow-x-auto rounded border border-zinc-800"><table className="w-full min-w-[660px] text-left text-sm">
        <thead className="bg-zinc-900"><tr>{["Select", "Song", "Existing credits", "Proposed profiles", "Reverse references"].map(h => <th scope="col" key={h} className="p-3">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-zinc-800">{rows.map(row => <tr key={row.key}>
          <td className="p-3"><input type="checkbox" name="song" value={row.key} aria-label={`Repair ${row.title}`} checked={chosen.includes(row.key)}
            disabled={!chosen.includes(row.key) && chosen.length >= ARTIST_ASSOCIATION_BATCH_LIMIT}
            onChange={e => setSelected(previous => e.target.checked ? [...new Set([...previous.filter(key => available.has(key)), row.key])] : previous.filter(key => key !== row.key))}/></td>
          <td className="p-3"><Link className="underline" href={`/admin/songs/${row.mmid}/edit`}>{row.title} (#{row.mmid})</Link></td>
          <td className="p-3"><ul>{row.before.map((c, i) => <li key={i}>{c.name} <span className="text-zinc-400">({c.slug || "unlinked"}{c.artistId ? "" : ", no ID"})</span></li>)}</ul></td>
          <td className="p-3"><ul>{row.artists.map(a => <li key={a.id}><Link className="underline" href={`/admin/artists/${encodeURIComponent(a.slug)}/edit`}>{a.name}</Link></li>)}</ul></td>
          <td className="p-3">{row.artists.filter(a => a.missingReverse).length} missing</td>
        </tr>)}</tbody>
      </table></div>
      <label className="flex items-start gap-3 text-sm text-zinc-300"><input className="mt-1" type="checkbox" name="confirmed" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} />I confirm the proposed profiles are the performers credited on these songs. Apply the entire batch atomically.</label>
      <button type="submit" disabled={pending || !confirmed || !chosen.length} className="rounded bg-indigo-600 px-4 py-2 disabled:opacity-50">{pending ? "Applying…" : `Repair ${chosen.length} selected songs`}</button>
    </fieldset>
  </form>;
}
