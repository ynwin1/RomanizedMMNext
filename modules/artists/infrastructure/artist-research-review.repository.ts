import type { ClientSession } from "mongoose";
import connectDB from "@/infrastructure/database/mongodb";
import { withCatalogueTransaction } from "@/infrastructure/database/catalogue-transaction";
import Artist from "./artist.model";
import ArtistResearchModel from "./artist-research.model";
import { toRecord } from "./artist-research.repository";
import { ArtistResearchIdSchema, prepareResearchApproval, type ArtistResearchQueue, type ArtistResearchReview } from "../application/artist-research-review";
import type { ArtistEditRecord } from "../application/artist.dto";

export async function listResearchQueue(query: ArtistResearchQueue) {
  await connectDB();
  const filter = { status: query.status, ...(query.slug ? { artistSlug: query.slug } : {}) };
  const rows = await ArtistResearchModel.find(filter).sort({ createdAt: -1, _id: -1 })
    .skip((query.page - 1) * 25).limit(26).maxTimeMS(10_000).lean();
  return { items: rows.slice(0, 25).map(toRecord), hasNext: rows.length > 25 };
}

export async function getResearchCandidate(id: string) {
  await connectDB();
  const row = await ArtistResearchModel.findById(ArtistResearchIdSchema.parse(id)).lean();
  return row ? toRecord(row) : null;
}

export async function commitResearchApproval(review: ArtistResearchReview, actor: string, session: ClientSession) {
  const row = await ArtistResearchModel.findOne({ _id: review.id, status: "pending" }).session(session).lean();
  if (!row) throw new Error("Suggestion is no longer pending.");
  const candidate = toRecord(row);
  const artist = await Artist.findOne({ _id: candidate.artistId, slug: candidate.artistSlug, mergedInto: null }).session(session).lean();
  if (!artist) throw new Error("Artist is no longer active.");
  const revision = artist.__v ?? 0;
  const proposal = prepareResearchApproval(candidate, { ...artist, id: String(artist._id), revision } as Partial<ArtistEditRecord> & Pick<ArtistEditRecord, "id" | "slug" | "revision">, review);
  const version = revision === 0 ? { $or: [{ __v: 0 }, { __v: { $exists: false } }] } : { __v: revision };
  const update = await Artist.updateOne({ _id: candidate.artistId, slug: candidate.artistSlug, mergedInto: null, ...version },
    { $set: { [proposal.field]: proposal.value, updatedBy: actor }, $inc: { __v: 1 } }, { session, runValidators: true, upsert: false });
  if (update.matchedCount !== 1) throw new Error("Artist changed.");
  const reviewed = await ArtistResearchModel.updateOne({ _id: review.id, status: "pending" }, {
    $set: { status: "accepted", reviewedBy: actor, reviewedAt: new Date(), reviewNote: review.note ?? "", previousValue: proposal.previousValue },
  }, { session, runValidators: true, upsert: false });
  if (reviewed.matchedCount !== 1) throw new Error("Suggestion changed.");
}

export async function commitResearchReview(review: ArtistResearchReview, actor: string) {
  if (review.decision === "accepted") {
    await withCatalogueTransaction(session => commitResearchApproval(review, actor, session));
    return;
  }
  await connectDB();
  const rejected = await ArtistResearchModel.updateOne({ _id: review.id, status: "pending" },
    { $set: { status: "rejected", reviewedBy: actor, reviewedAt: new Date(), reviewNote: review.note ?? "" } },
    { runValidators: true, upsert: false });
  if (rejected.matchedCount !== 1) throw new Error("Suggestion is no longer pending.");
}
