import type { ArtistEntity } from "../domain/artist.types";
import { artistIdentityNames, normalizeArtistName } from "../domain/artist-name";
import type { ArtistResearchValues } from "./artist-research.validation";

export function buildSpotifyArtistResearch(artist: ArtistEntity, metadata: {
  name: string; url: string; genres: string[]; imageUrl?: string;
}) {
  if (artist.mergedInto) throw new Error("Select an active artist.");
  if (!artistIdentityNames(artist).includes(normalizeArtistName(metadata.name))) {
    return { matched: false as const, message: `Spotify returned "${metadata.name}". Review this identity or add a verified alias before importing.` };
  }
  const values: ArtistResearchValues = {};
  // Do not silently replace existing platform identity or curated data.
  if (!artist.socials?.spotify) values.socials = { spotify: metadata.url };
  if (!artist.musicGenre?.length && metadata.genres.length) values.musicGenre = metadata.genres;
  // Artwork is intentionally not copied from Spotify: a reviewer should capture a
  // permitted artist photo separately, not assume rights from a platform URL.
  return { matched: true as const, values };
}
