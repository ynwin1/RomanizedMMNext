import connectDB from "@/infrastructure/database/mongodb";
import Song from "./song.model";

/** Minimal admin-only snapshot; never loads lyric or audio data. */
export async function listSongsForArtistHealth(limit: number) {
  await connectDB();
  return Song.find({}).sort({ _id: 1 }).limit(limit)
    .select("mmid songName artistName -_id").maxTimeMS(10_000).lean();
}
