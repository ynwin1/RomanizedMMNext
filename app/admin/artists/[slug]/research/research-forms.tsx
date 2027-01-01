"use client";

import { useActionState, useState } from "react";
import { stageArtistResearchAction, stageSpotifyArtistResearchAction, findSpotifyArtistCandidatesAction } from "./actions";

const input = "w-full rounded border border-zinc-700 bg-zinc-900 p-3 text-zinc-100";
const fields = [
  ["nameMy", "Burmese name"], ["type", "Type (singer, band, etc.)"],
  ["imageLink", "Authorized photo URL"], ["bannerLink", "Authorized banner URL"],
  ["facebook", "Facebook URL"], ["instagram", "Instagram URL"], ["youtube", "YouTube URL"],
  ["spotify", "Spotify URL"], ["appleMusic", "Apple Music URL"],
] as const;
const textAreas = [
  ["aliases", "Other names (one per line)"], ["musicGenre", "Genres (one per line)"],
  ["origin", "Origins (one per line)"], ["labels", "Labels (one per line)"],
  ["members", "Band members (one per line)"], ["biography", "Biography (English)"],
  ["biographyMy", "Biography (Burmese)"], ["unknownFact", "Other documented fact"],
] as const;

export default function ResearchForms({ slug, spotify }: { slug: string; spotify?: string }) {
  const [spotifyProfile, setSpotifyProfile] = useState(spotify ?? "");
  const [candidateState, candidateAction, candidatePending] = useActionState(findSpotifyArtistCandidatesAction.bind(null, slug), {});
  const [spotifyState, spotifyAction, spotifyPending] = useActionState(stageSpotifyArtistResearchAction.bind(null, slug), {});
  const [state, action, pending] = useActionState(stageArtistResearchAction.bind(null, slug), {});
  return <div className="space-y-6">
    <form action={candidateAction} className="space-y-3 rounded-xl border border-zinc-800 p-5">
      <h2 className="text-xl font-semibold">Find Spotify profiles from linked songs</h2>
      <p className="text-sm text-zinc-400">Check up to three existing catalogue tracks for artist identities. Exact-name matches are suggestions, not proof.</p>
      <button disabled={candidatePending} className="rounded border border-zinc-700 px-4 py-2 disabled:opacity-50">{candidatePending ? "Checking tracks…" : "Find Spotify candidates"}</button>
      {candidateState.message && <p role="status" className="text-sm text-zinc-300">{candidateState.message}</p>}
      {candidateState.candidates?.map(candidate => <div key={candidate.artistId} className="rounded border border-zinc-700 p-3 text-sm">
        <a href={candidate.url} target="_blank" rel="noopener noreferrer" className="font-medium underline">{candidate.name} · Spotify</a>
        <p className="my-2 text-zinc-400">{candidate.tracks.join(" · ")}</p>
        <button type="button" className="rounded border border-zinc-600 px-3 py-1" onClick={() => setSpotifyProfile(candidate.url)}>Use this URL for lookup</button>
      </div>)}
    </form>
    <form action={spotifyAction} className="space-y-4 rounded-xl border border-zinc-800 p-5">
      <h2 className="text-xl font-semibold">Spotify lookup</h2>
      <p className="text-sm text-zinc-400">Use an independently identified Spotify artist profile. We can suggest its public profile link and genres if missing. No images, biography, popularity data or other facts are inferred.</p>
      <label className="block text-sm">Spotify artist profile URL or ID
        <input name="spotifyProfile" required maxLength={2048} value={spotifyProfile} onChange={event => setSpotifyProfile(event.target.value)} className={input} />
      </label>
      <label className="flex items-start gap-3 text-sm text-zinc-300"><input type="checkbox" name="confirmed" required className="mt-1" />I have checked that the Spotify profile belongs to this artist.</label>
      {spotifyState.message && <p role="status" className="text-sm text-zinc-300">{spotifyState.message}</p>}
      <button disabled={spotifyPending} className="rounded bg-indigo-600 px-4 py-2 font-medium disabled:opacity-50">{spotifyPending ? "Looking up…" : "Lookup and stage suggestions"}</button>
    </form>
    <form action={action} className="space-y-4 rounded-xl border border-zinc-800 p-5">
      <h2 className="text-xl font-semibold">Capture a source or artist response</h2>
      <p className="text-sm text-zinc-400">Fill only the details supported by this source. Separate sources can be captured independently. Notes stay private; do not include unnecessary personal contact details.</p>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="text-sm">Source
          <select name="sourceKind" className={input} defaultValue="artist-response">
            <option value="artist-response">Artist or manager response</option><option value="official">Official public source</option>
            <option value="editorial">Editorial source</option><option value="platform">Music platform</option><option value="community">Community tip</option>
          </select>
        </label>
        <label className="text-sm">Source URL (required for public sources)
          <input name="sourceUrl" type="url" maxLength={2048} className={input} />
        </label>
        <label className="text-sm md:col-span-2">Private evidence note (required if no link)
          <textarea name="sourceNotes" rows={3} maxLength={4000} className={input} />
        </label>
        {fields.map(([key,label]) => <label key={key} className="text-sm">{label}<input name={key} type={key.endsWith("Link") || ["facebook","instagram","youtube","spotify","appleMusic"].includes(key) ? "url" : "text"} className={input} /></label>)}
        {textAreas.map(([key,label]) => <label key={key} className="text-sm">{label}<textarea name={key} rows={key.startsWith("biography") ? 5 : 3} className={input} /></label>)}
      </div>
      {state.message && <p role="status" className="text-sm text-zinc-300">{state.message}</p>}
      <button disabled={pending} className="rounded bg-indigo-600 px-4 py-2 font-medium disabled:opacity-50">{pending ? "Capturing…" : "Stage fields for review"}</button>
    </form>
  </div>;
}
