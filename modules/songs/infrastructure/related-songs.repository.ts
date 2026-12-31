import connectDB from "@/infrastructure/database/mongodb";
import Song from "./song.model";
import type { SongArtist } from "../domain/song.types";
import type { SongCatalogueRecord } from "../application/song.dto";
import { RELATED_SONG_LIMIT, relatedSongFilter } from "../application/related-songs";

export async function findRelatedSongs(
  artists: readonly SongArtist[],
  currentSongId: number,
): Promise<SongCatalogueRecord[]> {
  const filter = relatedSongFilter(artists, currentSongId);
  if (!filter) return [];
  await connectDB();
  // One bounded read, deterministic ordering and no lyrics payload. The unique
  // mmid index ensures a collaboration cannot appear multiple times.
  return Song.find(filter)
    .sort({ mmid: -1 })
    .limit(RELATED_SONG_LIMIT)
    .select("mmid songName artistName imageLink -_id")
    .maxTimeMS(2000)
    .lean();
}
