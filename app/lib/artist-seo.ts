import type { ArtistEntity } from "@/modules/artists/domain/artist.types";
import { jsonLdScriptValue } from "@/app/lib/song-seo";
import { metadataText } from "@/app/lib/seo-text";

import { artistPath, localizedAlternates, localizedUrl, songPath } from "@/app/lib/seo-urls";
import { artistEntityId, artistSchemaType, entityReference, httpsUrl, pageEntity, recordingId, structuredGraph, uniqueHttpsUrls } from "@/app/lib/structured-data";

type ListedSong = { mmid: number; songName: string };

export function artistSeo(artist: ArtistEntity, locale: string, listedSongs: readonly ListedSong[] = []) {
  const path = artistPath(artist.slug);
  const { canonical, languages: alternateLanguages } = localizedAlternates(path, locale);
  const isBurmese = locale === "my";
  const localName = isBurmese && artist.nameMy?.trim() ? artist.nameMy.trim() : artist.name;
  const bio = (isBurmese ? artist.biographyMy : artist.biography)?.trim();
  const intro = isBurmese
    ? `${localName} ၏ သီချင်းများနှင့် သီချင်းစာသားများကို ရှာဖွေဖတ်ရှုပါ။`
    : `Explore songs and lyrics by ${artist.name}.`;
  const description = metadataText(bio ? `${intro} ${bio}` : intro);
  const socials = artist.socials
    ? uniqueHttpsUrls([artist.socials.facebook, artist.socials.instagram, artist.socials.youtube, artist.socials.spotify, artist.socials.appleMusic])
    : [];
  const type = artistSchemaType(artist.type);
  const id = artistEntityId(artist.slug);
  // Match the biography that is actually displayed, including the English fallback.
  const visibleBio = bio || artist.biography?.trim();
  const image = httpsUrl(artist.imageLink);
  const title = isBurmese ? `${localName} သီချင်းများ` : `${artist.name} Songs & Lyrics`;
  const seen = new Set<number>();
  const songs = listedSongs.flatMap(song => {
    if (!Number.isSafeInteger(song.mmid) || song.mmid <= 0 || !song.songName.trim() || seen.has(song.mmid)) return [];
    seen.add(song.mmid);
    return [{
      "@type": "MusicRecording",
      "@id": recordingId(song.songName, song.mmid),
      name: song.songName,
      url: localizedUrl(locale, songPath(song.songName, song.mmid)),
    }];
  });
  const alternateNames = [...new Set([artist.nameMy, ...(artist.aliases ?? [])].filter((name): name is string => typeof name === "string" && !!name.trim()).map(name => name.trim()))].filter(name => name !== artist.name);
  const entity = {
    "@context": "https://schema.org",
    "@type": type,
    "@id": id,
    mainEntityOfPage: entityReference(`${canonical}#webpage`),
    name: artist.name,
    ...(alternateNames.length ? { alternateName: alternateNames } : {}),
    url: canonical,
    ...(visibleBio ? { description: visibleBio } : {}),
    ...(image ? { image } : {}),
    ...(type === "MusicGroup" && artist.musicGenre?.length ? { genre: artist.musicGenre } : {}),
    ...(socials.length ? { sameAs: socials } : {}),
  };
  const graph = structuredGraph({
    ...pageEntity(canonical, locale, title, description, id),
    ...(songs.length ? { mentions: songs } : {}),
  }, entity);
  return {
    title,
    description,
    canonical,
    alternateLanguages,
    entity,
    graph,
  };
}

export { jsonLdScriptValue };
