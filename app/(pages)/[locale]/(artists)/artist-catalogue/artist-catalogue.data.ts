import { cache } from "react";
import { listArtistCatalogueCoverage, type ArtistCatalogueOptions } from "@/modules/songs";
import { filterArtistCatalogue } from "@/modules/songs/application/artist-catalogue-coverage";

// The metadata and page share one bounded projection per render.
const coverage = cache(() => listArtistCatalogueCoverage());
export async function getCatalogue(options: ArtistCatalogueOptions) {
  return filterArtistCatalogue(await coverage(), options);
}
