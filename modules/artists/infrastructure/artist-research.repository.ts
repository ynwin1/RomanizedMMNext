import connectDB from "@/infrastructure/database/mongodb";
import ArtistResearchModel, { type ArtistResearchDocument } from "./artist-research.model";
import type { ArtistResearchRecord, ResearchCandidate } from "../application/artist-research.service";

export function toRecord(row: ArtistResearchDocument & { _id: unknown }): ArtistResearchRecord {
  const { artistId, artistSlug, artistName, baseRevision, field, value, source, status, createdBy, createdAt,
    reviewedBy, reviewedAt, reviewNote, previousValue } = row;
  return { id: String(row._id), artistId, artistSlug, artistName, baseRevision, field, value, source, status,
    createdBy, createdAt, reviewedBy, reviewedAt, reviewNote, previousValue };
}

export async function stageArtistResearchCandidate(candidate: ResearchCandidate): Promise<ArtistResearchRecord> {
  await connectDB();
  const now = new Date();
  // Disable automatic timestamps so a duplicate capture cannot mutate an
  // already reviewed candidate or imply that its evidence was updated.
  try {
    const row = await ArtistResearchModel.findOneAndUpdate({ fingerprint: candidate.fingerprint },
      { $setOnInsert: { ...candidate, status: "pending", createdAt: now, updatedAt: now } },
      { upsert: true, new: true, runValidators: true, timestamps: false }).lean();
    if (!row) throw new Error("Research candidate was not saved.");
    return toRecord(row);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
      const existing = await ArtistResearchModel.findOne({ fingerprint: candidate.fingerprint }).lean();
      if (existing) return toRecord(existing);
    }
    throw error;
  }
}

export async function listArtistResearch(artistId: string): Promise<ArtistResearchRecord[]> {
  await connectDB();
  const rows = await ArtistResearchModel.find({ artistId }).sort({ createdAt: -1, _id: -1 }).limit(100)
    .maxTimeMS(10_000).lean();
  return rows.map(toRecord);
}
