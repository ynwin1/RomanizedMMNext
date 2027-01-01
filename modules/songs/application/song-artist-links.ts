import type { ArtistIdentity } from "../../artists/application/artist-identity";
import type { SongArtist } from "../domain/song.types";
import { SongArtistResolutionError } from "./song-write.error";
import { resolveSongArtistCredits } from "./song-artist-resolution";

export function collectLinkedArtistIds(credits: readonly SongArtist[]): string[] {
  return [...new Set(credits.flatMap(credit => credit.artistId && /^[a-f0-9]{24}$/i.test(credit.artistId) ? [credit.artistId] : []))];
}

/** Revalidate resolved identities on the transaction snapshot. Never delete inferred legacy links. */
export function planArtistSongLinks<T extends ArtistIdentity>(
  previous: readonly SongArtist[], next: readonly SongArtist[], profiles: readonly T[],
) {
  if (next.some(credit => !credit.artistId || !credit.slug)) throw new SongArtistResolutionError();
  const credits = resolveSongArtistCredits(next, profiles);
  const nextIds = new Set(collectLinkedArtistIds(credits));
  const byId = new Map(profiles.map(profile => [profile.id, profile]));
  const add = [...nextIds].map(id => byId.get(id)!);
  const remove = previous.flatMap(credit => {
    if (!credit.artistId || nextIds.has(credit.artistId)) return [];
    const profile = byId.get(credit.artistId);
    return profile && profile.slug === credit.slug ? [profile] : [];
  }).filter((profile, index, all) => all.findIndex(item => item.id === profile.id) === index);
  return { credits, add, remove };
}
