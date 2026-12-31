import type { SongArtist } from "@/modules/songs/domain/song.types";
import { metadataText } from "@/app/lib/seo-text";

const ORIGIN = "https://www.romanizedmm.com";
const BURMESE = /[\u1000-\u109f\uaa60-\uaa7f]/u;

export interface SongSeoInput {
  mmid: number;
  songName: string;
  artistName: SongArtist[];
  about?: string;
  burmese?: string;
  genre?: string;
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
  const slug = romanized.replace(/\s/g, "");
  const url = (language: string) => `${ORIGIN}/${language}/song/${encodeURIComponent(slug)}/${input.mmid}`;
  const canonical = url(locale);
  const alternateLanguages = { en: url("en"), my: url("my") };
  const recording = {
    "@context": "https://schema.org",
    "@type": "MusicRecording",
    name: names,
    alternateName: [romanized, burmese].filter(Boolean),
    byArtist: artists.map(name => ({ "@type": "MusicGroup", name })),
    ...(input.albumName ? { inAlbum: { "@type": "MusicAlbum", name: input.albumName } } : {}),
    ...(input.genre ? { genre: input.genre } : {}),
    ...(input.about ? { description: input.about } : {}),
    url: canonical,
    sameAs: [input.youtubeLink?.[0], input.spotifyLink, input.appleMusicLink].filter(Boolean),
  };
  return { title, description, canonical, alternateLanguages, recording, names };
}

export function jsonLdScriptValue(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
