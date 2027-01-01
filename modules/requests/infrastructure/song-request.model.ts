import mongoose, { Schema, Model, models } from "mongoose";
import type { SongRequestFulfillmentNotification, StoredSongRequestStatus } from "../domain/song-request.types";

export interface ISongRequest extends mongoose.Document {
  songName: string;
  artist: string;
  youtubeLink?: string;
  details?: string;
  notifyEmail?: string;
  requestedBy?: string;
  songStory?: string;
  createdAt?: Date;
  updatedAt?: Date;
  updatedBy?: string;
  status?: StoredSongRequestStatus;
  fulfilledSongMmid?: number;
  fulfillmentNotification?: SongRequestFulfillmentNotification;
}

const FulfillmentNotificationSchema = new Schema<SongRequestFulfillmentNotification>({
  status: { type: String, enum: ["pending"], required: true },
  queuedAt: { type: Date, required: true },
}, { _id: false });

const SongRequestSchema: Schema<ISongRequest> = new Schema({
  songName: { type: String, required: true },
  artist: { type: String, required: true },
  youtubeLink: { type: String },
  details: { type: String },
  notifyEmail: { type: String },
  requestedBy: { type: String },
  songStory: { type: String },
  createdAt: { type: Date, default: Date.now },
  updatedBy: { type: String },
  status: { type: String, enum: ["pending", "reviewing", "accepted", "rejected", "completed", "added"], default: "pending" },
  fulfilledSongMmid: {type:Number,min:1},
  fulfillmentNotification: { type: FulfillmentNotificationSchema, default: undefined },
}, { timestamps: true });

const SongRequest: Model<ISongRequest> = models.SongRequest || mongoose.model("SongRequest", SongRequestSchema);
export default SongRequest;
