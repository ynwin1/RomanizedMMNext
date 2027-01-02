import type { ClientSession } from "mongoose";
import { CreateArtistSchema } from "../application/artist.validation";
import Artist from "./artist.model";

export async function repairArtistSongReferences(profile: {
  id: string; slug: string; revision: number; mmids: number[];
}, actor: string, session: ClientSession) {
  const version = profile.revision === 0 ? {$or: [{__v: 0}, {__v: {$exists: false}}]} : {__v: profile.revision};
  const filter = {_id: profile.id, slug: profile.slug, mergedInto: null, ...version};
  // A preview evaluates songs individually; the aggregate batch can still
  // exceed the limit. Check the exact current revision and whole union inside
  // the same transaction, before touching either side of the association.
  if (profile.mmids.length) {
    const current = await Artist.findOne(filter).select("songs").session(session).lean();
    if (!current || (current.songs != null && !Array.isArray(current.songs))) throw new Error("Artist revision or references changed");
    const songs = current.songs ?? [];
    const existing = new Set(songs);
    const additions = new Set(profile.mmids.filter(mmid => !existing.has(mmid)));
    if (additions.size && songs.length + additions.size > 5000) throw new Error("Artist song references exceed their safety limit.");
  }
  // Always advance revision (even if no reverse IDs are missing) to conflict
  // with concurrent edits of the reviewed profile inside this transaction.
  const result = await Artist.updateOne(filter, {
    ...(profile.mmids.length ? {$addToSet: {songs: {$each: profile.mmids}}} : {}),
    $set: {updatedBy: actor}, $inc: {__v: 1},
  }, {session, runValidators: true, upsert: false});
  if (result.matchedCount !== 1) throw new Error("Artist revision changed");
}

/** Create a minimal profile and its reverse song links inside the caller's transaction. */
export async function createBackfilledArtist(input: { name: string; slug: string; songs: number[] }, actor: string, session: ClientSession) {
  const [artist] = await Artist.create([{ ...CreateArtistSchema.parse(input), updatedBy: actor }], { session });
  return String(artist._id);
}
