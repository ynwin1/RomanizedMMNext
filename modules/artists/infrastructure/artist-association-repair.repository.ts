import type { ClientSession } from "mongoose";
import Artist from "./artist.model";

export async function repairArtistSongReferences(profile: {
  id: string; slug: string; revision: number; mmids: number[];
}, actor: string, session: ClientSession) {
  const version = profile.revision === 0 ? {$or: [{__v: 0}, {__v: {$exists: false}}]} : {__v: profile.revision};
  // Always advance revision (even if no reverse IDs are missing) to conflict
  // with concurrent edits of the reviewed profile inside this transaction.
  const result = await Artist.updateOne({_id: profile.id, slug: profile.slug, mergedInto: null, ...version}, {
    ...(profile.mmids.length ? {$addToSet: {songs: {$each: profile.mmids}}} : {}),
    $set: {updatedBy: actor}, $inc: {__v: 1},
  }, {session, runValidators: true, upsert: false});
  if (result.matchedCount !== 1) throw new Error("Artist revision changed");
}
