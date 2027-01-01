import connectDB from "@/infrastructure/database/mongodb";
import Artist from "./artist.model";

/** Minimal admin-only snapshot; no population, writes or external I/O. */
export async function listArtistsForHealth(limit: number) {
  await connectDB();
  const rows = await Artist.find({ mergedInto: null }).sort({ _id: 1 }).limit(limit)
    .select("name nameMy aliases slug imageLink biography biographyMy type musicGenre socials songs __v")
    .maxTimeMS(10_000).lean();
  return rows.map(row => ({ ...row, id: String(row._id), revision: row.__v ?? 0 }));
}
