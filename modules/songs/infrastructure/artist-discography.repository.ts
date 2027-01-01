import connectDB from "@/infrastructure/database/mongodb";
import { listArtistIdentities } from "@/modules/artists";
import { buildArtistDiscography, type DiscographyProfile } from "../application/artist-discography";
import type { SongSummary } from "../application/song.dto";
import Song from "./song.model";

const DISCOGRAPHY_LIMIT = 5000;

export async function getArtistDiscography(profile: DiscographyProfile) {
  await connectDB();
  const reverse = [...new Set(profile.songs.filter(mmid => Number.isSafeInteger(mmid) && mmid > 0))];
  if (reverse.length > DISCOGRAPHY_LIMIT) throw new Error("Artist song reference limit exceeded.");
  const [rows, identities] = await Promise.all([
    Song.find({ $or: [
      { "artistName.artistId": profile.id }, { "artistName.slug": profile.slug },
      ...(reverse.length ? [{ mmid: { $in: reverse } }] : []),
    ] }).select("mmid songName artistName imageLink createdAt -_id").limit(DISCOGRAPHY_LIMIT + 1)
      .maxTimeMS(10_000).lean(),
    listArtistIdentities(),
  ]);
  if (rows.length > DISCOGRAPHY_LIMIT) throw new Error("Artist discography exceeded its safety limit.");
  return buildArtistDiscography(profile, rows as SongSummary[], identities);
}

/** Small, projected sample of Spotify-linked songs proven to belong to the profile. */
export async function listArtistSpotifyTrackEvidence(profile: DiscographyProfile) {
  const discography = await getArtistDiscography(profile);
  const mmids = discography.songs.map(song => song.mmid);
  if (!mmids.length) return [];
  const rows = await Song.find({ mmid: { $in: mmids }, $or: [
    { spotifyTrackId: { $type: "string" } }, { spotifyLink: { $type: "string" } },
  ] }).select("mmid songName spotifyTrackId spotifyLink -_id").sort({ mmid: -1 }).limit(10).maxTimeMS(10_000).lean();
  return rows.map(row => ({ mmid: row.mmid, songName: row.songName, trackId: row.spotifyTrackId, trackUrl: row.spotifyLink }));
}
