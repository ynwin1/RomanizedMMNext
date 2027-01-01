import mongoose, { Schema, type Model } from "mongoose";
import { ARTIST_RESEARCH_FIELDS, type ArtistResearchField, type ArtistResearchSource } from "../application/artist-research.validation";
import type { ArtistResearchStatus } from "../application/artist-research.service";

export interface ArtistResearchDocument {
  artistId: string; artistSlug: string; artistName: string; baseRevision: number;
  field: ArtistResearchField; value: unknown; source: ArtistResearchSource; fingerprint: string;
  status: ArtistResearchStatus; createdBy: string; createdAt: Date; updatedAt: Date;
  reviewedBy?: string; reviewedAt?: Date; reviewNote?: string; previousValue?: unknown;
}

const schema = new Schema<ArtistResearchDocument>({
  artistId: { type: String, required: true, index: true },
  artistSlug: { type: String, required: true }, artistName: { type: String, required: true },
  baseRevision: { type: Number, required: true },
  field: { type: String, enum: [...ARTIST_RESEARCH_FIELDS], required: true },
  value: { type: Schema.Types.Mixed, required: true },
  source: { type: new Schema({
    kind: { type: String, enum: ["platform", "official", "editorial", "artist-response", "community"], required: true },
    url: String, notes: String, submissionId: String,
  }, { _id: false }), required: true },
  fingerprint: { type: String, required: true, unique: true },
  status: { type: String, enum: ["pending", "accepted", "rejected"], default: "pending", required: true },
  createdBy: { type: String, required: true },
  reviewedBy: String, reviewedAt: Date, reviewNote: String, previousValue: Schema.Types.Mixed,
}, { timestamps: true });
schema.index({ status: 1, createdAt: -1 });
schema.index({ artistSlug: 1, status: 1, createdAt: -1, _id: -1 });

const ArtistResearchModel: Model<ArtistResearchDocument> =
  mongoose.models.ArtistResearchSuggestion || mongoose.model("ArtistResearchSuggestion", schema);
export default ArtistResearchModel;
