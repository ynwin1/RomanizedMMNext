import type { ClientSession } from "mongoose";
import Song from "./song.model";
import type { SongArtist } from "../domain/song.types";

export async function repairSongArtistCredits(row: {
  mmid: number; revision: number; before: SongArtist[]; after: SongArtist[];
}, actor: string, session: ClientSession) {
  const version = row.revision === 0 ? {$or: [{__v: 0}, {__v: {$exists: false}}]} : {__v: row.revision};
  // Revision guard and exact observed credit contents prevent stale replacement.
  const current = await Song.findOne({mmid: row.mmid, ...version}).select("artistName").session(session).lean();
  const normalize = (credits: readonly SongArtist[]) => credits.map(c => ({
    name: c.name, ...(c.slug ? {slug:c.slug} : {}), ...(c.artistId ? {artistId:c.artistId} : {}),
  }));
  if (!current || (current.artistName ?? []).some(credit => Object.keys(credit).some(key => !["name", "slug", "artistId"].includes(key))) || JSON.stringify(normalize(current.artistName ?? [])) !== JSON.stringify(row.before)) throw new Error("Song credit revision changed");
  const result = await Song.updateOne({mmid: row.mmid, ...version}, {
    $set: {artistName: row.after, updatedBy: actor}, $inc: {__v: 1},
  }, {session, runValidators: true, upsert: false});
  if (result.matchedCount !== 1) throw new Error("Song credit revision changed");
}
