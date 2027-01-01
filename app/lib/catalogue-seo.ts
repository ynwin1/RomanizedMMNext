import { publicPageSeo } from "@/app/lib/public-page-seo";
import { parseCatalogueParams, isIndexableCatalogueView, parseArtistCatalogueOptions, isIndexableArtistCatalogueView, type CatalogueKind, type CatalogueParams } from "@/app/lib/catalogue-params";

/** Distinct pages have distinct content, so never canonicalize page 2 to page 1. */
export function catalogueSeo(kind: CatalogueKind, locale: string, raw: CatalogueParams, totalPages?: number) {
  const metadata = publicPageSeo(kind, locale);
  const params = parseCatalogueParams(kind, raw);
  if (!(kind === "artists" ? isIndexableArtistCatalogueView(parseArtistCatalogueOptions(raw)) : isIndexableCatalogueView(params)) || (totalPages !== undefined && params.page > Math.max(1, totalPages))) {
    const { alternates: _alternates, ...rest } = metadata;
    return { ...rest, robots: { index: false, follow: true } };
  }
  if (params.page === 1) return metadata;

  const canonical = `${metadata.alternates.canonical}?page=${params.page}`;
  const suffix = locale === "my" ? ` - စာမျက်နှာ ${params.page}` : ` - Page ${params.page}`;
  const title = metadata.openGraph.title + suffix;
  // Locales may sort the same catalogue differently; do not claim matching
  // hreflang for a slice whose content is not equivalent.
  return { ...metadata, title, alternates: { canonical }, openGraph: { ...metadata.openGraph, title, url: canonical } };
}
