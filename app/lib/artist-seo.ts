import type { ArtistEntity } from "@/modules/artists/domain/artist.types";
import { jsonLdScriptValue } from "@/app/lib/song-seo";
import { metadataText } from "@/app/lib/seo-text";

const ORIGIN = "https://www.romanizedmm.com";

export function artistSeo(artist: ArtistEntity, locale: string) {
  const url = (lang: string) => `${ORIGIN}/${lang}/artist/${encodeURIComponent(artist.slug)}`;
  const canonical = url(locale);
  const isBurmese = locale === "my";
  const bio = (isBurmese ? artist.biographyMy : artist.biography)?.trim();
  const intro = isBurmese
    ? `${artist.name} ၏ သီချင်းများနှင့် သီချင်းစာသားများကို ရှာဖွေဖတ်ရှုပါ။`
    : `Explore songs and lyrics by ${artist.name}.`;
  const description = metadataText(bio ? `${intro} ${bio}` : intro);
  const socials = artist.socials
    ? [artist.socials.facebook, artist.socials.instagram, artist.socials.youtube, artist.socials.spotify, artist.socials.appleMusic]
      .filter((value): value is string => typeof value === "string" && /^https:\/\//.test(value))
    : [];
  const entity = {
    "@context": "https://schema.org",
    "@type": artist.type?.toLowerCase() === "band" ? "MusicGroup" : "Person",
    "@id": `${url("en")}#artist`,
    name: artist.name,
    url: canonical,
    ...(artist.biography ? { description: artist.biography } : {}),
    ...(artist.imageLink ? { image: artist.imageLink } : {}),
    ...(artist.musicGenre?.length ? { genre: artist.musicGenre } : {}),
    ...(socials.length ? { sameAs: socials } : {}),
  };
  return {
    title: isBurmese ? `${artist.name} သီချင်းများ` : `${artist.name} Songs & Lyrics`,
    description,
    canonical,
    alternateLanguages: { en: url("en"), my: url("my") },
    entity,
  };
}

export { jsonLdScriptValue };
