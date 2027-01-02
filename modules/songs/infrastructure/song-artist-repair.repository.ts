import type { ClientSession } from "mongoose";
import { songArtistFingerprint, type SongArtistLinkPatch } from "../domain/song-artist-evidence";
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

/** Update just the selected credit fields. Other credits (including legacy metadata)
 * stay untouched, even when they require separate manual review. */
export async function repairSongArtistLinks(row: {
  mmid: number; revision: number; creditFingerprint: string; patches: SongArtistLinkPatch[];
}, actor: string, session: ClientSession) {
  const version = row.revision === 0 ? {$or: [{__v: 0}, {__v: {$exists: false}}]} : {__v: row.revision};
  const filter = {mmid: row.mmid, ...version};
  const current = await Song.findOne(filter).select("artistName").session(session).lean();
  if (!current || !Array.isArray(current.artistName) || songArtistFingerprint(current.artistName) !== row.creditFingerprint) throw Error("Song credit revision changed");
  const set: Record<string, string> = {updatedBy: actor};
  for (const patch of row.patches) {
    if (!Number.isSafeInteger(patch.index) || patch.index < 0 || patch.index >= current.artistName.length) throw Error("Invalid credit position");
    set[`artistName.${patch.index}.slug`] = patch.slug;
    set[`artistName.${patch.index}.artistId`] = patch.artistId;
  }
  // Advance the version even for reverse-reference-only repairs, so concurrent
  // song edits cannot invalidate the confirmed association while it commits.
  const result = await Song.updateOne(filter, {$set: set, $inc: {__v: 1}}, {session, runValidators: true, upsert: false});
  if (result.matchedCount !== 1) throw Error("Song credit revision changed");
}
