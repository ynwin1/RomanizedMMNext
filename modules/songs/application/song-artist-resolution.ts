import type { SongArtist } from "../domain/song.types";
import { artistIdentityNames, normalizeArtistName } from "../../artists/domain/artist-name";
import type { ArtistIdentity } from "../../artists/application/artist-identity";
import { SongArtistResolutionError } from "./song-write.error";

export type ResolveSongArtists = (credits: readonly SongArtist[]) => Promise<SongArtist[]>;

export function sameArtistCredits(a: readonly SongArtist[], b: readonly SongArtist[]): boolean {
  return a.length === b.length && a.every((credit, i) =>
    credit.name === b[i].name && (credit.slug || undefined) === (b[i].slug || undefined) &&
    (credit.artistId || undefined) === (b[i].artistId || undefined));
}

/** Explicit links must be coherent. An omitted slug can only match one exact known name. */
export function resolveSongArtistCredits(credits: readonly SongArtist[], artists: readonly ArtistIdentity[]): SongArtist[] {
  const seen = new Set<string>();
  return credits.map(credit => {
    const name = normalizeArtistName(credit.name);
    const candidates = credit.slug
      ? artists.filter(artist => artist.slug === credit.slug)
      : credit.artistId
        ? artists.filter(artist => artist.id === credit.artistId)
        : artists.filter(artist => artistIdentityNames(artist).includes(name));
    if (candidates.length !== 1) throw new SongArtistResolutionError(
      `Select or create the correct artist profile for "${credit.name}".`);
    const artist = candidates[0];
    if (!artistIdentityNames(artist).includes(name) || (credit.artistId && credit.artistId !== artist.id) ||
        !/^[a-f0-9]{24}$/i.test(artist.id) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(artist.slug)) {
      throw new SongArtistResolutionError(`The selected profile does not match "${credit.name}". Select a matching profile or review its aliases.`);
    }
    if (seen.has(artist.id)) throw new SongArtistResolutionError(`"${credit.name}" is already credited on this song.`);
    seen.add(artist.id);
    return { name: credit.name, slug: artist.slug, artistId: artist.id };
  });
}
