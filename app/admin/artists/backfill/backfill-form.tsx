"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import type { BackfillCandidate } from "@/modules/admin/application/artist-backfill";
import { ARTIST_BACKFILL_SONG_LIMIT } from "@/modules/admin/application/artist-backfill.constants";
import { applyBackfillAction } from "./actions";

type Candidate = Pick<BackfillCandidate, "key" | "name" | "songs">;

export default function BackfillForm({ candidates }: { candidates: Candidate[] }) {
  const [state, action, pending] = useActionState(applyBackfillAction, null);
  const [selected, setSelected] = useState<string[]>([]);
  const chosen = candidates.filter(row => selected.includes(row.key));
  const songCount = (rows: Candidate[]) => new Set(rows.flatMap(row => row.songs.map(song => song.mmid))).size;
  const overLimit = songCount(chosen) > ARTIST_BACKFILL_SONG_LIMIT;
  const allSelected = chosen.length === candidates.length;
  return <form action={action} className="space-y-4">
    {state && <p role="status" className="rounded border border-zinc-700 p-3 text-sm">{state.message}</p>}
    {!candidates.length ? <p className="rounded border border-zinc-800 p-4 text-sm text-zinc-400">No missing artists ready to create.</p> :
      <fieldset disabled={pending} className="space-y-4">
        <input type="hidden" name="confirmed" value="on" />
        <div className="overflow-x-auto rounded-lg border border-zinc-800">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-900"><tr>
              <th scope="col" className="w-12 p-3"><input type="checkbox" aria-label="Select all artists on this page" checked={allSelected}
                disabled={!allSelected && songCount(candidates) > ARTIST_BACKFILL_SONG_LIMIT}
                onChange={event => setSelected(event.target.checked ? candidates.map(row => row.key) : [])} /></th>
              <th scope="col" className="p-3">Artist</th><th scope="col" className="p-3">Songs</th>
            </tr></thead>
            <tbody className="divide-y divide-zinc-800">{candidates.map(row => <tr key={row.key}>
              <td className="p-3 align-top"><input type="checkbox" name="candidate" value={row.key} aria-label={`Select ${row.name}`}
                checked={selected.includes(row.key)} onChange={event => setSelected(previous => event.target.checked
                  ? [...previous, row.key] : previous.filter(key => key !== row.key))} /></td>
              <td className="p-3 align-top font-medium">{row.name}</td>
              <td className="p-3"><details><summary className="cursor-pointer">{row.songs.length} songs</summary>
                <ul className="mt-2 space-y-1 text-zinc-400">{row.songs.map((song, i) => <li key={i}>{song.mmid === null ? song.title :
                  <Link className="underline" href={`/admin/songs/${song.mmid}/edit`}>{song.title}</Link>}</li>)}</ul></details></td>
            </tr>)}</tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-zinc-400">{chosen.length} selected · {songCount(chosen)} songs</span>
          <button type="submit" disabled={!chosen.length || overLimit || pending} className="rounded bg-indigo-600 px-4 py-2 font-medium disabled:opacity-50">
            {pending ? "Creating and linking…" : "Create & link artists"}
          </button>
        </div>
        {overLimit && <p role="alert" className="text-sm text-amber-300">Select fewer artists (up to {ARTIST_BACKFILL_SONG_LIMIT} songs per batch).</p>}
      </fieldset>}
  </form>;
}
