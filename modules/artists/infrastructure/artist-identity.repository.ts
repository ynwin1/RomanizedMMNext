import connectDB from "@/infrastructure/database/mongodb";
import Artist from "./artist.model";
import type { ArtistIdentity } from "../application/artist-identity";

const IDENTITY_LIMIT = 10_000;

/** Project only identities; never guess after a truncated catalogue read. */
export async function listArtistIdentities(): Promise<ArtistIdentity[]> {
  await connectDB();
  const rows = await Artist.find({ mergedInto: null }).sort({ name: 1, _id: 1 }).limit(IDENTITY_LIMIT + 1)
    .select("name nameMy aliases slug").maxTimeMS(10_000).lean();
  if (rows.length > IDENTITY_LIMIT) throw new Error("Artist identity lookup exceeded its safety limit.");
  return rows.map(row => ({ id: String(row._id), name: row.name, slug: row.slug, nameMy: row.nameMy, aliases: row.aliases }));
}
