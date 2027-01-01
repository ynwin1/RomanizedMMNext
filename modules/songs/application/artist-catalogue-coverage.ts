import type { ArtistCatalogueProfile } from "../../artists/application/artist.dto";
import { artistIdentityNames, normalizeArtistName } from "../../artists/domain/artist-name";
import type { SongSummary } from "./song.dto";
import { buildArtistNameIdentityIndex, explicitCredit, knownCredit, validCredit } from "./artist-discography";

export type ArtistCatalogueEntry = {
  name: string; nameMy?: string; aliases?: string[]; slug: string; imageLink?: string;
  type?: string; musicGenre: string[]; songCount: number;
  songPreview: Array<Pick<SongSummary, "mmid" | "songName">>;
};
export type ArtistCatalogueOptions = {
  page: number; limit: number; q: string; sort: "name" | "songs"; coverage: "all" | "with-songs" | "without-songs"; type: string;
};

/** One pass through projected credits, sharing the profile-discography identity rules.
 * No per-artist song query, fuzzy matching or assumptions from a reverse-only list. */
export function buildArtistCatalogueCoverage(profiles: readonly ArtistCatalogueProfile[], songs: readonly SongSummary[]): ArtistCatalogueEntry[] {
  const active = profiles.filter(artist => /^[a-f0-9]{24}$/i.test(artist.id) && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(artist.slug) && typeof artist.name === "string" && !!artist.name.trim());
  const byId = new Map(active.map(artist => [artist.id, artist]));
  const bySlug = new Map(active.map(artist => [artist.slug, artist]));
  const names = buildArtistNameIdentityIndex(active);
  const reverse = new Map(active.map(artist => [artist.id, new Set(artist.songs)]));
  const byArtist = new Map<string, Map<number, Pick<SongSummary, "mmid" | "songName">>>();
  for (const song of songs) {
    if (!Number.isSafeInteger(song.mmid) || song.mmid <= 0 || !song.songName?.trim() || !Array.isArray(song.artistName)) continue;
    for (const credit of song.artistName) {
      if (!validCredit(credit)) continue;
      let profile: ArtistCatalogueProfile | undefined;
      if (credit.artistId || credit.slug) {
        profile = credit.artistId ? byId.get(credit.artistId) : bySlug.get(credit.slug!);
        if (!profile || !explicitCredit(profile, credit, names)) continue;
      } else {
        const matches = names.get(normalizeArtistName(credit.name));
        if (matches?.size !== 1) continue;
        const id = [...matches][0];
        profile = byId.get(id);
        if (!profile || !reverse.get(id)?.has(song.mmid) || !knownCredit(profile, credit)) continue;
      }
      const records = byArtist.get(profile.id) ?? new Map();
      records.set(song.mmid, { mmid: song.mmid, songName: song.songName });
      byArtist.set(profile.id, records);
    }
  }
  return active.map(artist => {
    const records = [...(byArtist.get(artist.id)?.values() ?? [])];
    records.sort((a,b) => a.songName.localeCompare(b.songName) || a.mmid - b.mmid);
    return { name: artist.name, nameMy: artist.nameMy, aliases: artist.aliases, slug: artist.slug, imageLink: artist.imageLink,
      type: artist.type, musicGenre: artist.musicGenre, songCount: records.length, songPreview: records.slice(0, 5) };
  });
}

export function filterArtistCatalogue(entries: readonly ArtistCatalogueEntry[], options: ArtistCatalogueOptions) {
  const query = normalizeArtistName(options.q), selectedType = normalizeArtistName(options.type);
  const types = [...new Set(entries.flatMap(artist => typeof artist.type === "string" && artist.type.trim() ? [artist.type] : []))].sort((a,b) => a.localeCompare(b));
  const matches = entries.filter(artist =>
    (!query || [...artistIdentityNames(artist), normalizeArtistName(artist.slug)].some(name => name.includes(query))) &&
    (!selectedType || normalizeArtistName(artist.type) === selectedType) &&
    (options.coverage === "all" || (options.coverage === "with-songs" ? artist.songCount > 0 : artist.songCount === 0)));
  matches.sort((a,b) => (options.sort === "songs" ? b.songCount - a.songCount : 0) || a.name.localeCompare(b.name) || a.slug.localeCompare(b.slug));
  const totalPages = Math.max(1, Math.ceil(matches.length / options.limit));
  return { artists: matches.slice((options.page - 1) * options.limit, options.page * options.limit),
    totalPages, totalArtists: entries.length, matchingArtists: matches.length,
    artistsWithSongs: entries.filter(artist => artist.songCount > 0).length, types };
}
