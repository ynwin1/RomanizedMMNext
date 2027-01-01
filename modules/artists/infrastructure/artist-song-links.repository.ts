import type { ClientSession } from "mongoose";
import Artist from "./artist.model";
import type { ArtistIdentity } from "../application/artist-identity";

export type ArtistLinkProfile = ArtistIdentity & { songs: number[]; revision: number };

/** Called within the same transaction as the song write. */
export async function readArtistLinkProfiles(ids: string[], session: ClientSession): Promise<ArtistLinkProfile[]> {
  if (!ids.length) return [];
  const rows = await Artist.find({ _id: { $in: ids }, mergedInto: null }).select("name nameMy aliases slug songs __v")
    .session(session).lean();
  return rows.map(row => ({ id: String(row._id), name: row.name, nameMy: row.nameMy, aliases: row.aliases,
    slug: row.slug, songs: row.songs ?? [], revision: row.__v ?? 0 }));
}

/** Touch even an already-present link to guard this identity against concurrent changes. */
export async function updateArtistSongLink(profile: ArtistLinkProfile, mmid: number, operation: "add" | "remove",
  actor: string | undefined, session: ClientSession) {
  const version = profile.revision === 0 ? { $or: [{ __v: 0 }, { __v: { $exists: false } }] } : { __v: profile.revision };
  if (operation === "add" && !profile.songs.includes(mmid) && profile.songs.length >= 5000)
    throw new Error("Artist song references exceed their safety limit.");
  const result = await Artist.updateOne({ _id: profile.id, slug: profile.slug, mergedInto: null, ...version }, {
    ...(operation === "add" ? { $addToSet: { songs: mmid } } : { $pull: { songs: mmid } }),
    ...(actor ? { $set: { updatedBy: actor } } : {}), $inc: { __v: 1 },
  }, { session, runValidators: true, upsert: false });
  if (result.matchedCount !== 1) throw new Error("Artist identity changed while saving the song.");
}
