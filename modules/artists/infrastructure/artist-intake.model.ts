import mongoose, { Schema, type Model } from "mongoose";
import type { ArtistInvite } from "../application/artist-intake";

type InviteDocument = Omit<ArtistInvite, "id"> & { tokenHash: string; updatedAt: Date; consentAt?: Date };
const schema = new Schema<InviteDocument>({
  artistId: { type: String, required: true }, artistSlug: { type: String, required: true },
  artistName: { type: String, required: true },
  // The raw secret is returned only by the create action. Never select it from a persisted record.
  tokenHash: { type: String, required: true, unique: true, select: false },
  status: { type: String, enum: ["open", "submitted", "revoked"], required: true, default: "open" },
  expiresAt: { type: Date, required: true }, createdBy: { type: String, required: true },
  sentAt: Date, followUpAt: Date, followUpDueAt: Date, submittedAt: Date, revokedAt: Date, consentAt: Date,
}, { timestamps: true });
schema.index({ artistId: 1, createdAt: -1 });
schema.index({ status: 1, followUpDueAt: 1, expiresAt: 1 });
const ArtistInviteModel: Model<InviteDocument> = mongoose.models.ArtistInvite || mongoose.model("ArtistInvite", schema);
export default ArtistInviteModel;
