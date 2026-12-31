import type { SongArtist } from "../domain/song.types";
import { literalSearch } from "@/shared/literal-search";

export const RELATED_SONG_LIMIT = 4;

// Match a resolved artist by canonical slug. A same-name legacy credit may
// match only if it has no slug; a conflicting explicit slug is not equivalent.
// Unresolved credits have no stronger identity than an exact name.
export function relatedSongFilter(artists: readonly SongArtist[], currentSongId: number) {
  if (!Number.isSafeInteger(currentSongId) || currentSongId <= 0) return null;
  const slugs = new Set<string>();
  const legacyNames = new Set<string>();
  const unresolvedNames = new Set<string>();
  for (const artist of artists) {
    const slug = artist.slug?.trim();
    const name = artist.name?.trim();
    if (slug) {
      slugs.add(slug);
      if (name) legacyNames.add(name);
    } else if (name) {
      unresolvedNames.add(name);
    }
  }
  const exactNames = (names: Set<string>) =>
    Array.from(names, name => new RegExp(`^${literalSearch(name).source}$`, "i"));
  const matches = [
    ...(slugs.size ? [{ "artistName.slug": { $in: [...slugs] } }] : []),
    ...(legacyNames.size ? [{ artistName: { $elemMatch: {
      name: { $in: exactNames(legacyNames) }, slug: { $in: [null, ""] },
    } } }] : []),
    ...(unresolvedNames.size ? [{ "artistName.name": { $in: exactNames(unresolvedNames) } }] : []),
  ];
  return matches.length ? {
    mmid: { $ne: currentSongId },
    $or: matches,
  } : null;
}
