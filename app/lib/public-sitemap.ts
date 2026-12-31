import type { MetadataRoute } from "next";
import type { SitemapSongRecord } from "@/modules/songs/application/song.dto";
import { SEO_LOCALES, localizedAlternates, songPath, artistPath } from "@/app/lib/seo-urls";

export interface SitemapArtistRecord { slug: string }

const LANDING_PATHS = ["", "/about", "/song-catalogue", "/song-request", "/artist-catalogue", "/playlists"] as const;

/** Only canonical landing and detail URLs, not state-only query variants. */
export function buildPublicSitemap(songs: SitemapSongRecord[], artists: SitemapArtistRecord[] = []): MetadataRoute.Sitemap {
  const routes: MetadataRoute.Sitemap = [];
  const add = (path: string, locale: string, updatedAt?: Date) => {
    const { canonical, languages } = localizedAlternates(path, locale);
    routes.push({ url: canonical, alternates: { languages }, ...(updatedAt ? { lastModified: updatedAt } : {}) });
  };
  for (const locale of SEO_LOCALES) for (const path of LANDING_PATHS) add(path, locale);

  const seen = new Set<number>();
  for (const song of songs) {
    if (!Number.isSafeInteger(song.mmid) || song.mmid <= 0 || seen.has(song.mmid) || !song.songName?.trim()) continue;
    seen.add(song.mmid);
    const path = songPath(song.songName, song.mmid);
    const updatedAt = song.updatedAt instanceof Date && !Number.isNaN(song.updatedAt.getTime()) && song.updatedAt.getTime() <= Date.now()
      ? song.updatedAt : undefined;
    for (const locale of SEO_LOCALES) add(path, locale, updatedAt);
  }
  const artistSlugs = new Set<string>();
  for (const artist of artists) {
    const slug = artist.slug?.trim();
    if (!slug || artistSlugs.has(slug)) continue;
    artistSlugs.add(slug);
    for (const locale of SEO_LOCALES) add(artistPath(slug), locale);
  }
  return routes;
}

/** Never publish a partial sitemap when a source is temporarily unavailable. */
export async function loadPublicSitemap(
  getSongs: () => Promise<SitemapSongRecord[]>,
  getArtists: (page: number, limit: number) => Promise<{ artists: SitemapArtistRecord[]; totalPages: number }>,
): Promise<MetadataRoute.Sitemap> {
  const songs = await getSongs();
  const limit = 500;
  const first = await getArtists(1, limit);
  if (!Number.isSafeInteger(first.totalPages) || first.totalPages < 0) throw new Error("Invalid artist sitemap page count");
  const artists = [...first.artists];
  for (let page = 2; page <= first.totalPages; page++) {
    const result = await getArtists(page, limit);
    artists.push(...result.artists);
  }
  return buildPublicSitemap(songs, artists);
}
