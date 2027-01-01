import type { ClientSession } from "mongoose";
import Artist from "./artist.model";
import connectDB from "@/infrastructure/database/mongodb";

type ArtistRevision = { id: string; slug: string; revision: number };
function activeRevision(profile: ArtistRevision) {
  return { _id: profile.id, slug: profile.slug, mergedInto: null,
    ...(profile.revision === 0 ? { $or: [{ __v: 0 }, { __v: { $exists: false } }] } : { __v: profile.revision }) };
}

export async function hasArchivedArtistRedirects(id: string) {
  await connectDB();
  return !!(await Artist.exists({ "mergedInto.artistId": id }));
}

/** Keep the original source intact; block chains and never overwrite target facts. */
export async function mergeArtistProfiles(input: {
  source: ArtistRevision; target: ArtistRevision; aliases: string[]; targetSongs: number[];
}, actor: string, session: ClientSession) {
  if (await Artist.exists({ "mergedInto.artistId": input.source.id }).session(session)) {
    throw new Error("The source is already the canonical target of another archive. Keep it as the target to avoid redirect chains.");
  }
  const target = await Artist.updateOne(activeRevision(input.target), {
    $set: { aliases: input.aliases, songs: input.targetSongs, updatedBy: actor }, $inc: { __v: 1 },
  }, { session, runValidators: true, upsert: false });
  if (target.matchedCount !== 1) throw new Error("Target artist changed.");
  const source = await Artist.updateOne(activeRevision(input.source), {
    $set: { mergedInto: { artistId: input.target.id, slug: input.target.slug, mergedAt: new Date() }, updatedBy: actor },
    $inc: { __v: 1 },
  }, { session, runValidators: true, upsert: false });
  if (source.matchedCount !== 1) throw new Error("Source artist changed.");
}
