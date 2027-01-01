import type { ArtistIdentity } from "../../artists/application/artist-identity";
import { artistIdentityNames, normalizeArtistName } from "../../artists/domain/artist-name";
import type { SongArtist } from "../domain/song.types";
import type { SongSummary } from "./song.dto";

export type DiscographyProfile = ArtistIdentity & { songs: number[] };
export type ArtistCollaborator = { id: string; slug: string; name: string; songs: number };
export type ArtistDiscography = {
  songs: Array<SongSummary & { coArtists: string[] }>;
  collaborators: ArtistCollaborator[];
  collaborationSongs: number;
};

export function validCredit(value: SongArtist): boolean {
  return !!value && typeof value === "object" && typeof value.name === "string" && !!value.name.trim() &&
    (value.slug == null || typeof value.slug === "string") && (value.artistId == null || typeof value.artistId === "string");
}

export function knownCredit(artist: ArtistIdentity, credit: SongArtist) {
  return artistIdentityNames(artist).includes(normalizeArtistName(credit.name));
}

/** ID + slug agree even when an artist's preferred name later changes.
 * Legacy slug-only credits require exact known spelling; no fuzzy matches. */
export function explicitCredit(artist: ArtistIdentity, credit: SongArtist, names?: ReadonlyMap<string, ReadonlySet<string>>): boolean {
  const knownOwners = names?.get(normalizeArtistName(credit.name));
  // A coherent ID/slug can survive a rename, but a credit known solely as another
  // artist's name is contradictory evidence and must be reviewed.
  if (knownOwners?.size && !knownOwners.has(artist.id)) return false;
  if (credit.artistId) return credit.artistId === artist.id &&
    (credit.slug ? credit.slug === artist.slug : knownCredit(artist, credit));
  return credit.slug === artist.slug && knownCredit(artist, credit);
}

export function buildArtistNameIdentityIndex(identities: readonly ArtistIdentity[]) {
  const names = new Map<string, Set<string>>();
  for (const artist of identities) for (const name of artistIdentityNames(artist)) {
    const ids = names.get(name) ?? new Set<string>();
    ids.add(artist.id); names.set(name, ids);
  }
  return names;
}

/** Never use stale reverse lists as proof. A legacy name-only credit is included
 * only if the artist explicitly lists the song and the known name is unique. */
export function buildArtistDiscography(profile: DiscographyProfile, candidates: readonly SongSummary[],
  identities: readonly ArtistIdentity[]): ArtistDiscography {
  const reverse = new Set(profile.songs.filter(mmid => Number.isSafeInteger(mmid) && mmid > 0));
  const active = identities.filter(artist => artist.id !== profile.id && /^[a-f0-9]{24}$/i.test(artist.id) &&
    typeof artist.name === "string" && !!artist.name.trim() && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(artist.slug));
  const names = buildArtistNameIdentityIndex([profile, ...active]);
  const matchesOwn = (credit: SongArtist, mmid: number) => explicitCredit(profile, credit, names) ||
    (!credit.artistId && !credit.slug && reverse.has(mmid) && knownCredit(profile, credit) &&
      names.get(normalizeArtistName(credit.name))?.size === 1);

  const byId = new Map(active.map(artist => [artist.id, artist]));
  const bySlug = new Map(active.map(artist => [artist.slug, artist]));
  const collaborators = new Map<string, ArtistCollaborator>();
  const songs: ArtistDiscography["songs"] = [];
  const seen = new Set<number>();
  let collaborationSongs = 0;
  for (const song of candidates) {
    if (!Number.isSafeInteger(song.mmid) || song.mmid <= 0 || !song.songName?.trim() || seen.has(song.mmid) ||
        !Array.isArray(song.artistName) || !song.artistName.some(credit => validCredit(credit) && matchesOwn(credit, song.mmid))) continue;
    seen.add(song.mmid);
    const coArtists = new Set<string>(), songPeers = new Set<string>();
    for (const credit of song.artistName) {
      if (!validCredit(credit) || matchesOwn(credit, song.mmid) || credit.artistId === profile.id || credit.slug === profile.slug) continue;
      if (typeof credit.name === "string" && credit.name.trim()) coArtists.add(credit.name);
      const peer = credit.artistId ? byId.get(credit.artistId) : credit.slug ? bySlug.get(credit.slug) : undefined;
      if (!peer || !explicitCredit(peer, credit, names) || songPeers.has(peer.id)) continue;
      songPeers.add(peer.id);
      const prior = collaborators.get(peer.id);
      collaborators.set(peer.id, { id: peer.id, name: peer.name, slug: peer.slug, songs: (prior?.songs ?? 0) + 1 });
    }
    if (coArtists.size) collaborationSongs++;
    songs.push({ ...song, coArtists: [...coArtists] });
  }
  songs.sort((a, b) => a.songName.localeCompare(b.songName) || a.mmid - b.mmid);
  return {
    songs, collaborationSongs,
    collaborators: [...collaborators.values()].sort((a, b) => b.songs - a.songs || a.name.localeCompare(b.name) || a.slug.localeCompare(b.slug)),
  };
}
