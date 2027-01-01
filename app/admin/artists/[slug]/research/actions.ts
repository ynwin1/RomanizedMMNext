"use server";

import { requireAdmin } from "@/infrastructure/auth";
import { logger } from "@/infrastructure/logging/logger";
import { revalidatePath } from "next/cache";
import { artistService, artistResearchService, ArtistSlugSchema, buildSpotifyArtistResearch,
  flattenArtistResearchValues } from "@/modules/artists";
import { fetchSpotifyArtistMetadata, parseSpotifyArtistId, fetchSpotifyTrackArtistCandidates } from "@/integrations/spotify/spotify-artist-metadata";
import { parseSpotifyTrackId } from "@/integrations/spotify/spotify-metadata";
import { listArtistSpotifyTrackEvidence } from "@/modules/songs";
import { artistIdentityNames, normalizeArtistName } from "@/modules/artists/domain/artist-name";
import { researchFormValues, researchSourceFromForm } from "./research-form.data";

type State = { message?: string; ok?: boolean };
const refreshed = (slug: string) => revalidatePath("/admin/artists/" + encodeURIComponent(slug) + "/research");

export async function stageArtistResearchAction(slug: string, _previous: State, form: FormData): Promise<State> {
  const principal = await requireAdmin();
  try {
    const parsed = ArtistSlugSchema.parse(slug);
    const records = await artistResearchService.stage(parsed, {
      values: researchFormValues(form),
      source: researchSourceFromForm(form),
    }, principal.userId);
    refreshed(parsed);
    return { ok: true, message: `${records.length} field suggestions captured (including any previously captured duplicates). Nothing was published.` };
  } catch (error) {
    logger.error("Artist research capture failed", error);
    return { message: "Could not complete capture. Check the field values and source details, then retry; already captured suggestions are deduplicated." };
  }
}

export async function stageSpotifyArtistResearchAction(slug: string, _previous: State, form: FormData): Promise<State> {
  const principal = await requireAdmin();
  const raw = form.get("spotifyProfile");
  if (form.get("confirmed") !== "on" || typeof raw !== "string" || raw.length > 2048 || !parseSpotifyArtistId(raw)) {
    return { message: "Enter a Spotify artist profile URL and confirm the artist's identity first." };
  }
  const clientId = process.env.SPOTIFY_CLIENT_ID, clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!clientId || !clientSecret) return { message: "Configure SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET on the server." };
  try {
    const parsed = ArtistSlugSchema.parse(slug);
    const artist = await artistService.getArtistForEdit(parsed);
    if (artist.mergedInto) return { message: "Select an active artist, not an archived profile." };
    const existing = artist.socials?.spotify;
    if (existing && parseSpotifyArtistId(existing) !== parseSpotifyArtistId(raw)) return { message: "A different Spotify profile is already recorded. Review the existing link manually before researching another profile." };
    const metadata = await fetchSpotifyArtistMetadata(raw, { clientId, clientSecret });
    const result = buildSpotifyArtistResearch(artist, metadata);
    if (!result.matched) return { message: result.message };
    if (!flattenArtistResearchValues(result.values).length) return { ok: true, message: "No missing supported fields were found on this Spotify profile. Existing data was not changed." };
    const records = await artistResearchService.stage(parsed, {
      values: result.values, source: { kind: "platform", url: metadata.url, notes: "Spotify artist profile metadata returned for " + metadata.name },
    }, principal.userId);
    refreshed(parsed);
    return { ok: true, message: `${records.length} Spotify field suggestions captured. Review before publishing; existing profile data is unchanged.` };
  } catch (error) {
    logger.error("Spotify artist research failed", error);
    return { message: "Spotify research could not complete. Check the profile URL and server credentials, then retry." };
  }
}


type CandidateState = State & { candidates?: Array<{ artistId: string; name: string; url: string; tracks: string[] }> };

export async function findSpotifyArtistCandidatesAction(slug: string, _previous: CandidateState, _form: FormData): Promise<CandidateState> {
  await requireAdmin();
  const clientId = process.env.SPOTIFY_CLIENT_ID, clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!clientId || !clientSecret) return { message: "Configure Spotify server credentials first." };
  try {
    const artist = await artistService.getArtistForEdit(ArtistSlugSchema.parse(slug));
    if (artist.mergedInto) return { message: "Choose an active artist." };
    const evidence = await listArtistSpotifyTrackEvidence(artist);
    const tracks = new Map<string, string>();
    for (const song of evidence) {
      const id = parseSpotifyTrackId(song.trackId || song.trackUrl || "");
      if (id && !tracks.has(id)) tracks.set(id, song.songName);
      if (tracks.size === 3) break;
    }
    if (!tracks.size) return { message: "No valid Spotify track IDs were found on linked catalogue songs." };
    const result = await fetchSpotifyTrackArtistCandidates([...tracks.keys()], { clientId, clientSecret });
    const identities = artistIdentityNames(artist);
    const candidates = new Map<string, { artistId: string; name: string; url: string; tracks: string[] }>();
    for (const candidate of result.candidates) {
      if (!identities.includes(normalizeArtistName(candidate.name))) continue;
      const prior = candidates.get(candidate.artistId);
      const title = tracks.get(candidate.trackId);
      if (!title) continue;
      candidates.set(candidate.artistId, { artistId: candidate.artistId, name: candidate.name, url: candidate.url,
        tracks: [...new Set([...(prior?.tracks ?? []), title])] });
    }
    return { ok: true, candidates: [...candidates.values()], message: `${candidates.size} exact-name candidate(s) from ${tracks.size - result.failedTracks} of ${tracks.size} track lookups. Confirm the correct identity before staging any details.` };
  } catch (error) {
    logger.error("Spotify track-based artist research failed", error);
    return { message: "Unable to look up artist candidates. Try again shortly." };
  }
}
