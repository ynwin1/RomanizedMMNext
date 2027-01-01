import type {ArtistEntity} from "@/modules/artists";

export function artistBiographyForLocale(artist: Pick<ArtistEntity, "biography" | "biographyMy">, locale: string): string {
  const preferred = locale === "my" ? artist.biographyMy : artist.biography;
  return preferred?.trim() || artist.biography?.trim() || "";
}


export function paginateArtistSongs<T extends { songName: string; coArtists: string[] }>(
  songs: readonly T[], query: string, rawPage: string, pageSize = 24,
) {
  const q = query.trim().slice(0, 100);
  const normalized = q.normalize("NFC").toLowerCase();
  const filtered = normalized ? songs.filter(song => [song.songName, ...song.coArtists]
    .some(name => name.normalize("NFC").toLowerCase().includes(normalized))) : songs;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const parsed = Number(rawPage);
  const page = Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, pages) : 1;
  return { q, page, pages, matches: filtered.length, songs: filtered.slice((page - 1) * pageSize, page * pageSize) };
}
