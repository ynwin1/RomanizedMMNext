export type CatalogueKind = "songs" | "artists";
export type CatalogueParams = { page?: string | string[]; limit?: string | string[] | number; q?: string | string[]; sort?: string | string[]; coverage?: string | string[]; type?: string | string[] };

// The browser, the catalogue results and their metadata use the same defaults.
export const DEFAULT_CATALOGUE_LIMIT = 10;

function first(value: string | string[] | number | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export function parseCatalogueParams(kind: CatalogueKind, params: CatalogueParams) {
  const rawPage = Number(first(params.page));
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 && rawPage <= 100_000 ? rawPage : 1;
  const rawLimit = Number(first(params.limit)) || DEFAULT_CATALOGUE_LIMIT;
  const limit = kind === "songs"
    ? Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.floor(rawLimit))) : DEFAULT_CATALOGUE_LIMIT
    : [10, 20, 30, 40, 50].includes(rawLimit) ? rawLimit : DEFAULT_CATALOGUE_LIMIT;
  const q = String(first(params.q) ?? "").trim().slice(0, 100);
  return { page, limit, q };
}

export function isIndexableCatalogueView(params: ReturnType<typeof parseCatalogueParams>) {
  return params.limit === DEFAULT_CATALOGUE_LIMIT && !params.q;
}



export function parseArtistCatalogueOptions(raw: CatalogueParams) {
  const base = parseCatalogueParams("artists", raw);
  const sort = first(raw.sort) === "songs" ? "songs" as const : "name" as const;
  const requestedCoverage = first(raw.coverage);
  const coverage: "all" | "with-songs" | "without-songs" = requestedCoverage === "with-songs" || requestedCoverage === "without-songs" ? requestedCoverage : "all" as const;
  const type = String(first(raw.type) ?? "").trim().slice(0, 100);
  return { ...base, sort, coverage, type };
}

export function isIndexableArtistCatalogueView(options: ReturnType<typeof parseArtistCatalogueOptions>) {
  return isIndexableCatalogueView(options) && options.sort === "name" && options.coverage === "all" && !options.type;
}
