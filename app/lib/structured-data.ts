import { artistPath, localizedUrl, seoLocale, songPath } from "@/app/lib/seo-urls";

const CONTEXT = "https://schema.org";

export function recordingId(songName: string, mmid: number): string {
  return `${localizedUrl("en", songPath(songName, mmid))}#recording`;
}

export function artistEntityId(slug: string): string {
  return `${localizedUrl("en", artistPath(slug))}#artist`;
}

export function entityReference(id: string) {
  return { "@id": id };
}

export function pageEntity(canonical: string, locale: string, title: string, description: string, mainEntityId: string) {
  return {
    "@type": "WebPage",
    "@id": `${canonical}#webpage`,
    url: canonical,
    name: title,
    description,
    inLanguage: seoLocale(locale),
    mainEntity: entityReference(mainEntityId),
  };
}

/** One JSON-LD context and graph per page; preserve independently usable entity objects. */
export function structuredGraph(...nodes: Record<string, unknown>[]) {
  return {
    "@context": CONTEXT,
    "@graph": nodes.map(({ "@context": _context, ...node }) => node),
  };
}

/** Accept only syntactically valid absolute HTTPS resources, without credentials. */
export function httpsUrl(value?: string): string | undefined {
  const raw = value?.trim();
  if (!raw || !/^https:\/\//i.test(raw) || /[\u0000-\u0020\u007f\\]/u.test(raw)) return undefined;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password && url.hostname
      ? raw : undefined;
  } catch {
    return undefined;
  }
}

export function uniqueHttpsUrls(values: (string | undefined)[]): string[] {
  return [...new Set(values.map(httpsUrl).filter((value): value is string => Boolean(value)))];
}

/** A stored track link is an identity reference, unlike a playlist, album or cover video. */
export function recordingIdentityLinks(spotify?: string, appleMusic?: string): string[] {
  return uniqueHttpsUrls([spotify, appleMusic]).filter(value => {
    const url = new URL(value);
    if (url.hostname === "open.spotify.com") {
      return /^(?:\/intl-[a-z-]+)?\/track\/[a-z0-9]+\/?$/i.test(url.pathname);
    }
    if (url.hostname === "music.apple.com") {
      return /\/song\/(?:[^/]+\/)?\d+\/?$/i.test(url.pathname)
        || (/\/album\/(?:[^/]+\/)?\d+\/?$/i.test(url.pathname) && /^\d+$/.test(url.searchParams.get("i") ?? ""));
    }
    return false;
  });
}

export function artistSchemaType(type?: string): "Person" | "MusicGroup" | "Organization" | "Thing" {
  switch (type?.trim().toLowerCase()) {
    case "singer":
    case "solo": return "Person";
    case "band":
    case "duo":
    case "trio": return "MusicGroup";
    case "studio": return "Organization";
    default: return "Thing";
  }
}
