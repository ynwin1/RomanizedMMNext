import type { SongArtist } from "@/modules/songs/domain/song.types";
import { metadataText } from "@/app/lib/seo-text";

import { artistPath, localizedAlternates, localizedUrl, songPath } from "@/app/lib/seo-urls";
import { artistEntityId, entityReference, httpsUrl, pageEntity, recordingId, recordingIdentityLinks, structuredGraph } from "@/app/lib/structured-data";
const BURMESE = /[\u1000-\u109f\uaa60-\uaa7f]/u;

export interface SongSeoInput {
  mmid: number;
  songName: string;
  artistName: SongArtist[];
  about?: string;
  burmese?: string;
  genre?: string;
  imageLink?: string;
  albumName?: string;
  spotifyLink?: string;
  appleMusicLink?: string;
  youtubeLink?: string[];
}

export function songSeo(input: SongSeoInput, locale: string) {
  const splitAt = input.songName.indexOf("(");
  const romanized = (splitAt === -1 ? input.songName : input.songName.slice(0, splitAt)).trim();
  const alternate = splitAt === -1 ? "" : input.songName.slice(splitAt + 1).replace(/\)\s*$/, "").trim();
  const burmese = BURMESE.test(alternate) ? alternate : "";
  const names = burmese ? `${burmese} (${romanized})` : romanized;
  const artists = input.artistName.map(artist => artist.name).filter(Boolean);
  const artistText = artists.map(artist => artist.replace(/\s+/g, " ").trim()).filter(Boolean).join(", ");
  const isBurmese = locale === "my";
  const displayName = !isBurmese && burmese ? `${romanized} (${burmese})` : names;
  const artistSuffix = artistText ? ` – ${artistText}` : "";
  const lyricsLabel = isBurmese ? "သီချင်းစာသား" : "Lyrics";
  const conciseTitle = `${displayName} ${lyricsLabel}${artistSuffix}`;
  const meaningTitle = `${displayName} Lyrics & Meaning${artistSuffix}`;
  // Prefer the complete song/artist identity over a fixed title length.
  // Add the meaning cue when it fits alongside the site's title suffix.
  const title = !isBurmese && meaningTitle.length + " | RomanizedMM".length <= 65
    ? meaningTitle : conciseTitle;
  const identity = `${displayName}${artistText ? `${isBurmese ? " - " : " by "}${artistText}` : ""}`;
  const feature = isBurmese
    ? "မြန်မာသီချင်းစာသား၊ မြန်းဂလစ်ရှ် အသံထွက်နှင့် အင်္ဂလိပ်ဘာသာပြန် အဓိပ္ပာယ်ကို ဖတ်ရှုပါ။"
    : "Read the Burmese lyrics, romanized pronunciation and English meaning.";
  const separator = isBurmese ? "။ " : ". ";
  const description = metadataText(identity, 160 - feature.length - separator.length) + separator + feature;
  const { canonical, languages: alternateLanguages } = localizedAlternates(songPath(input.songName, input.mmid), locale);
  const id = recordingId(input.songName, input.mmid);
  const collaborators = new Map<string, { name: string; "@id"?: string; url?: string }>();
  for (const artist of input.artistName) {
    const name = artist.name?.trim();
    const slug = artist.slug?.trim();
    if (!name) continue;
    const key = slug ? `slug:${slug}` : `name:${name.toLowerCase()}`;
    if (!collaborators.has(key)) {
      // A credit alone does not establish whether the performer is a person or a group.
      collaborators.set(key, slug
        ? { name, "@id": artistEntityId(slug), url: localizedUrl(locale, artistPath(slug)) }
        : { name });
    }
  }
  const image = httpsUrl(input.imageLink);
  const identityLinks = recordingIdentityLinks(input.spotifyLink, input.appleMusicLink);
  const recording = {
    "@context": "https://schema.org",
    "@type": "MusicRecording",
    "@id": id,
    mainEntityOfPage: entityReference(`${canonical}#webpage`),
    name: names,
    alternateName: [romanized, burmese].filter(Boolean),
    ...(collaborators.size ? { byArtist: [...collaborators.values()] } : {}),
    ...(image ? { image } : {}),
    ...(input.albumName ? { inAlbum: { "@type": "MusicAlbum", name: input.albumName } } : {}),
    ...(input.genre ? { genre: input.genre } : {}),
    ...(input.about ? { description: input.about } : {}),
    url: canonical,
    ...(identityLinks.length ? { sameAs: identityLinks } : {}),
  };
  const graph = structuredGraph(pageEntity(canonical, locale, title, description, id), recording);
  return { title, description, canonical, alternateLanguages, recording, names, graph };
}

export function jsonLdScriptValue(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
