export const SITE_ORIGIN = "https://www.romanizedmm.com";
export const SEO_LOCALES = ["en", "my"] as const;

export function seoLocale(locale: string): "en" | "my" {
  return locale === "my" ? "my" : "en";
}

export function localizedUrl(locale: string, path: string): string {
  return `${SITE_ORIGIN}/${seoLocale(locale)}${path}`;
}

export function localizedAlternates(path: string, locale: string) {
  return {
    canonical: localizedUrl(locale, path),
    languages: { en: localizedUrl("en", path), my: localizedUrl("my", path) },
  };
}

/** Keep existing public song slugs stable and encode only the dynamic segment. */
export function songPath(songName: string, mmid: number | string): string {
  const slug = songName.split("(")[0].trim().replace(/\s/g, "");
  return `/song/${encodeURIComponent(slug || "song")}/${mmid}`;
}

export function artistPath(slug: string): string {
  return `/artist/${encodeURIComponent(slug)}`;
}
