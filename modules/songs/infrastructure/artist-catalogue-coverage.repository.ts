import connectDB from "@/infrastructure/database/mongodb";
import { listArtistCatalogueProfiles } from "@/modules/artists";
import { buildArtistCatalogueCoverage } from "../application/artist-catalogue-coverage";
import type { SongSummary } from "../application/song.dto";
import Song from "./song.model";

const COVERAGE_LIMIT = 10_000;

export async function listArtistCatalogueCoverage() {
  await connectDB();
  const [profiles, songs] = await Promise.all([
    listArtistCatalogueProfiles(),
    Song.find({}).select("mmid songName artistName -_id").limit(COVERAGE_LIMIT + 1).maxTimeMS(10_000).lean(),
  ]);
  if (songs.length > COVERAGE_LIMIT) throw new Error("Artist directory song coverage limit exceeded.");
  return buildArtistCatalogueCoverage(profiles, songs as SongSummary[]);
}
